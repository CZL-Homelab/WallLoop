import { blankPage, cleanUrl, initialPlaylist, limit, maxPositions, normalize, origins, parsePositions, playbackStatus, positionLines, screenCount, withCapture, writePlaylist } from './playlist.js';
import { positionScreen } from './scroll.js';
import { translate } from './strings.js';
import { icon } from './icons.js';

const $ = selector => document.querySelector(selector);
const list = $('#pages');
const saved = await chrome.storage.local.get(['config', 'language', 'startup', 'quickCaptures']);
const editorTab = await chrome.tabs.getCurrent();
let language = saved.language || (navigator.language.startsWith('zh') ? 'zh' : 'en');
let session = await chrome.storage.session.get(['player', 'problem']);
let notice = '';
let issue;
let dirty = false;
let editVersion = 0;
let busy = false;
let picking = false;
const appliedCaptures = new Set();
const positionMetrics = new WeakMap();
const t = key => translate(language, key);
const cards = () => [...list.children];
const field = (card, name) => card.querySelector('[name=' + name + ']');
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
  for (const card of cards()) card.querySelector('.position-list').removeAttribute('data-source');
  render();
}

function addPage(page) {
  const card = $('#page').content.firstElementChild.cloneNode(true);
  for (const field of card.querySelectorAll('[name]')) field.value = page[field.name];
  if (page.positionMetrics) positionMetrics.set(card, { container: page.container, values: page.positionMetrics });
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
      const metrics = positionMetrics.get(card);
      if (metrics?.container === page.container.trim()) page.positionMetrics = metrics.values;
      const defaults = blankPage(0);
      for (const [mode, key] of [['fixed', 'count'], ['auto', 'overlap']]) {
        if (page.pagination !== mode && (!field(card, key).validity.valid || Number.isNaN(page[key]))) {
          page[key] = defaults[key];
        }
      }
      return page;
    }),
  };
}

function validate(raw) {
  const config = normalize(raw);
  config.pages.forEach((page, i) => {
    const selectorField = (selector, field) => {
      try { document.createDocumentFragment().querySelector(selector); }
      catch { throw Object.assign(new Error('badSelector'), { page: i + 1, field }); }
    };
    if (page.container) selectorField(page.container, 'container');
    if (page.pagination === 'manual') {
      for (const p of parsePositions(page.positions)) if (p.type === 'selector') selectorField(p.value, 'positions');
    }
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

function renderPositions(card) {
  const source = field(card, 'positions').value;
  const rows = card.querySelector('.position-list');
  if (rows.dataset.source !== source) {
    rows.dataset.source = source;
    rows.replaceChildren();
    let positions;
    try { positions = parsePositions(source); } catch { positions = []; }
    positions.forEach((position, index) => {
      const row = $('#position').content.firstElementChild.cloneNode(true);
      localize(row);
      const title = t('positionName').replace('{number}', index + 1);
      row.querySelector('.position-name').textContent = title;
      const value = position.type === 'selector' ? position.value : position.value + position.type;
      const target = row.querySelector('.position-value');
      target.textContent = target.title = value;
      const duration = row.querySelector('input');
      duration.setAttribute('aria-label', title + ' · ' + t('shortDuration'));
      duration.value = position.duration ?? '';
      row.querySelector('[data-do=position-up]').disabled = index === 0;
      row.querySelector('[data-do=position-down]').disabled = index === positions.length - 1;
      row.querySelector('[data-do=position-remove]').disabled = positions.length === 1;
      rows.append(row);
    });
  }
  for (const input of rows.querySelectorAll('input')) input.placeholder = field(card, 'durationPerPage').value;
  const count = positionLines(source).length;
  card.querySelector('.position-count').textContent = count + ' ' + t('screens');
  card.querySelector('[data-do=pick] span').textContent = t(count ? 'pickMore' : 'pick');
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
    const showIssue = issue?.card === card;
    const message = card.querySelector('.card-problem');
    message.hidden = !showIssue;
    message.textContent = showIssue ? t(notice) : '';
    message.id = 'card-problem-' + index;
    card.classList.toggle('error', showIssue);
    for (const invalid of card.querySelectorAll('[aria-invalid]')) {
      invalid.removeAttribute('aria-invalid');
      invalid.removeAttribute('aria-describedby');
    }
    if (showIssue && issue.input) {
      issue.input.setAttribute('aria-invalid', 'true');
      issue.input.setAttribute('aria-describedby', message.id);
    }
    const mode = field(card, 'pagination').value;
    for (const el of card.querySelectorAll('[data-mode]')) el.hidden = el.dataset.mode !== mode;
    if (mode === 'manual') renderPositions(card);
    else card.querySelector('[data-do=pick] span').textContent = t('pick');
  });
  $('#status').textContent = t(player ? playbackStatus(player) : 'preview');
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
  $('#notice').textContent = issue || !notice ? '' : t(notice);
  $('#notice').className = notice && !['saved', 'unsaved', 'imported', 'pageAdded', 'pageExists'].includes(notice) ? 'warning' : '';
}

function notify(key, target) {
  notice = key;
  issue = target;
  render();
}

function changed(key = 'unsaved') {
  editVersion++;
  dirty = true;
  notify(key);
}

function showError(error, card = cards()[error.page - 1]) {
  if (!card) return notify(error.message);
  const fieldByError = {
    badUrl: 'url', credentials: 'url', badName: 'name', badCount: 'count', badDuration: 'durationPerPage',
    badPosition: 'positions', badSelector: 'container', badRefresh: 'refreshInterval', badOverlap: 'overlap',
  };
  const name = error.field || fieldByError[error.message];
  const input = error.input || (name && field(card, name));
  const details = input?.closest('details');
  if (details) details.open = true;
  notify(error.message, { card, input });
  if (input && !input.closest('[hidden]')) input.focus();
  else card.scrollIntoView({ block: 'nearest' });
}

async function perform(action) {
  if (busy) return;
  busy = true;
  try { await action(); }
  catch (error) { showError(error); }
  finally { busy = false; }
}

async function send(type, config) {
  const result = await chrome.runtime.sendMessage({ type, config }).catch(() => null);
  if (!result) throw new Error('panelOffline');
  if (result.error) throw new Error(result.error);
}

async function save(play) {
  const invalid = list.querySelector('.position-list:not([hidden]) input:invalid');
  if (invalid) throw Object.assign(new Error('badDuration'), { page: cards().indexOf(invalid.closest('article')) + 1, input: invalid });
  const config = validate(draft());
  const startup = $('#startup').checked;
  const version = editVersion;
  const captures = new Set(appliedCaptures);
  if (play || startup) {
    // Keep request() in the original click handler's user activation.
    const granted = await chrome.permissions.request({ origins: origins(config) }).catch(() => false);
    if (!granted) throw new Error('permission');
  }
  await writePlaylist(async () => {
    const { config: latest, startup: latestStartup = false, quickCaptures = [] } =
      await chrome.storage.local.get(['config', 'startup', 'quickCaptures']);
    if (latestStartup !== (saved.startup ?? false) && latestStartup !== startup) throw new Error('configChanged');
    const sameConfig = (a, b) => JSON.stringify(a && normalize(a)) === JSON.stringify(b && normalize(b));
    if (!sameConfig(latest, saved.config) && !sameConfig(latest, config)) throw new Error('configChanged');
    await chrome.storage.local.set({ config, startup, quickCaptures: quickCaptures.filter(item => !captures.has(item.id)) });
    saved.config = config;
    saved.startup = startup;
  });
  dirty = editVersion !== version;
  notify(dirty ? 'unsaved' : 'saved');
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
  const get = name => field(card, name);
  const initial = ['url', 'container', 'pagination', 'positions'].map(name => [name, get(name).value]);
  try {
    const url = cleanUrl(get('url').value);
    const origin = new URL(url).origin;
    const container = get('container').value.trim();
    const positionText = get('positions').value;
    let existing = [];
    if (get('pagination').value === 'manual') {
      try { existing = parsePositions(positionText); } catch { /* Let the picker replace malformed positions. */ }
    }
    try { if (container) document.createDocumentFragment().querySelector(container); }
    catch { throw new Error('badSelector'); }
    const granted = await chrome.permissions.request({ origins: [origin + '/*'] }).catch(() => false);
    if (!granted) throw new Error('pickPermission');
    const { windowId } = await chrome.tabs.get(editorTab.id);
    const openTabs = await chrome.tabs.query({ windowId });
    const reusable = openTabs.find(tab => tab.url === url && !session.player?.tabs.includes(tab.id));
    const tab = reusable ? await chrome.tabs.update(reusable.id, { active: true })
      : await chrome.tabs.create({ url, windowId });
    let result;
    try {
      await waitForPreview(tab.id);
      const [response] = await chrome.scripting.executeScript({
        target: { tabId: tab.id }, func: positionScreen, args: [{ origin, container, picker: {
          defaultDuration: get('durationPerPage').valueAsNumber || 30, limit: maxPositions,
          existingCount: existing.length, lastPosition: existing.at(-1),
          labels: {
            title: t('pick'), help: t('pickHelp'), dwell: t('pickDwell'), capture: t('pickCapture'),
            undo: t('pickUndo'), finish: t('pickFinish'), cancel: t('pickCancel'), count: t('pickCount'),
            container: t('pickContainer'), sameContainer: t('pickSameContainer'), keep: t('pickKeep'), limit: t('pickLimit'),
          },
        } }],
      });
      result = response?.result;
    } catch { /* The preview may have been closed or its document replaced. */ }
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (!current) return;
    if (!result?.captures) {
      await chrome.tabs.update(editorTab.id, { active: true }).catch(() => {});
      throw new Error('pickUnavailable');
    }
    if (!reusable) await chrome.tabs.remove(tab.id).catch(() => {});
    await chrome.tabs.update(editorTab.id, { active: true }).catch(() => {});
    if (!result.captures.length || !card.isConnected) return;
    if (initial.some(([name, value]) => get(name).value !== value)) {
      throw new Error('pickChanged');
    }
    const prior = result.keep ? positionLines(positionText) : [];
    const positions = [...prior, ...result.captures].join('\n');
    parsePositions(positions);
    get('positions').value = positions;
    get('container').value = result.container;
    get('pagination').value = 'manual';
    changed();
  } catch (error) {
    if (card.isConnected) showError(error, card);
  } finally {
    picking = false;
    const { quickCaptures } = await chrome.storage.local.get('quickCaptures');
    syncCaptures(quickCaptures);
    render();
  }
}

$('#save').onclick = () => perform(() => save(false));
$('#play').onclick = () => perform(() => save(true));
$('#readWindow').onclick = () => perform(async () => {
  const allowed = await chrome.permissions.request({ permissions: ['tabs'] }).catch(() => false);
  if (!allowed) throw new Error('readWindowPermission');
  const current = await chrome.tabs.getCurrent();
  if (!current) throw new Error('readWindowEmpty');
  const tabs = await chrome.tabs.query({ windowId: current.windowId });
  let count = 0;
  try {
    for (const tab of tabs) {
      let url;
      try { url = cleanUrl(tab.url); } catch { continue; }
      if (findPage(url)) continue;
      const card = newDraftCard({ url, title: tab.title?.trim().slice(0, 80) || new URL(url).hostname });
      if (!card) throw new Error('pageLimit');
      count++;
    }
  } finally {
    if (count) changed('readWindowAdded');
  }
  if (!count) notify('readWindowEmpty');
});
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
  if (button.dataset.do.startsWith('position-')) {
    const row = button.closest('li');
    const rows = row.parentElement;
    const invalid = rows.querySelector('input:invalid');
    if (invalid) return showError(Object.assign(new Error('badDuration'), { input: invalid }), card);
    const index = [...rows.children].indexOf(row);
    const source = field(card, 'positions');
    const lines = positionLines(source.value);
    const [line] = lines.splice(index, 1);
    const move = button.dataset.do;
    const destination = index + (move === 'position-up' ? -1 : 1);
    if (move !== 'position-remove') lines.splice(destination, 0, line);
    source.value = lines.join('\n');
    changed();
    const nextRow = rows.children[move === 'position-remove' ? Math.min(index, lines.length - 1) : destination];
    const nextButton = nextRow?.querySelector('[data-do=' + move + ']:not(:disabled)');
    (nextButton || nextRow?.querySelector('input'))?.focus();
    return;
  }
  switch (button.dataset.do) {
    case 'pick': pickPositions(card); return;
    case 'up': card.previousElementSibling.before(card); break;
    case 'down': card.nextElementSibling.after(card); break;
    case 'remove': card.remove(); break;
  }
  changed();
};
$('main').oninput = event => {
  const input = event.target;
  if (input.matches('[data-position-duration]')) {
    const row = input.closest('li');
    const rows = row.parentElement;
    const index = [...rows.children].indexOf(row);
    const source = field(input.closest('article'), 'positions');
    const lines = positionLines(source.value);
    const [target] = lines[index].split(/\s+@\s*/);
    const seconds = input.validity.badInput ? '0' : input.value;
    lines[index] = target + (seconds ? ' @ ' + seconds : '');
    source.value = rows.dataset.source = lines.join('\n');
  }
  changed();
};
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
  changed('imported');
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') {
    const popupSave = changes.quickSave?.newValue;
    if (changes.startup && !dirty && !busy) {
      saved.startup = changes.startup.newValue ?? false;
      $('#startup').checked = saved.startup;
    }
    if (changes.config && !dirty && !busy) {
      saved.config = changes.config.newValue;
      load(saved.config || initialPlaylist());
      render();
    } else if (changes.config && popupSave && popupSave.ids.every(id => appliedCaptures.has(id))) {
      saved.config = changes.config.newValue;
    }
    if (changes.quickCaptures) syncCaptures(changes.quickCaptures.newValue);
    return;
  }
  if (area !== 'session') return;
  for (const key of ['player', 'problem']) if (changes[key]) session[key] = changes[key].newValue;
  render();
});

function findPage(url) {
  return cards().find(card => {
    try { return cleanUrl(field(card, 'url').value) === url; }
    catch { return false; }
  });
}

function newDraftCard({ url, title }) {
  const empty = cards().find(card => !field(card, 'url').value.trim());
  if (!empty && cards().length >= limit) return null;
  const card = empty || addPage(blankPage(cards().length));
  field(card, 'url').value = url;
  field(card, 'name').value = title;
  return card;
}

function syncCaptures(captures = []) {
  if (picking) return;
  let added = 0;
  for (const capture of captures) {
    if (appliedCaptures.has(capture.id)) continue;
    const existing = findPage(capture.url);
    const metrics = positionMetrics.get(existing);
    const base = existing ? {
      pagination: field(existing, 'pagination').value, container: field(existing, 'container').value.trim(),
      positions: field(existing, 'positions').value,
    } : null;
    if (base && metrics?.container === base.container) base.positionMetrics = metrics.values;
    let page;
    try {
      if (base?.pagination === 'manual') parsePositions(base.positions);
      page = withCapture(base, capture);
    } catch { continue; }
    const card = existing || newDraftCard(capture);
    if (!card) break;
    for (const key of ['pagination', 'positions', 'container']) field(card, key).value = page[key];
    positionMetrics.set(card, { container: page.container, values: page.positionMetrics });
    appliedCaptures.add(capture.id);
    added++;
  }
  if (added) changed();
}

function addIncomingPage(incoming) {
  const duplicate = findPage(incoming.url);
  if (duplicate) {
    notify('pageExists');
    field(duplicate, 'name').focus();
    return;
  }
  const card = newDraftCard(incoming);
  if (!card) return notify('pageLimit');
  changed('pageAdded');
  const pick = card.querySelector('[data-do=pick]');
  (pick.disabled ? field(card, 'name') : pick).focus();
}

load(saved.config || initialPlaylist());
$('#startup').checked = saved.startup ?? false;
syncCaptures(saved.quickCaptures);
const addToken = location.hash.match(/^#add=([\da-f-]{36})$/)?.[1];
if (addToken) {
  history.replaceState(null, '', location.pathname);
  const key = 'addPage:' + addToken;
  const { [key]: incoming } = await chrome.storage.session.get(key);
  if (incoming) {
    await chrome.storage.session.remove(key);
    addIncomingPage(incoming);
  }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.url !== chrome.runtime.getURL('worker.js') || message?.type !== 'addPageToDraft'
    || message.targetTab !== editorTab?.id) return;
  addIncomingPage(message.page);
  respond(true);
});
updateLanguage();
setInterval(updateClock, 250);
window.addEventListener('beforeunload', event => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = true;
});
