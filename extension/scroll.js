// Runs in the isolated world of the main frame. Keep this function self-contained.
export function positionScreen({ origin, container, mode, overlap, count, positions, screen, picker, inspect }) {
  if (location.origin !== origin) return { error: 'redirect' };
  const root = document.scrollingElement || document.documentElement;
  function findScroller() {
    if (container) return document.querySelector(container);
    // Dashboards often lock the document and scroll a nested viewport.
    let scroller = root;
    const area = innerWidth * innerHeight;
    let best = root.scrollHeight > root.clientHeight + 2 ? area * 0.8 : 0;
    for (const el of document.querySelectorAll('div, main, section, article, [role="main"]')) {
      const size = el.clientWidth * el.clientHeight;
      if (size <= best || size < area * 0.15 || el.clientWidth < innerWidth * 0.4
        || el.scrollHeight <= el.clientHeight + 2) continue;
      const bounds = el.getBoundingClientRect();
      if (bounds.bottom <= 0 || bounds.right <= 0 || bounds.top >= innerHeight
        || bounds.left >= innerWidth || !/auto|scroll|overlay/.test(getComputedStyle(el).overflowY)) continue;
      best = size;
      scroller = el;
    }
    return scroller;
  }

  function positionOffset(scroller, { type, value }, max) {
    if (type === '%') return max * value / 100;
    if (type === 'px') return value;
    const el = scroller.querySelector(value);
    if (!el) return null;
    const offset = scroller === root ? 0 : scroller.getBoundingClientRect().top + scroller.clientTop;
    return el.getBoundingClientRect().top - offset + scroller.scrollTop;
  }

  function scrollTo(scroller, top, max) {
    scroller.scrollTo({ top: Math.min(max, Math.max(0, top)), behavior: 'instant' });
  }

  try {
    if (picker) return selectPositions();
    if (inspect && location.href !== inspect.url) return { error: 'redirect' };
    const lastScrolled = inspect && globalThis.wallLoopPanel?.lastScrolled;
    const keepContainer = container || inspect?.preferAuto;
    const scroller = !keepContainer && lastScrolled?.isConnected ? lastScrolled : findScroller();
    const height = scroller?.clientHeight;
    if (!height) return { error: 'noContainer' };
    const max = Math.max(0, scroller.scrollHeight - height);
    if (inspect) {
      if (keepContainer && lastScrolled?.isConnected && lastScrolled !== scroller) return { error: 'pickSameContainer' };
      const selector = container || selectorFor(scroller);
      if (!selector) return { error: 'pickContainer' };
      return { container: selector, top: Math.max(0, Math.round(scroller.scrollTop)), max, height };
    }
    const stride = Math.max(1, height - overlap);
    if (mode === 'auto') {
      if (overlap >= height) return { error: 'badOverlap' };
      count = Math.ceil(max / stride) + 1;
    }
    screen = Math.max(0, Math.min(screen, count - 1));
    let top = max * screen / Math.max(1, count - 1);
    if (mode === 'auto') top = stride * screen;
    if (mode === 'manual') {
      top = positionOffset(scroller, positions[screen], max);
      if (top === null) return { error: 'noTarget' };
    }
    scrollTo(scroller, top, max);
    return { count, screen, flat: !max && count > 1 };
  } catch {
    return { error: 'badSelector' };
  }

  function selectorFor(scroller) {
    let suffix = '';
    for (let el = scroller; el; el = el.parentElement) {
      const anchors = [el.id && '#' + CSS.escape(el.id), CSS.escape(el.localName)];
      for (const anchor of anchors) {
        if (anchor && anchor.length + suffix.length <= 256) {
          const matches = document.querySelectorAll(anchor);
          if (matches.length === 1 && matches[0] === el) return anchor + suffix;
        }
      }
      if (!el.parentElement) break;
      const index = Array.prototype.indexOf.call(el.parentElement.children, el);
      suffix = ' > :nth-child(' + (index + 1) + ')' + suffix;
    }
    return '';
  }

  function selectPositions() {
    const { labels, defaultDuration, limit, existingCount, lastPosition } = picker;
    const previewUrl = location.href;
    const captures = [];
    let selectedScroller;
    let lastScrolled;
    let selectedContainer;
    const host = document.createElement('div');
    host.dataset.wallloopPicker = '';
    host.popover = 'manual';
    const shadow = host.attachShadow({ mode: 'open' });
    const styles = new CSSStyleSheet();
    styles.replaceSync(`
      :host {
        all: initial;
        position: fixed;
        inset: auto 16px 16px auto;
        margin: 0;
        box-sizing: border-box;
        width: min(370px, calc(100vw - 32px));
        max-height: calc(100vh - 32px);
        overflow: auto;
        padding: 16px;
        border: 1px solid #d8d4fa;
        border-radius: 12px;
        background: white;
        box-shadow: 0 4px 24px #20213838;
        color: #202138;
        font: 14px/1.5 system-ui, sans-serif;
      }
      :host(:popover-open) { display: block; }
      p { margin: 0 0 10px; }
      label, div { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      label + label { margin-top: 8px; }
      input, button { font: inherit; border-radius: 6px; border: 1px solid #d8d4fa; padding: 5px 8px; }
      input[type="number"] { width: 5.5em; }
      button { background: #f4f2ff; color: #4533a2; cursor: pointer; }
      button:disabled { opacity: .5; cursor: default; }
      button:first-child { background: #5f48db; border-color: #5f48db; color: white; }
      [role="status"] { margin: 10px 0; }
    `);
    shadow.adoptedStyleSheets = [styles];
    host.setAttribute('role', 'region');
    host.setAttribute('aria-label', labels.title);
    const help = document.createElement('p');
    help.textContent = labels.help;
    const label = document.createElement('label');
    label.textContent = labels.dwell;
    const seconds = document.createElement('input');
    seconds.type = 'number';
    seconds.min = '1';
    seconds.max = '86400';
    seconds.placeholder = String(defaultDuration);
    label.append(seconds);
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const controls = document.createElement('div');
    for (const key of ['capture', 'undo', 'finish', 'cancel']) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.action = key;
      button.textContent = labels[key];
      controls.append(button);
    }
    const [capture, undo, finish] = controls.children;
    const keepLabel = document.createElement('label');
    const keep = document.createElement('input');
    keep.type = 'checkbox';
    keep.checked = existingCount > 0;
    keepLabel.append(keep, labels.keep.replace('{count}', existingCount));
    function captureLimit() {
      return limit - (keep.checked ? existingCount : 0);
    }
    function appendError() {
      if (!keep.checked) return '';
      if (captures.length > captureLimit()) return labels.limit;
      if (captures.length && !container && selectedScroller !== findScroller()) return labels.sameContainer;
      return '';
    }
    function update() {
      const error = appendError();
      const atLimit = captures.length >= captureLimit();
      capture.disabled = atLimit || !!error;
      undo.disabled = !captures.length;
      finish.disabled = !captures.length || !!error;
      status.textContent = error || (atLimit ? labels.limit : labels.count.replace('{count}', String(captures.length)));
    }
    update();
    shadow.append(help, label);
    if (existingCount) shadow.append(keepLabel);
    shadow.append(status, controls);
    document.documentElement.append(host);
    host.showPopover();
    if (lastPosition) {
      try {
        const scroller = findScroller();
        if (scroller?.clientHeight) {
          const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
          const top = positionOffset(scroller, lastPosition, max);
          if (top !== null) scrollTo(scroller, top, max);
        }
      } catch { /* Previous positions may point to content that has yet to load. */ }
    }

    return new Promise(resolve => {
      const listeners = new AbortController();
      function trackScroll(event) {
        if (event.target === document) lastScrolled = root;
        else if (event.target !== host && event.target instanceof Element) lastScrolled = event.target;
      }
      function close(result) {
        listeners.abort();
        host.remove();
        resolve(result);
      }
      function escape(event) {
        if (event.key !== 'Escape' || !event.isTrusted) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        close({ captures: [] });
      }
      const options = { capture: true, signal: listeners.signal };
      window.addEventListener('pagehide', () => close({ error: 'pickUnavailable' }), options);
      window.addEventListener('keydown', escape, options);
      if (!container) window.addEventListener('scroll', trackScroll, options);
      keep.addEventListener('change', update, options);
      controls.addEventListener('click', event => {
        if (!event.isTrusted) return;
        if (location.href !== previewUrl) {
          close({ error: 'pickUnavailable' });
          return;
        }
        switch (event.target.dataset.action) {
          case 'capture': {
            if (!seconds.reportValidity()) return;
            let scroller;
            try {
              scroller = captures.length ? document.querySelector(selectedContainer)
                : keep.checked ? findScroller() : lastScrolled?.isConnected ? lastScrolled : findScroller();
            } catch { /* An invalid configured selector leaves the scroll area unresolved. */ }
            const selector = captures.length ? selectedContainer : scroller && (container || selectorFor(scroller));
            if (!scroller?.clientHeight || !selector || (captures.length && scroller !== selectedScroller)) {
              status.textContent = labels.container;
              return;
            }
            if ((captures.length || keep.checked) && lastScrolled?.isConnected && lastScrolled !== scroller) {
              status.textContent = labels.sameContainer;
              return;
            }
            selectedScroller = scroller;
            selectedContainer = selector;
            const offset = Math.max(0, Math.round(scroller.scrollTop));
            captures.push(offset + 'px' + (seconds.value ? ' @ ' + seconds.valueAsNumber : ''));
            seconds.value = '';
            break;
          }
          case 'undo': captures.pop(); break;
          case 'finish':
            if (appendError()) break;
            close({ captures, container: selectedContainer, keep: keep.checked });
            return;
          case 'cancel': close({ captures: [] }); return;
        }
        update();
      }, options);
    });
  }
}
