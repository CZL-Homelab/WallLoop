import { blankPage, cleanUrl, initialPlaylist, limit, maxPositions, normalize, origins, parsePositions, screenCount } from './playlist.js';
import { positionScreen } from './scroll.js';
import { translate } from './strings.js';
import { icon } from './icons.js';

const $ = selector => document.querySelector(selector);
const list = $('#pages');
const saved = await chrome.storage.local.get(['config', 'language', 'startup']);
let language = saved.language || (navigator.language.startsWith('zh') ? 'zh' : 'en');
let session = await chrome.storage.session.get(['player', 'problem']);
let notice = '';
let errorPage;
let busy = false;
let picking = false;
const t = key => translate(language, key);
const cards = () => [...list.children];
const palette = ['#ab9bff', '#54dbbf', '#ffbc75', '#ef8aba', '#8dbdff'];

function localize(root) {
  for (const el of root.querySelectorAll('[data-text]')) el.textContent = t(el.dataset.text);
  for (const el of root.querySelectorAll('[data-label]')) {
    el.title = t(el.dataset.label);
    el.setAttribute('aria-label', el.title);
  }
  for (const el of root.querySelectorAll('[data-icon]')) {
    el.querySelector('svg')?.remove();
    el.prepend(icon(el.dataset.icon));
  }
}

function updateLanguage() {
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  $('#language').textContent = language === 'zh' ? 'English' : '中文';
  localize(document);
  render();
}

function addPage(page) {
  const card = $('#page').content.firstElementChild.cloneNode(true);
  for (const field of card.querySelectorAll('[name]')) field.value = page[field.name];
  localize(card);
  list.append(card);
  return card;
}

function load(config) {
  list.replaceChildren();
  config.pages.forEach(addPage);
  $('#loop').checked = config.loop;
  $('#fullscreen').checked = config.fullscreen;
}

function draft() {
  return {
    version: 1, loop: $('#loop').checked, fullscreen: $('#fullscreen').checked,
    pages: cards().map(card => {
      const page = {};
      for (const field of card.querySelectorAll('[name]')) {
        page[field.name] = field.type === 'number' ? field.valueAsNumber : field.value;
      }
      return page;
    }),
  };
}

function validate(raw) {
  const config = normalize(raw);
  config.pages.forEach((page, i) => {
    const selectors = page.container ? [page.container] : [];
    if (page.pagination === 'manual') {
      for (const p of parsePositions(page.positions)) if (p.type === 'selector') selectors.push(p.value);
    }
    try { selectors.forEach(selector => document.createDocumentFragment().querySelector(selector)); }
    catch { throw Object.assign(new Error('badSelector'), { page: i + 1 }); }
  });
  return config;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '– – : – –';
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map(n => String(n).padStart(2, '0')).join(':');
}

function updateClock() {
  const p = session.player;
  if (!p) return;
  const ms = p.paused ? p.remaining : p.due && p.due - Date.now();
  $('#time').textContent = formatTime(ms == null ? NaN : Math.max(0, Math.ceil(ms / 1000)));
}

function renderTimeline(config, player) {
  const line = $('#timeline');
  line.replaceChildren();
  let total = 0;
  let screens = 0;
  for (const [i, page] of config.pages.entries()) {
    let count;
    let positions;
    try {
      count = player?.counts[i] ?? screenCount(page);
      if (page.pagination === 'manual') positions = parsePositions(page.positions);
    } catch { count = null; }
    if (!Number.isInteger(count) || count < 1 || count > 10000) count = null;
    screens += count ?? NaN;
    const seconds = positions ? positions.reduce((sum, p) => sum + (p.duration ?? page.durationPerPage), 0)
      : (count ?? NaN) * page.durationPerPage;
    total += seconds > 0 ? seconds : NaN;
    const group = document.createElement('div');
    group.style.flexGrow = Number.isFinite(seconds) && seconds > 0 ? seconds : 30;
    group.style.color = palette[i % palette.length];
    // Collapse large groups to keep the preview readable.
    for (let j = 0; j < (count && count <= 20 ? count : 1); j++) {
      const segment = document.createElement('i');
      segment.style.flexGrow = positions?.[j]?.duration ?? page.durationPerPage;
      if (player && (i !== player.page || (count <= 20 && j !== player.screen))) segment.style.opacity = '.3';
      group.append(segment);
    }
    line.append(group);
  }
  $('#legend').textContent = config.pages.length + ' ' + t('pages')
    + (Number.isFinite(screens) ? '  ·  ' + screens + ' ' + t('screens') : '  ·  ' + t('auto'));
  $('#caption').textContent = player ? t('remaining') : t(Number.isFinite(total) ? 'total' : 'dynamic');
  if (!player) $('#time').textContent = formatTime(total);
  else updateClock();
}

function render() {
  const player = session.player;
  const pages = cards();
  $('#size').textContent = pages.length;
  $('#add').disabled = pages.length >= limit;
  pages.forEach((card, index) => {
    card.querySelector('.number').textContent = String(index + 1).padStart(2, '0');
    card.style.setProperty('--accent', palette[index % palette.length]);
    card.querySelector('[data-do=up]').disabled = index === 0;
    card.querySelector('[data-do=down]').disabled = index === pages.length - 1;
    card.querySelector('[data-do=remove]').disabled = pages.length === 1;
    card.querySelector('[data-do=pick]').disabled = picking;
    card.classList.toggle('error', errorPage === index + 1);
    const mode = card.querySelector('select').value;
    for (const el of card.querySelectorAll('[data-mode]')) el.hidden = el.dataset.mode !== mode;
    if (mode === 'manual') {
      const text = card.querySelector('[name=positions]').value;
      const count = text.split('\n').filter(line => line.trim()).length;
      card.querySelector('.position-count').textContent = count + ' ' + t('screens');
    }
  });
  $('#status').textContent = t(player ? player.paused ? 'paused' : 'active' : 'preview');
  $('#status').className = player ? player.paused ? 'paused' : 'playing' : '';
  $('#cycle').textContent = player ? t('cycle') + ' ' + player.cycle : '';
  $('#play').hidden = !!player;
  $('#live').hidden = !player;
  $('#actionHint').textContent = t(player ? 'liveHint' : 'actionHint');
  if (player) {
    const { page, screen, config, counts, paused } = player;
    const current = counts[page] ? screen + 1 : '–';
    $('#current').textContent = config.pages[page].name + '  ·  ' + current + ' / ' + (counts[page] ?? '–');
    const toggle = $('[data-command=toggle]');
    toggle.replaceChildren(icon(paused ? 'play' : 'pause'), t(paused ? 'resume' : 'pause'));
  }
  renderTimeline(player?.config || draft(), player);
  const problem = player?.problem || session.problem;
  $('#problem').textContent = problem ? t(problem) : '';
  $('#notice').textContent = notice ? (errorPage ? '#' + errorPage + '  ' : '') + t(notice) : '';
  $('#notice').className = notice && !['saved', 'unsaved', 'imported'].includes(notice) ? 'warning' : '';
}

function notify(key, page) {
  notice = key;
  errorPage = page;
  render();
}

function changed() { notify('unsaved'); }

async function perform(action) {
  if (busy) return;
  busy = true;
  try { await action(); }
  catch (error) {
    notify(error.message, error.page);
    if (error.page) {
      const card = cards()[error.page - 1];
      if (card) {
        if (['badSelector', 'badRefresh'].includes(error.message)) card.querySelector('.advanced').open = true;
        if (['badPosition', 'badSelector', 'badDuration'].includes(error.message)) {
          card.querySelector('.position-text').open = true;
        }
        card.scrollIntoView({ block: 'nearest' });
      }
    }
  } finally { busy = false; }
}

async function send(type, config) {
  if (!await chrome.runtime.sendMessage({ type, config })) throw new Error('failed');
}

async function save(play) {
  const config = validate(draft());
  const startup = $('#startup').checked;
  if (play || startup) {
    // Keep request() in the original click handler's user activation.
    const granted = await chrome.permissions.request({ origins: origins(config) }).catch(() => false);
    if (!granted) throw new Error('permission');
  }
  await chrome.storage.local.set({ config, startup });
  notify('saved');
  if (play) await send('start', config);
}

function waitForPreview(id) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(false), 45000);
    function finish(ready) {
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(updated);
      chrome.tabs.onRemoved.removeListener(removed);
      if (ready) resolve();
      else reject(new Error('pickUnavailable'));
    }
    function updated(tabId, change) {
      if (tabId === id && change.status === 'complete') finish(true);
    }
    function removed(tabId) {
      if (tabId === id) finish(false);
    }
    chrome.tabs.onUpdated.addListener(updated);
    chrome.tabs.onRemoved.addListener(removed);
    chrome.tabs.get(id).then(tab => {
      if (tab.status === 'complete' && !tab.pendingUrl) finish(true);
    }, () => finish(false));
  });
}

async function pickPositions(card) {
  if (picking) return;
  picking = true;
  render();
  const field = name => card.querySelector('[name=' + name + ']');
  const initial = ['url', 'container', 'pagination', 'positions'].map(name => [name, field(name).value]);
  const fullscreen = $('#fullscreen').checked;
  try {
    const url = cleanUrl(field('url').value);
    const origin = new URL(url).origin;
    const container = field('container').value.trim();
    try { if (container) document.createDocumentFragment().querySelector(container); }
    catch { throw new Error('badSelector'); }
    const granted = await chrome.permissions.request({ origins: [origin + '/*'] }).catch(() => false);
    if (!granted) throw new Error('pickPermission');
    const editor = await chrome.windows.getCurrent();
    const preview = await chrome.windows.create({ url, focused: true, state: fullscreen ? 'fullscreen' : 'normal' });
    const [tab] = preview.tabs || await chrome.tabs.query({ windowId: preview.id });
    let result;
    try {
      await waitForPreview(tab.id);
      const [response] = await chrome.scripting.executeScript({
        target: { tabId: tab.id }, func: positionScreen, args: [{ origin, container, picker: {
          defaultDuration: field('durationPerPage').valueAsNumber || 30, limit: maxPositions,
          labels: {
            title: t('pick'), help: t('pickHelp'), dwell: t('pickDwell'), capture: t('pickCapture'),
            undo: t('pickUndo'), finish: t('pickFinish'), cancel: t('pickCancel'), count: t('pickCount'),
            container: t('pickContainer'), sameContainer: t('pickSameContainer'),
          },
        } }],
      });
      result = response?.result;
    } catch { /* The preview may have been closed or its document replaced. */ }
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (!current) return;
    if (!result?.captures) {
      await chrome.windows.update(editor.id, { focused: true }).catch(() => {});
      throw new Error('pickUnavailable');
    }
    await chrome.tabs.remove(tab.id).catch(() => {});
    if (!result.captures.length || !card.isConnected) return;
    if (initial.some(([name, value]) => field(name).value !== value) || $('#fullscreen').checked !== fullscreen) {
      throw new Error('pickChanged');
    }
    const positions = result.captures.join('\n');
    parsePositions(positions);
    field('positions').value = positions;
    field('container').value = result.container;
    field('pagination').value = 'manual';
    changed();
  } catch (error) {
    if (card.isConnected) {
      if (error.message === 'badSelector') card.querySelector('.advanced').open = true;
      notify(error.message, cards().indexOf(card) + 1);
    }
  } finally {
    picking = false;
    render();
  }
}

$('#save').onclick = () => perform(() => save(false));
$('#play').onclick = () => perform(() => save(true));
$('#language').onclick = () => {
  language = language === 'zh' ? 'en' : 'zh';
  chrome.storage.local.set({ language });
  updateLanguage();
};
$('#add').onclick = () => {
  const card = addPage(blankPage(list.childElementCount));
  changed();
  card.querySelector('[name=url]').focus();
};
list.onclick = event => {
  const button = event.target.closest('[data-do]');
  if (!button) return;
  const card = button.closest('article');
  switch (button.dataset.do) {
    case 'pick': pickPositions(card); return;
    case 'up': card.previousElementSibling.before(card); break;
    case 'down': card.nextElementSibling.after(card); break;
    case 'remove': card.remove(); break;
  }
  changed();
};
$('main').oninput = changed;
$('#live').onclick = event => {
  const button = event.target.closest('button');
  if (button) perform(() => send(button.dataset.command));
};
$('#export').onclick = () => perform(() => {
  const config = validate(draft());
  if (!confirm(t('exported'))) return;
  const link = document.createElement('a');
  link.download = 'wallloop.local.json';
  link.href = URL.createObjectURL(new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
$('#import').onclick = () => $('#file').click();
$('#file').onchange = event => perform(async () => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (file.size > 2000000) throw new Error('badFile');
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { throw new Error('badFile'); }
  const config = validate(raw);
  if (!confirm(t('replace'))) return;
  load(config);
  $('#startup').checked = false;
  notify('imported');
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session') return;
  for (const key of ['player', 'problem']) if (changes[key]) session[key] = changes[key].newValue;
  render();
});

load(saved.config || initialPlaylist());
$('#startup').checked = saved.startup ?? false;
updateLanguage();
setInterval(updateClock, 250);
