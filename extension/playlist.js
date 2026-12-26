export const limit = 32;
export const maxPositions = 100;

export function writePlaylist(action) {
  return navigator.locks.request('wallloop-playlist', action);
}

export function blankPage(index) {
  return {
    name: 'Dashboard ' + String.fromCharCode(65 + index % 26),
    url: '', pagination: 'auto', count: 2, durationPerPage: 30, refreshInterval: 0,
    overlap: 0, container: '', positions: '0%\n100%',
  };
}

export function initialPlaylist() {
  return { version: 1, loop: true, fullscreen: false, pages: [blankPage(0)] };
}

function requireValue(ok, code) {
  if (!ok) throw new Error(code);
}

function number(value, min, max, code) {
  requireValue(Number.isInteger(value) && value >= min && value <= max, code);
  return value;
}

export function cleanUrl(value) {
  requireValue(typeof value === 'string' && /^https?:\/\//i.test(value.trim())
    && value.length <= 8192 && !/[\x00-\x1f\\]/.test(value), 'badUrl');
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error('badUrl'); }
  requireValue(url.hostname && !url.hostname.includes('*'), 'badUrl');
  const sensitive = /^(?:(?:access|refresh|id|auth|api|private)?token|auth|authorization|apikey|key|secret|clientsecret|password|passwd|pwd|signature|sig|session|sessionid|jwt|xamzsignature|xamzcredential|xamzsecuritytoken)$/i;
  const parts = [url.searchParams, new URLSearchParams(url.hash.slice(1).replace(/^.*?\?/, ''))];
  requireValue(!url.username && !url.password && !parts.some(params =>
    [...params.keys()].some(key => sensitive.test(key.replace(/[-_]/g, '')))), 'credentials');
  return url.href;
}

export function origins(config) {
  return [...new Set(config.pages.map(page => new URL(page.url).origin + '/*'))];
}

// One line per position. A trailing " @ 15" overrides this screen's dwell time.
export function positionLines(text) {
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

export function withCapture(page, capture) {
  const lines = page?.pagination === 'manual' ? positionLines(page.positions) : [];
  if (lines.length >= maxPositions) throw new Error('pickLimit');
  if (lines.length && page.container && page.container !== capture.container) throw new Error('pickSameContainer');
  return {
    ...(page || { ...blankPage(0), name: capture.title, url: capture.url }),
    pagination: 'manual', container: capture.container, positions: [...lines, capture.top + 'px'].join('\n'),
    positionMetrics: { ...(page?.positionMetrics || {}), [capture.top]: { max: capture.max, height: capture.height } },
  };
}

export function parsePositions(text) {
  const lines = positionLines(text);
  requireValue(lines.length > 0 && lines.length <= maxPositions, 'badPosition');
  return lines.map(line => {
    const [target, seconds, extra] = line.split(/\s+@\s*/);
    requireValue(target && target.length <= 256 && extra === undefined, 'badPosition');
    const duration = seconds === undefined ? null : number(Number(seconds), 1, 86400, 'badDuration');
    const match = /^(\d+(?:\.\d+)?)(%|px)$/.exec(target);
    if (!match) {
      // A leading dot may introduce a CSS class. Reject malformed numeric offsets.
      requireValue(!/^(?:\+|-?\.?\d|\.$)/.test(target), 'badPosition');
      return { type: 'selector', value: target, duration };
    }
    const value = Number(match[1]);
    requireValue(value <= (match[2] === '%' ? 100 : 1e8), 'badPosition');
    return { type: match[2], value, duration };
  });
}

function normalizePage(input, index) {
  requireValue(input && typeof input === 'object' && !Array.isArray(input), 'badFile');
  const page = { ...blankPage(index), ...input };
  const url = cleanUrl(page.url);
  requireValue(typeof page.name === 'string' && page.name.trim() && page.name.length <= 80, 'badName');
  requireValue(['fixed', 'auto', 'manual'].includes(page.pagination), 'badFile');
  requireValue(typeof page.container === 'string' && page.container.length <= 256, 'badSelector');
  requireValue(typeof page.positions === 'string' && page.positions.length <= 30000, 'badPosition');
  let positions = [];
  if (page.pagination === 'manual') {
    try { positions = parsePositions(page.positions); }
    catch (error) { throw Object.assign(error, { field: 'positions' }); }
  }
  const metrics = {};
  for (const { type, value } of positions) {
    const data = page.positionMetrics?.[value];
    if (type === 'px' && Number.isInteger(data?.max) && Number.isInteger(data.height)
      && data.max >= value && data.max <= 1e8 && data.height > 0 && data.height <= 1e8) {
      metrics[value] = { max: data.max, height: data.height };
    }
  }
  return {
    name: page.name.trim(), url, pagination: page.pagination,
    count: number(page.count, 1, 100, 'badCount'),
    durationPerPage: number(page.durationPerPage, 1, 86400, 'badDuration'),
    refreshInterval: number(page.refreshInterval, page.refreshInterval === 0 ? 0 : 5, 86400, 'badRefresh'),
    container: page.container.trim(),
    overlap: number(page.overlap, 0, 2000, 'badOverlap'),
    positions: page.positions.trim(),
    ...(Object.keys(metrics).length ? { positionMetrics: metrics } : {}),
  };
}

export function normalize(input) {
  requireValue(input && (input.version === undefined || input.version === 1)
    && Array.isArray(input.pages) && input.pages.length && input.pages.length <= limit, 'badFile');
  for (const flag of ['loop', 'fullscreen']) {
    requireValue(input[flag] === undefined || typeof input[flag] === 'boolean', 'badFile');
  }
  return {
    version: 1, loop: input.loop ?? true, fullscreen: input.fullscreen ?? true,
    pages: input.pages.map((page, index) => {
      try { return normalizePage(page, index); }
      catch (error) { error.page = index + 1; throw error; }
    }),
  };
}

export function screenCount(page) {
  if (page.pagination === 'auto') return null;
  return page.pagination === 'fixed' ? page.count : parsePositions(page.positions).length;
}

export function dwell(page, screen) {
  const position = page.pagination === 'manual' && parsePositions(page.positions)[screen];
  return position?.duration ?? page.durationPerPage;
}

export function playbackStatus(player) {
  if (player.paused) return 'paused';
  return player.waitingSince != null ? 'retrying' : 'active';
}

export function move(state, step, manual = false) {
  const next = state.screen + step;
  if (next >= 0 && next < state.counts[state.page]) {
    state.screen = next;
    return true;
  }
  return movePage(state, step, manual);
}

export function movePage(state, step, manual = false) {
  const length = state.counts.length;
  const page = state.page + step;
  if (page >= length || page < 0) {
    if (!state.config.loop && !manual) return false;
    state.cycle = Math.max(1, state.cycle + step);
  }
  state.page = (page + length) % length;
  state.screen = step === 1 ? 0 : (state.counts[state.page] ?? 1) - 1;
  return true;
}
