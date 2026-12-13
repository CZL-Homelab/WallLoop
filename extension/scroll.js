// Runs in the isolated world of the main frame. Keep this function self-contained.
export function positionScreen({ origin, container, mode, overlap, count, positions, screen }) {
  if (location.origin !== origin) return { error: 'redirect' };
  const root = document.scrollingElement || document.documentElement;
  let scroller = root;
  try {
    if (container) {
      scroller = document.querySelector(container);
      if (!scroller) return { error: 'noContainer' };
    } else {
      // Dashboards often lock the document and scroll a nested viewport.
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
    }
    const height = scroller.clientHeight;
    if (!height) return { error: 'noContainer' };
    const max = Math.max(0, scroller.scrollHeight - height);
    const stride = Math.max(1, height - overlap);
    if (mode === 'auto') {
      if (overlap >= height) return { error: 'badOverlap' };
      count = Math.ceil(max / stride) + 1;
    }
    screen = Math.max(0, Math.min(screen, count - 1));
    let top = max * screen / Math.max(1, count - 1);
    if (mode === 'auto') top = stride * screen;
    if (mode === 'manual') {
      const { type, value } = positions[screen];
      if (type === '%') top = max * value / 100;
      if (type === 'px') top = value;
      if (type === 'selector') {
        const el = scroller.querySelector(value);
        if (!el) return { error: 'noTarget' };
        const offset = scroller === root ? 0 : scroller.getBoundingClientRect().top + scroller.clientTop;
        top = el.getBoundingClientRect().top - offset + scroller.scrollTop;
      }
    }
    scroller.scrollTo({ top: Math.min(max, Math.max(0, top)), behavior: 'instant' });
    return { count, screen, flat: !max && count > 1 };
  } catch {
    return { error: 'badSelector' };
  }
}
