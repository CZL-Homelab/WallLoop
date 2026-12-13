import { dwell, move, normalize, origins, parsePositions, screenCount } from './playlist.js';
import { positionScreen } from './scroll.js';

const alarm = 'wallloop.tick';
const storage = chrome.storage.session;
const local = chrome.storage.local;
let timer;
let queue = Promise.resolve();

local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

// Commands, page loads and alarm wakeups may arrive together. Read the latest
// session inside the queue so only one event can advance a given deadline.
function enqueue(action) {
  const task = queue.then(async () => action((await storage.get('player')).player));
  queue = task.catch(async () => {
    await finish('failed');
  });
  return task;
}

function schedule(player) {
  clearTimeout(timer);
  const times = [player.probeAt];
  if (!player.paused) times.push(player.due, ...player.refreshAt);
  const next = Math.min(...times.filter(Boolean));
  if (!Number.isFinite(next)) return chrome.alarms.clear(alarm);
  const delay = Math.max(0, next - Date.now());
  // Short waits need sub-alarm precision. An alarm backs up the timeout
  // across MV3 worker suspension, sleep and browser resource pressure.
  timer = setTimeout(tick, delay);
  return chrome.alarms.create(alarm, { when: Date.now() + Math.max(30000, delay) });
}

async function persist(player) {
  await storage.set({ player });
  await schedule(player);
  await chrome.action.setBadgeBackgroundColor({ color: player.paused ? '#a15209' : '#5943d1' });
  await chrome.action.setBadgeText({ text: player.paused ? 'II' : String(player.page + 1) });
}

async function finish(problem = '') {
  clearTimeout(timer);
  await chrome.alarms.clear(alarm);
  await storage.set({ player: null, problem });
  await chrome.action.setBadgeText({ text: problem ? '!' : '' });
}

function pageAt(player) {
  return player.config.pages[player.page];
}

async function ownedTab(player, index) {
  const tab = await chrome.tabs.get(player.tabs[index]).catch(() => null);
  return tab?.windowId === player.windowId ? tab : null;
}

function matches(tab, page) {
  try { return new URL(tab.url).origin === new URL(page.url).origin; }
  catch { return false; }
}

async function stop(player) {
  await finish();
  if (!player) return;
  // Never close the entire window. It may now contain unrelated tabs.
  for (const [i, page] of player.config.pages.entries()) {
    const tab = await ownedTab(player, i);
    if (tab && (matches(tab, page) || tab.pendingUrl === page.url)) {
      await chrome.tabs.remove(tab.id).catch(() => {});
    }
  }
}

function resetProbe(player) {
  player.probeAt = null;
  player.settleUntil = Date.now() + 12000;
  player.problem = '';
}

function pause(player) {
  player.paused = true;
  player.remaining = player.due ? Math.max(0, player.due - Date.now()) : null;
  player.due = null;
  player.probeAt = null;
}

function beginDwell(player) {
  const ms = dwell(pageAt(player), player.screen) * 1000;
  if (player.paused) player.remaining ??= ms;
  else player.due ??= Date.now() + ms;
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

async function show(player) {
  const tab = await ownedTab(player, player.page);
  if (!tab) return finish('closed');
  if (!tab.active) await chrome.tabs.update(tab.id, { active: true });
  const result = await measure(player, tab);
  const now = Date.now();
  const settling = now < player.settleUntil;
  player.probeAt = null;
  if (result.error) {
    player.problem = result.error;
    if (settling && !['badSelector', 'badOverlap'].includes(result.error)) {
      player.probeAt = now + 750;
    } else {
      if (!player.paused) pause(player);
    }
  } else {
    player.counts[player.page] = result.count;
    player.screen = result.screen;
    player.problem = result.flat ? 'flat' : '';
    beginDwell(player);
    // Re-align after delayed SPA layout, lazy panels and fullscreen resizing.
    if (settling && !player.paused) player.probeAt = now + 2000;
  }
  await persist(player);
}

function refreshTime(page) {
  return page.refreshInterval ? Date.now() + page.refreshInterval * 1000 : null;
}

async function start(raw) {
  const config = normalize(raw);
  if (!await chrome.permissions.contains({ origins: origins(config) })) return finish('permission');
  const win = await chrome.windows.create({
    url: config.pages.map(page => page.url), focused: true,
    state: config.fullscreen ? 'fullscreen' : 'normal',
  });
  const tabs = win.tabs || await chrome.tabs.query({ windowId: win.id });
  const player = {
    config, windowId: win.id, tabs: tabs.map(tab => tab.id),
    counts: config.pages.map(screenCount), refreshAt: config.pages.map(refreshTime),
    page: 0, screen: 0, cycle: 1, paused: false, due: null, remaining: null,
  };
  resetProbe(player);
  await storage.set({ problem: '' });
  await show(player);
}

async function advance(player, step, manual) {
  // Recheck the height before turning a page, including dashboards that
  // grow well after their initial load.
  if (!manual && pageAt(player).pagination === 'auto') {
    const tab = await ownedTab(player, player.page);
    if (!tab) return finish('closed');
    const current = await measure(player, tab);
    if (current.count) player.counts[player.page] = current.count;
  }
  if (!move(player, step, manual)) return stop(player);
  player.due = null;
  player.remaining = null;
  resetProbe(player);
  // A previously unseen auto page has no known last screen.
  if (step < 0 && player.counts[player.page] === null) player.screen = Number.MAX_SAFE_INTEGER;
  await show(player);
}

function tick() {
  return enqueue(async player => {
    if (!player) return;
    const now = Date.now();
    if (!player.paused) {
      for (const [i, at] of player.refreshAt.entries()) {
        if (!at || at > now) continue;
        const tab = await ownedTab(player, i);
        if (!tab) return finish('closed');
        const page = player.config.pages[i];
        if (tab.status === 'complete' && matches(tab, page)) {
          await chrome.tabs.reload(tab.id);
          if (i === player.page) {
            resetProbe(player);
            player.probeAt = now + 750;
          }
        }
        player.refreshAt[i] = refreshTime(page);
      }
      if (player.due && player.due <= now) return advance(player, 1, false);
    }
    if (player.probeAt && player.probeAt <= now) return show(player);
    await persist(player);
  });
}

async function command(player, message) {
  if (message.type === 'stop') return stop(player);
  if (message.type === 'start') {
    if (!player) await start(message.config);
    return;
  }
  if (!player) return;
  switch (message.type) {
    case 'next': return advance(player, 1, true);
    case 'previous': return advance(player, -1, true);
    case 'focus': return chrome.windows.update(player.windowId, { focused: true });
    case 'toggle':
      if (!player.paused) {
        pause(player);
        return persist(player);
      }
      player.paused = false;
      player.due = player.remaining == null ? null : Date.now() + player.remaining;
      player.remaining = null;
      player.refreshAt = player.config.pages.map(refreshTime);
      resetProbe(player);
      return show(player);
  }
}

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.alarms.onAlarm.addListener(event => { if (event.name === alarm) tick(); });
chrome.commands.onCommand.addListener(type => enqueue(player => command(player, { type })));
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.url !== chrome.runtime.getURL('index.html')) return;
  enqueue(player => command(player, message)).then(() => respond(true), () => respond(false));
  return true;
});
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.status !== 'complete') return;
  enqueue(async player => {
    if (!player || player.paused || id !== player.tabs[player.page]) return;
    resetProbe(player);
    await show(player);
  });
});
function onTabLost(id) {
  enqueue(player => player?.tabs.includes(id) && finish('closed'));
}
chrome.tabs.onRemoved.addListener(onTabLost);
chrome.tabs.onDetached.addListener(onTabLost);
chrome.runtime.onStartup.addListener(() => enqueue(async player => {
  const { startup, config } = await local.get(['startup', 'config']);
  if (!player && startup && config) await start(config);
}));
