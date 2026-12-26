import { cleanUrl, dwell, initialPlaylist, limit, move, movePage, normalize, origins, parsePositions, playbackStatus, screenCount, withCapture, writePlaylist } from './playlist.js';
import { positionScreen } from './scroll.js';
import { togglePanel } from './panel.js';
import { translate } from './strings.js';

const alarm = 'wallloop.tick';
const settleMs = 12000;
const skipAfterMs = 30000;
const storage = chrome.storage.session;
const local = chrome.storage.local;
let timer;
let queue = Promise.resolve();

local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

// Browser exceptions can contain private addresses. Send only known codes.
const problems = ['permission', 'loading', 'unavailable', 'badSelector', 'badOverlap', 'noContainer',
  'noTarget', 'flat', 'redirect', 'closed', 'failed', 'tabsBusy', 'tabFailed', 'storageFailed',
  'panelOffline', 'panelExpired', 'panelTimeout', 'pickContainer', 'pickSameContainer', 'pickLimit',
  'pageLimit', 'credentials', 'badUrl', 'badFile', 'badName', 'badCount', 'badDuration', 'badPosition', 'badRefresh'];

function problemCode(error, fallback = 'failed') {
  const message = error?.message || '';
  if (problems.includes(message)) return message;
  if (/quota|storage.*(?:exceeded|failed)/i.test(message)) return 'storageFailed';
  if (/cannot access|missing host permission|must request permission/i.test(message)) return 'permission';
  if (/no (?:frame|document) with|frame .*removed/i.test(message)) return 'unavailable';
  if (/extension context invalidated/i.test(message)) return 'panelExpired';
  return fallback;
}

// Retry only explicit refusals, never an entire command: creating a tab or
// capturing a position twice would corrupt the user's intended sequence.
async function tabEdit(edit) {
  for (const delay of [120, 300, 600, 0]) {
    try { return await edit(); }
    catch (error) {
      if (!/tabs cannot be edited right now|user may be dragging a tab/i.test(error.message)) {
        throw new Error(problemCode(error, 'tabFailed'));
      }
      if (!delay) throw new Error('tabsBusy');
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

// Commands, page loads and alarm wakeups may arrive together. Read the latest
// session inside the queue so only one event can advance a given deadline.
function enqueue(action) {
  queue = queue.then(async () => {
    const { player } = await storage.get('player');
    try {
      await action(player);
      return true;
    } catch (error) {
      const code = problemCode(error);
      // A failed command must not discard the active playlist or its tab IDs.
      // Re-read the last committed state, not a half-applied movement.
      const latest = (await storage.get('player')).player;
      if (latest) {
        retry(latest, code);
        // An expired reload must not spin the queue if a tab query failed.
        if (!latest.paused) latest.refreshAt = latest.refreshAt.map(at =>
          at && at <= Date.now() ? latest.probeAt : at);
        await persist(latest);
      } else if (!player) {
        await finish(code);
      }
      return { error: code };
    }
  }).catch(() => ({ error: 'storageFailed' }));
  return queue;
}

async function schedule(player, restoring = false) {
  clearTimeout(timer);
  const times = player.paused ? [] : [player.probeAt, player.due, ...player.refreshAt];
  const next = Math.min(...times.filter(Boolean));
  if (!Number.isFinite(next)) return chrome.alarms.clear(alarm).catch(() => {});
  const delay = Math.max(0, next - Date.now());
  // Short waits need sub-alarm precision. An alarm backs up the timeout
  // across MV3 worker suspension, sleep and browser resource pressure.
  timer = setTimeout(tick, delay);
  // A reconnect must not postpone an earlier backup alarm.
  if (restoring && await chrome.alarms.get(alarm).catch(() => null)) return;
  return chrome.alarms.create(alarm, { when: Date.now() + Math.max(30000, delay) }).catch(() => {});
}

async function persist(player) {
  await storage.set({ player, problem: '' });
  await schedule(player);
  // A cosmetic failure should not stop playback or destroy the session.
  await chrome.action.setBadgeBackgroundColor({ color: player.paused ? '#a15209' : '#5943d1' }).catch(() => {});
  await chrome.action.setBadgeText({ text: player.paused ? 'II' : String(player.page + 1) }).catch(() => {});
}

async function finish(problem = '') {
  await storage.set({ player: null, problem });
  clearTimeout(timer);
  await chrome.alarms.clear(alarm).catch(() => {});
  await chrome.action.setBadgeText({ text: problem ? '!' : '' }).catch(() => {});
}

function pageAt(player) {
  return player.config.pages[player.page];
}

async function ownedTab(player, index) {
  const tab = await chrome.tabs.get(player.tabs[index]).catch(error => {
    if (/no tab with id/i.test(error.message)) return null;
    throw new Error(problemCode(error, 'tabFailed'));
  });
  return tab?.windowId === player.windowId ? tab : null;
}

function matches(tab, page) {
  // Dashboard apps often update query parameters while running. A different
  // route, however, may be an unrelated page or a login screen.
  try {
    const actual = new URL(tab.pendingUrl || tab.url);
    const expected = new URL(page.url);
    return actual.origin === expected.origin && actual.pathname === expected.pathname;
  }
  catch { return false; }
}

async function stop(player) {
  await finish();
  if (!player) return;
  const [active] = await chrome.tabs.query({ windowId: player.windowId, active: true }).catch(() => []);
  // Never close the entire window. It may now contain unrelated tabs.
  for (const [i, page] of player.config.pages.entries()) {
    if (!player.createdTabs?.includes(player.tabs[i])) continue;
    const tab = await ownedTab(player, i);
    if (tab && (tab.pendingUrl || tab.url) === page.url) {
      await chrome.tabs.remove(tab.id).catch(() => {});
    }
  }
  await restoreWindow(player, player.tabs.includes(active?.id));
}

async function restoreWindow(player, restoreTab = false) {
  if (player.previousWindowState) {
    const window = await chrome.windows.get(player.windowId).catch(() => null);
    if (window?.state === 'fullscreen') {
      await chrome.windows.update(window.id, { state: player.previousWindowState }).catch(() => {});
    }
  }
  if (!restoreTab || player.originalTab == null) return;
  const original = await chrome.tabs.get(player.originalTab).catch(() => null);
  if (original?.windowId === player.windowId) await chrome.tabs.update(original.id, { active: true }).catch(() => {});
}

function resetProbe(player) {
  player.probeAt = null;
  player.waitingSince = null;
  player.settleUntil = Date.now() + settleMs;
  player.problem = '';
}

function holdDwell(player) {
  if (player.due != null) player.remaining = Math.max(0, player.due - Date.now());
  player.due = null;
}

// Only an explicit toggle can pause playback. Keep a durable retry deadline
// even if the load event is missed or the worker sleeps during a cold start.
function retry(player, problem) {
  player.problem = problem;
  if (player.paused) return;
  holdDwell(player);
  const now = Date.now();
  player.waitingSince ??= now;
  const fast = now - player.waitingSince < settleMs && !['badSelector', 'badOverlap'].includes(problem);
  player.probeAt = now + (fast ? 750 : 3000);
}

function beginDwell(player) {
  if (player.due != null) return;
  player.remaining ??= dwell(pageAt(player), player.screen) * 1000;
  if (!player.paused) {
    player.due = Date.now() + player.remaining;
    player.remaining = null;
  }
}

async function measure(player, tab) {
  const page = pageAt(player);
  if (tab.status === 'loading') return { error: 'loading' };
  if (!matches(tab, page)) return { error: 'redirect' };
  const request = {
    origin: new URL(page.url).origin, container: page.container, mode: page.pagination,
    overlap: page.overlap, count: screenCount(page), screen: player.screen,
    positions: page.pagination === 'manual' ? parsePositions(page.positions) : null,
  };
  try {
    const [response] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: positionScreen, args: [request],
    });
    return response?.result || { error: 'unavailable' };
  } catch {
    return { error: 'unavailable' };
  }
}

async function show(player, activate = player.needsActivation) {
  let tab;
  try {
    tab = await ownedTab(player, player.page);
    if (!tab) return finish('closed');
    if (activate && !tab.active) {
      tab = await tabEdit(() => chrome.tabs.update(tab.id, { active: true })) ?? tab;
    }
  } catch (error) {
    player.needsActivation = !!activate;
    retry(player, problemCode(error));
    return persist(player);
  }
  delete player.needsActivation;
  const result = await measure(player, tab);
  const now = Date.now();
  player.probeAt = null;
  if (result.error) {
    retry(player, result.error);
    // A broken page must not block the rest of a loop. A single page or
    // one-shot playlist keeps waiting so it never silently loses content.
    if (!player.paused && player.config.loop && player.tabs.length > 1
      && now - player.waitingSince >= skipAfterMs) {
      return advance(player, 1, { skipPage: true });
    }
  } else {
    if (player.waitingSince != null) resetProbe(player);
    player.counts[player.page] = result.count;
    player.screen = result.screen;
    player.problem = result.flat ? 'flat' : '';
    beginDwell(player);
    // Re-align after delayed SPA layout, lazy panels and fullscreen resizing.
    if (now < player.settleUntil && !player.paused) player.probeAt = now + 2000;
  }
  await persist(player);
}

function refreshTime(page) {
  return page.refreshInterval ? Date.now() + page.refreshInterval * 1000 : null;
}

async function start(raw, windowId) {
  const config = normalize(raw);
  if (!await chrome.permissions.contains({ origins: origins(config) })) return finish('permission');
  const existingWindow = await (windowId == null ? chrome.windows.getLastFocused({ windowTypes: ['normal'] })
    : chrome.windows.get(windowId)).catch(() => null);
  const win = existingWindow || await chrome.windows.create({ focused: true });
  const existing = await chrome.tabs.query({ windowId: win.id });
  const tabs = [];
  const createdTabs = [];
  try {
    for (const page of config.pages) {
      let tab = existing.find(tab => (tab.pendingUrl || tab.url) === page.url && !tabs.includes(tab.id));
      if (!tab) {
        tab = await tabEdit(() => chrome.tabs.create({ windowId: win.id, url: page.url, active: false }));
        createdTabs.push(tab.id);
      }
      tabs.push(tab.id);
    }
    if (config.fullscreen && win.state !== 'fullscreen') {
      await chrome.windows.update(win.id, { state: 'fullscreen' });
    }
  } catch (error) {
    if (createdTabs.length) await chrome.tabs.remove(createdTabs).catch(() => {});
    throw error;
  }
  const player = {
    config, windowId: win.id, tabs, createdTabs, originalTab: existing.find(tab => tab.active)?.id,
    previousWindowState: config.fullscreen && win.state !== 'fullscreen' ? win.state : null,
    counts: config.pages.map(screenCount), refreshAt: config.pages.map(refreshTime),
    page: 0, screen: 0, cycle: 1, paused: false, due: null, remaining: null,
  };
  resetProbe(player);
  try {
    await show(player, true);
  } catch (error) {
    if (createdTabs.length) await chrome.tabs.remove(createdTabs).catch(() => {});
    await restoreWindow(player, true);
    throw error;
  }
}

async function advance(player, step, { manual = false, skipPage = false } = {}) {
  const [active] = await chrome.tabs.query({ active: true, windowId: player.windowId });
  const activate = manual || player.tabs.includes(active?.id);
  // Recheck the height before turning a page, including dashboards that
  // grow well after their initial load.
  if (!manual && !skipPage && pageAt(player).pagination === 'auto') {
    const tab = await ownedTab(player, player.page);
    if (!tab) return finish('closed');
    const current = await measure(player, tab);
    if (current.count) player.counts[player.page] = current.count;
  }
  const next = skipPage ? movePage : move;
  if (!next(player, step, manual)) return stop(player);
  player.due = null;
  player.remaining = null;
  resetProbe(player);
  // A previously unseen auto page has no known last screen.
  if (step < 0 && player.counts[player.page] === null) player.screen = Number.MAX_SAFE_INTEGER;
  await show(player, activate);
}

function tick() {
  return enqueue(async player => {
    if (!player || player.paused) return;
    const now = Date.now();
    for (const [i, at] of player.refreshAt.entries()) {
      if (!at || at > now) continue;
      const page = player.config.pages[i];
      player.refreshAt[i] = refreshTime(page);
      // Give a slow dashboard time to render its first usable view before
      // a short reload interval can repeatedly tear down its DOM.
      if (i === player.page && player.waitingSince != null && now - player.waitingSince < skipAfterMs
        && ['loading', 'noContainer', 'noTarget'].includes(player.problem)) continue;
      try {
        const tab = await ownedTab(player, i);
        if (!tab) return finish('closed');
        if (tab.status === 'complete' && matches(tab, page)) {
          await tabEdit(() => chrome.tabs.reload(tab.id));
          if (i === player.page) retry(player, 'loading');
        }
      } catch (error) {
        // Retry explicit refusals sooner. A background tab error should
        // never interrupt the current view or replay an uncertain reload.
        if (problemCode(error) === 'tabsBusy') player.refreshAt[i] = Date.now() + 3000;
      }
    }
    if (player.due && player.due <= now) return advance(player, 1);
    if (player.probeAt && player.probeAt <= now) return show(player);
    await persist(player);
  });
}

async function command(player, message) {
  if (message.type === 'stop') return stop(player);
  if (message.type === 'start') {
    if (!player) await start(message.config, message.windowId);
    return;
  }
  if (!player) return;
  switch (message.type) {
    case 'next': return advance(player, 1, { manual: true });
    case 'previous': return advance(player, -1, { manual: true });
    case 'focus':
      await tabEdit(() => chrome.tabs.update(player.tabs[player.page], { active: true }));
      return chrome.windows.update(player.windowId, { focused: true });
    case 'toggle':
      if (!player.paused) {
        holdDwell(player);
        player.paused = true;
        resetProbe(player);
        return persist(player);
      }
      player.paused = false;
      player.refreshAt = player.config.pages.map(refreshTime);
      resetProbe(player);
      return show(player);
  }
}

function openSettings(windowId) {
  return tabEdit(() => chrome.tabs.create({ windowId, url: chrome.runtime.getURL('index.html') }));
}

async function readCurrentPage(sender) {
  const tab = await chrome.tabs.get(sender.tab.id);
  const url = cleanUrl(tab.url || sender.url);
  const { origin, hostname } = new URL(url);
  if (origin !== new URL(sender.url).origin) throw new Error('badUrl');
  const title = (tab.title || '').trim().replace(/\s+/g, ' ').slice(0, 80) || hostname;
  return { tab, url, title };
}

async function addCurrentPage(sender) {
  const { tab, url, title } = await readCurrentPage(sender);
  const editors = await chrome.runtime.getContexts({
    contextTypes: ['TAB'], documentUrls: [chrome.runtime.getURL('index.html')],
  });
  const editor = editors.find(context => context.windowId === tab.windowId) || editors[0];
  if (editor) {
    const accepted = await chrome.runtime.sendMessage({
      type: 'addPageToDraft', targetTab: editor.tabId, page: { url, title },
    }).catch(() => false);
    if (accepted) {
      await tabEdit(() => chrome.tabs.update(editor.tabId, { active: true }));
      await chrome.windows.update(editor.windowId, { focused: true });
      return;
    }
  }
  const token = crypto.randomUUID();
  const key = 'addPage:' + token;
  await storage.set({ [key]: { title, url } });
  try {
    await tabEdit(() => chrome.tabs.create({ windowId: tab.windowId, url: chrome.runtime.getURL('index.html#add=' + token) }));
  } catch (error) {
    await storage.remove(key);
    throw error;
  }
}

async function currentCaptures(sender) {
  const { url } = await readCurrentPage(sender);
  const { config, quickCaptures = [] } = await local.get(['config', 'quickCaptures']);
  const captures = quickCaptures.filter(item => item.url === url);
  const saved = config?.pages.find(page => page.url === url);
  const page = captures.length ? captures.reduce(withCapture, saved) : saved?.pagination === 'manual' ? saved : null;
  return { url, captures, page };
}

async function captureCurrent(sender) {
  const { tab, url, title } = await readCurrentPage(sender);
  return writePlaylist(async () => {
    const { config, quickCaptures = [] } = await local.get(['config', 'quickCaptures']);
    const saved = config?.pages.find(page => page.url === url);
    const previous = quickCaptures.filter(item => item.url === url);
    if (!saved && !previous.length) {
      const urls = new Set([...(config?.pages || []), ...quickCaptures].map(page => page.url));
      if (urls.size >= limit) throw new Error('pageLimit');
    }
    const [response] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [sender.documentId] }, func: positionScreen,
      args: [{ origin: new URL(url).origin, container: previous[0]?.container || saved?.container,
        inspect: { url, preferAuto: saved?.pagination === 'manual' } }],
    });
    if (!response?.result || response.result.error) throw new Error(response?.result?.error || 'unavailable');
    const capture = { id: crypto.randomUUID(), url, title, ...response.result };
    const page = previous.reduce(withCapture, saved);
    withCapture(page, capture);
    await local.set({ quickCaptures: [...quickCaptures, capture] });
  });
}

async function saveCurrentCaptures(sender) {
  const { url } = await readCurrentPage(sender);
  return writePlaylist(async () => {
    const { config, quickCaptures = [] } = await local.get(['config', 'quickCaptures']);
    const captures = quickCaptures.filter(item => item.url === url);
    if (!captures.length) return;
    const pages = [...(config?.pages || [])];
    const index = pages.findIndex(page => page.url === url);
    if (index < 0 && pages.length >= limit) throw new Error('pageLimit');
    pages[index < 0 ? pages.length : index] = captures.reduce(withCapture, pages[index]);
    await local.set({ config: normalize({ ...(config || initialPlaylist()), pages }),
      quickCaptures: quickCaptures.filter(item => item.url !== url), quickSave: { ids: captures.map(item => item.id) } });
  });
}

async function toolbar(tab) {
  if (!/^https?:/.test(tab.url || '')) return openSettings(tab.windowId);
  const { language = navigator.language.startsWith('zh') ? 'zh' : 'en' } = await local.get('language');
  const keys = ['player', 'dragPlayer', 'idle', 'paused', 'active', 'retrying', 'screens', 'remaining',
    'play', 'previous', 'next', 'pause', 'resume', 'toggle', 'focus', 'stop', 'settings', 'addCurrent',
    'capture', 'saveCaptures', 'positionDetails', 'exportPositions', 'captureSummary', 'captureMetrics',
    'captureScope', 'capturePending', 'saved', ...problems];
  const labels = Object.fromEntries(keys.map(key => [key, translate(language, key)]));
  labels.close = translate(language, 'closePlayer');
  labels.permission = translate(language, 'panelPermission');
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: togglePanel, args: [labels] });
  } catch {
    await openSettings(tab.windowId);
  }
}

async function panelState() {
  const { player, problem } = await storage.get(['player', 'problem']);
  if (!player) return { status: 'idle', canStart: !!(await local.get('config')).config, problem };
  // The page overlay only needs progress and status, without playlist data.
  return {
    status: playbackStatus(player), problem: player.problem,
    due: player.due, remaining: player.remaining,
    page: player.page + 1, pages: player.config.pages.length,
    screen: player.screen + 1, screens: player.counts[player.page],
  };
}

async function panelCommand(action, sender) {
  if (action === 'settings') return openSettings(sender.tab.windowId);
  if (action === 'addCurrent') return addCurrentPage(sender);
  if (action === 'capture') return captureCurrent(sender);
  if (action === 'saveCaptures') return saveCurrentCaptures(sender);
  if (action === 'play') {
    return enqueue(async player => {
      const { config } = await local.get('config');
      if (!player && config) await start(config, sender.tab.windowId);
    });
  }
  if (['previous', 'next', 'toggle', 'focus', 'stop'].includes(action)) {
    return enqueue(player => command(player, { type: action }));
  }
}

chrome.action.onClicked.addListener(tab => { toolbar(tab).catch(console.error); });
chrome.alarms.onAlarm.addListener(event => { if (event.name === alarm) tick(); });
chrome.commands.onCommand.addListener(type => enqueue(player => command(player, { type })));
chrome.runtime.onConnect.addListener(port => {
  const { sender } = port;
  if (port.name !== 'wallloop.panel' || sender?.id !== chrome.runtime.id || !sender.tab
    || sender.frameId !== 0 || !/^https?:/.test(sender.url || '')) return;
  let connected = true;
  let revision = 0;
  function send(message) {
    if (!connected) return;
    try { port.postMessage(message); } catch { /* The page may have closed. */ }
  }
  async function update() {
    const latest = ++revision;
    try {
      const [state, positions] = await Promise.all([panelState(), currentCaptures(sender).catch(() => null)]);
      if (latest === revision) send({ state, positions });
    } catch (error) { if (latest === revision) send({ stateError: problemCode(error, 'storageFailed') }); }
  }
  function changed(changes, area) {
    if ((area === 'session' && (changes.player || changes.problem)) || (area === 'local' && (changes.config || changes.quickCaptures))) update();
  }
  function navigated(tabId, change) {
    if (tabId === sender.tab.id && change.url) update();
  }
  chrome.storage.onChanged.addListener(changed);
  chrome.tabs.onUpdated.addListener(navigated);
  port.onDisconnect.addListener(() => {
    connected = false;
    chrome.storage.onChanged.removeListener(changed);
    chrome.tabs.onUpdated.removeListener(navigated);
  });
  port.onMessage.addListener(async action => {
    try {
      const result = await panelCommand(action, sender);
      send(result?.error ? { error: result.error } : { done: action });
    } catch (error) {
      send({ error: problemCode(error, action === 'capture' ? 'unavailable' : 'failed') });
    }
  });
  update();
});
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  // Chromium may keep the original #add token in sender.url even after
  // the editor strips it with history.replaceState. Trust only our top-level
  // editor, allowing exactly the draft fragment we generate ourselves.
  const editor = chrome.runtime.getURL('index.html');
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.url?.startsWith(editor)
    || (sender.url !== editor && !/^#add=[\da-f-]{36}$/.test(sender.url.slice(editor.length)))) return;
  enqueue(player => command(player, { ...message, windowId: sender.tab?.windowId })).then(respond);
  return true;
});
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.status !== 'complete' && change.status !== 'loading') return;
  enqueue(async player => {
    if (!player || player.paused || id !== player.tabs[player.page]) return;
    if (change.status === 'complete' && player.waitingSince == null) resetProbe(player);
    await show(player);
  });
});
function onTabLost(id) {
  enqueue(async player => {
    if (!player?.tabs.includes(id)) return;
    await finish('closed');
    await restoreWindow(player);
  });
}
chrome.tabs.onRemoved.addListener(onTabLost);
chrome.tabs.onDetached.addListener(onTabLost);
// A service-worker wake (e.g. a panel reconnect) is NOT a browser startup.
// Restore the short timer from the existing session without moving, opening
// tabs, or restarting a paused player. The queue handles racing alarm events.
enqueue(async player => { if (player) await schedule(player, true); });

chrome.runtime.onStartup.addListener(() => enqueue(async player => {
  const { startup, config } = await local.get(['startup', 'config']);
  if (!player && startup && config) await start(config);
}));
