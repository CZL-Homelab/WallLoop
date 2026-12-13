// Runs in the main frame's isolated world after a toolbar click.
export function togglePanel(labels) {
  if (globalThis.wallLoopPanel) {
    globalThis.wallLoopPanel();
    return;
  }

  const host = document.createElement('div');
  host.dataset.wallloopPanel = '';
  host.popover = 'manual';
  host.setAttribute('role', 'region');
  host.setAttribute('aria-label', labels.player);
  const shadow = host.attachShadow({ mode: 'closed' });
  const style = new CSSStyleSheet();
  style.replaceSync(`
    :host {
      all: initial !important;
      display: none !important;
    }
    :host(:popover-open) {
      box-sizing: border-box !important;
      display: block !important;
      position: fixed !important;
      inset: var(--wallloop-top, 12px) var(--wallloop-right, 12px) auto var(--wallloop-left, auto) !important;
      margin: 0 !important;
      width: min(296px, calc(100vw - 24px)) !important;
      max-height: calc(100vh - 24px) !important;
      overflow: auto !important;
      border: 1px solid #e0e3ec !important;
      border-radius: 12px !important;
      box-shadow: 0 8px 28px #22213f32 !important;
      background: #fff !important;
      color: #202138 !important;
      font: 14px/1.45 system-ui, sans-serif !important;
      color-scheme: light !important;
    }
    [hidden] { display: none !important; }
    header, .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    header { background: #f4f2ff; padding: 5px 9px 5px 13px; cursor: grab; touch-action: none; user-select: none; }
    header:active { cursor: grabbing; }
    section { padding: 10px 12px 12px; }
    .row { flex-wrap: wrap; }
    .row + .row, p { margin: 8px 0 0; }
    .muted { color: #686e84; font-size: 12px; }
    time { font-weight: 650; font-variant-numeric: tabular-nums; }
    [role="alert"] { color: #a53c15; font-size: 12px; }
    [role="alert"]:empty { display: none; }
    button {
      background: #f4f2ff; border: 1px solid #e2ddfa; border-radius: 6px; color: #4533a2;
      min-width: 34px; min-height: 32px; padding: 3px 8px; font: inherit; cursor: pointer;
    }
    button:hover { background: #ebe7ff; }
    button:focus-visible { outline: 2px solid #5f48db; outline-offset: 2px; }
    button:disabled { opacity: .45; cursor: default; }
    button[data-control="toggle"], button[data-control="play"] { background: #5f48db; color: #fff; }
    button[data-control="close"] { min-width: 28px; border: 0; padding: 0; font-size: 20px; }
  `);
  shadow.adoptedStyleSheets = [style];

  const button = (key, glyph) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.control = key;
    el.textContent = glyph || labels[key];
    el.setAttribute('aria-label', labels[key]);
    el.title = labels[key];
    return el;
  };
  const header = document.createElement('header');
  header.title = labels.dragPlayer;
  const brand = document.createElement('strong');
  brand.textContent = 'WallLoop';
  header.append(brand, button('close', '×'));
  const section = document.createElement('section');
  const statusRow = document.createElement('div');
  statusRow.className = 'row';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  status.textContent = labels.idle;
  const clock = document.createElement('time');
  statusRow.append(status, clock);
  const progress = document.createElement('p');
  progress.className = 'muted';
  const problem = document.createElement('p');
  problem.setAttribute('role', 'alert');
  const transport = document.createElement('div');
  transport.className = 'row';
  transport.hidden = true;
  const pause = button('toggle', labels.pause);
  transport.append(button('previous', '◀'), pause, button('next', '▶'), button('stop', '■'));
  const footer = document.createElement('div');
  footer.className = 'row';
  const play = button('play');
  play.hidden = true;
  footer.append(play, button('focus', '↗'), button('settings'));
  const quick = document.createElement('div');
  quick.className = 'row';
  quick.append(button('addCurrent'));
  const focus = footer.querySelector('[data-control="focus"]');
  focus.hidden = true;
  section.append(statusRow, progress, problem, transport, footer, quick);
  shadow.append(header, section);

  let timer;
  let busy = false;
  let connection;
  let currentState;
  function updateClock() {
    const { status, due, remaining } = currentState || {};
    const ms = status === 'paused' ? remaining : due && due - Date.now();
    const seconds = ms == null ? null : Math.max(0, Math.ceil(ms / 1000));
    clock.textContent = seconds == null ? '–:–' : Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    clock.setAttribute('aria-label', labels.remaining + ' ' + clock.textContent);
  }
  function render(state) {
    currentState = state;
    const running = state.status !== 'idle';
    status.textContent = labels[state.status];
    progress.hidden = !running;
    progress.textContent = running ? state.page + ' / ' + state.pages + ' · '
      + state.screen + ' / ' + (state.screens ?? '–') + ' ' + labels.screens : '';
    clock.hidden = !running;
    updateClock();
    problem.textContent = state.problem ? labels[state.problem] || labels.failed : '';
    transport.hidden = focus.hidden = !running;
    play.hidden = running || !state.canStart;
    pause.textContent = pause.title = state.status === 'paused' ? labels.resume : labels.pause;
    pause.setAttribute('aria-label', pause.title);
    constrain();
  }

  function connect() {
    if (connection || !chrome.runtime?.id) return;
    try {
      const port = chrome.runtime.connect({ name: 'wallloop.panel' });
      connection = port;
      port.onMessage.addListener(({ state, done, error }) => {
        if (connection !== port) return;
        if (state) render(state);
        if (done || error) busy = false;
        if (error) problem.textContent = labels[error] || labels.failed;
      });
      port.onDisconnect.addListener(() => {
        const error = chrome.runtime.lastError;
        if (connection !== port) return;
        connection = null;
        busy = false;
        if (error) problem.textContent = labels.failed;
      });
    } catch { problem.textContent = labels.failed; }
  }

  let drag;
  function move(left, top) {
    const { width, height } = host.getBoundingClientRect();
    const x = Math.max(0, Math.min(left, innerWidth - width));
    const y = Math.max(0, Math.min(top, innerHeight - height));
    host.style.setProperty('--wallloop-left', x + 'px');
    host.style.setProperty('--wallloop-top', y + 'px');
    host.style.setProperty('--wallloop-right', 'auto');
  }
  header.addEventListener('pointerdown', event => {
    if (!event.isTrusted || !event.isPrimary || event.button !== 0 || event.target.closest('button')) return;
    const { left, top } = host.getBoundingClientRect();
    drag = { x: event.clientX - left, y: event.clientY - top };
    header.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  header.addEventListener('pointermove', event => {
    if (drag && header.hasPointerCapture(event.pointerId)) move(event.clientX - drag.x, event.clientY - drag.y);
  });
  header.addEventListener('lostpointercapture', () => { drag = null; });
  function constrain() {
    const rect = host.getBoundingClientRect();
    if (rect.right > innerWidth || rect.bottom > innerHeight) move(rect.left, rect.top);
  }

  function hide() {
    if (host.matches(':popover-open')) host.hidePopover();
    clearInterval(timer);
    window.removeEventListener('resize', constrain);
    connection?.disconnect();
    connection = null;
    busy = false;
  }
  shadow.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.control;
    if (!action || !event.isTrusted) return;
    event.stopPropagation();
    if (action === 'close') return hide();
    connect();
    if (busy || !connection) return;
    busy = true;
    try {
      connection.postMessage(action);
    } catch {
      busy = false;
      problem.textContent = labels.failed;
    }
  });
  shadow.addEventListener('keydown', event => {
    if (event.isTrusted && event.key === 'Escape') {
      event.stopPropagation();
      hide();
    }
  });

  globalThis.wallLoopPanel = () => {
    if (host.matches(':popover-open')) return hide();
    if (!host.isConnected) document.documentElement.append(host);
    host.showPopover();
    constrain();
    window.addEventListener('resize', constrain);
    clearInterval(timer);
    timer = setInterval(() => {
      if (!host.matches(':popover-open')) return hide();
      if (document.hidden) return;
      connect();
      if (currentState && currentState.status !== 'idle') updateClock();
    }, 1000);
    connect();
  };
  globalThis.wallLoopPanel();
}
