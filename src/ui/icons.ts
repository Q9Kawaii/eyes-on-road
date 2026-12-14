const NS = 'http://www.w3.org/2000/svg';

/** Path data for a circle, so every icon is a list of paths. */
function circle(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
}

/** Line icons on a 24 px grid, drawn with a 1.75 px stroke by the .icon class. */
const ICONS = {
  eye: [`M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z`, circle(12, 12, 3)],
  overview: ['M3 3h7v9H3z', 'M14 3h7v5h-7z', 'M14 12h7v9h-7z', 'M3 16h7v5H3z'],
  drivers: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', circle(9, 7, 4), 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  accounts: ['M3 5h18v14H3z', circle(8, 10, 2), 'M5 17c.5-2 2-3 3-3s2.5 1 3 3', 'M14 9h4', 'M14 13h4'],
  team: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M9 12l2 2 4-4'],
  companies: ['M4 21V4h10v17', 'M14 9h6v12', 'M8 8h2', 'M8 12h2', 'M8 16h2', 'M3 21h18'],
  play: ['M7 4l13 8-13 8z'],
  history: ['M3 12a9 9 0 1 0 3-6.7', 'M3 4v5h5', 'M12 7v5l3 2'],
  settings: ['M4 6h9', 'M17 6h3', circle(15, 6, 2), 'M4 12h3', 'M11 12h9', circle(9, 12, 2), 'M4 18h11', 'M19 18h1', circle(17, 18, 2)],
  monitor: ['M3 12h4l3-8 4 16 3-8h4'],
  live: ['M4.9 19.1a10 10 0 0 1 0-14.2', 'M7.8 16.2a6 6 0 0 1 0-8.4', circle(12, 12, 2), 'M16.2 7.8a6 6 0 0 1 0 8.4', 'M19.1 4.9a10 10 0 0 1 0 14.2'],
  user: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', circle(12, 7, 4)],
  chevronDown: ['M6 9l6 6 6-6'],
  chevronRight: ['M9 6l6 6-6 6'],
  check: ['M5 12l5 5 9-10'],
  alert: ['M12 3l10 18H2z', 'M12 10v4', 'M12 17.5h.01'],
  camera: ['M4 7h3l2-3h6l2 3h3v12H4z', circle(12, 13, 3.5)],
  logout: ['M9 4H4v16h5', 'M16 8l4 4-4 4', 'M20 12H9'],
  menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
  inbox: ['M3 13l3-8h12l3 8v6H3z', 'M3 13h5l1 3h6l1-3h5'],
  clock: [circle(12, 12, 9), 'M12 7v5l3 2'],
  download: ['M12 4v11', 'M7 11l5 5 5-5', 'M4 20h16'],
  search: [circle(11, 11, 7), 'M21 21l-5-5'],
} as const;

export type IconName = keyof typeof ICONS;

/** Inline SVG icon. It is decorative, so it is hidden from assistive technology. */
export function icon(name: IconName, className = ''): SVGSVGElement {
  const node = document.createElementNS(NS, 'svg');
  node.setAttribute('viewBox', '0 0 24 24');
  node.setAttribute('class', className ? `icon ${className}` : 'icon');
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('focusable', 'false');
  for (const d of ICONS[name]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    node.append(path);
  }
  return node;
}

/** The product mark: an eye above a road, in the accent blue. */
export function brandMark(className = ''): SVGSVGElement {
  const node = document.createElementNS(NS, 'svg');
  node.setAttribute('viewBox', '0 0 32 32');
  node.setAttribute('class', className ? `brand-mark ${className}` : 'brand-mark');
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('focusable', 'false');
  const shapes: [string, Record<string, string>][] = [
    ['rect', { width: '32', height: '32', rx: '8', class: 'brand-mark-bg' }],
    ['path', { d: 'M6 13.5Q16 3.5 26 13.5Q16 23.5 6 13.5Z', class: 'brand-mark-eye' }],
    ['circle', { cx: '16', cy: '13.5', r: '3.2', class: 'brand-mark-pupil' }],
    ['path', { d: 'M14.5 21h3l5 7h-13z', class: 'brand-mark-road' }],
  ];
  for (const [tag, attrs] of shapes) {
    const shape = document.createElementNS(NS, tag);
    for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
    node.append(shape);
  }
  return node;
}

/** The multicolour Google "G", unchanged from Google's sign-in branding guidelines. */
export function googleMark(): SVGSVGElement {
  const node = document.createElementNS(NS, 'svg');
  node.setAttribute('viewBox', '0 0 48 48');
  node.setAttribute('class', 'google-mark');
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('focusable', 'false');
  const parts: [string, string][] = [
    ['#EA4335', 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z'],
    ['#4285F4', 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z'],
    ['#FBBC05', 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z'],
    ['#34A853', 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z'],
  ];
  for (const [fill, d] of parts) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('fill', fill);
    path.setAttribute('d', d);
    node.append(path);
  }
  return node;
}
