const paths = {
  import: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  export: 'M12 15V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20',
  plus: 'M5 12h14M12 5v14',
  up: 'M6 11l6-6 6 6m-6-6v14',
  down: 'M6 13l6 6 6-6m-6 6V5',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  link: 'M10 14l4-4m-6 1-2 2a4 4 0 0 0 6 6l3-3m1-3 2-2a4 4 0 0 0-6-6L9 8',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM9 12l2 2 4-5',
  repeat: 'm15 3 4 4-4 4M4 12V9a2 2 0 0 1 2-2h13M9 21l-4-4 4-4m11-1v3a2 2 0 0 1-2 2H5',
  fullscreen: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  pick: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5m8-6v6m-3-3h6',
  power: 'M12 2v10M6.5 5.5a9 9 0 1 0 11 0',
  save: 'M4 3h12l5 5v13H3V3zM8 3v6h7V3M8 21v-7h8v7',
  play: 'M6 4v16l14-8z',
  pause: 'M6 5h3v14H6zM15 5h3v14h-3z',
  previous: 'M5 5v14M19 5 9 12l10 7z',
  next: 'M19 5v14M5 5l10 7-10 7z',
  window: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  stop: 'M5 5h14v14H5z',
  keys: 'M2 5h20v14H2zM6 9h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M6 12h.2m3.8 0h.2m3.8 0h.2m3.8 0h.2M8 15h8',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', paths[name]);
  if (['play', 'pause', 'stop'].includes(name)) path.setAttribute('fill', 'currentColor');
  svg.append(path);
  return svg;
}
