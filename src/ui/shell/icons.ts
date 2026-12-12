// Hand-pixelled HUD art on a 16 × 16 grid. Palette layers keep the silhouettes legible
// on dark and selected buttons, independent of the host OS and its emoji font.
type Layer = [color: string, d: string];
const gold = '#ffca64', ivory = '#fff1bc', red = '#ef7851', mint = '#87dbac', sky = '#70d7f4';
const ink = '#1d3442', mist = '#d0e1de', teal = '#377f8d', leaf = '#4eae71', clay = '#bc6945';
const ART = {
  menu: [['currentColor','M2 3h12v2H2zM2 7h12v2H2zM2 11h12v2H2z']],
  pause: [['currentColor','M3 2h4v12H3zM9 2h4v12H9z']],
  play: [['currentColor','M4 2h2v1h2v1h2v2h2v1h2v2h-2v1h-2v2H8v1H6v1H4z']],
  down: [['currentColor','M3 5h2v2h2v2h2V7h2V5h2v3h-2v2H9v2H7v-2H5V8H3z']],
  plus: [['currentColor','M7 2h2v5h5v2H9v5H7V9H2V7h5z']],
  minus: [['currentColor','M2 7h12v2H2z']],
  close: [['currentColor','M2 2h2v2h2v2h4V4h2V2h2v3h-2v2h-2v2h2v2h2v3h-2v-2h-2v-2H6v2H4v2H2v-3h2V9h2V7H4V5H2z']],
  search: [[sky,'M4 1h6v1h2v2h1v6h-2v2H4v-1H2V9H1V4h1V2h2z'],[teal,'M4 3h6v1h1v5h-1v1H4V9H3V4h1z'],[ivory,'M4 4h3v1H5v2H4z'],[gold,'M10 10h2v1h1v1h1v1h1v2h-2v-1h-1v-1h-1v-1h-1z']],
  inspect: [[clay,'M6 1h2v1h1v3h2v1h2v1h1v6h-2v2H6v-2H4v-2H2V8h2v1h1V2h1z'],[ivory,'M6 1h2v7h1V5h1v3h1V6h1v3h1v3h-2v1H6v-2H5v-1H4V9H2V7h2v1h1v1h1z'],[gold,'M6 13h6v2H6z']],
  terrain: [[clay,'M1 10h14v3h-2v1H3v-1H1z'],[leaf,'M1 9h14v2H1z'],['#8496a2','M1 9h1V7h2V5h1V3h1V1h2v2h1v2h1v2h1V5h1V4h1v2h1v2h1v2H1z'],[mist,'M2 9V7h2V5h1V3h1V2h1v4H6v1H5v2z'],['#ffffff','M5 4h1V1h2v2h1v2H7V4H6v1H5zM11 6V4h2v2z'],['#a2d664','M1 10h6v1H1z']],
  nature: [[clay,'M7 9h3v6H7z'],['#267059','M7 1h2v2h1v2h2v2h-1v1h2v2h1v2H2v-2h1V8h2V7H4V5h2V3h1z'],[leaf,'M7 1h2v2h1v2h1v1H9v1h2v2H8v1h2v1H3v-1h1V8h2V7H5V5h1V3h1z'],['#c7e781','M7 1h2v2H8v1H6V3h1zM5 5h3v1H5zM4 8h3v1H4z'],[gold,'M7 12h1v3H7z']],
  life: [['#437ea1','M8 14V9h1V8h5v1h1v5z'],[sky,'M10 9h4v2h-4z'],[clay,'M9 3h5v4H9z'],[gold,'M10 3h4v3h-1v1h-3z'],['#447d84','M1 14V9h1V8h6v1h1v5z'],[mint,'M1 12V9h2V8h4v1h1v3z'],[clay,'M2 3h1V2h4v1h1v4H2z'],[ivory,'M3 4h4v3H3z'],[ink,'M4 5h1v1H4zM6 5h1v1H6z']],
  bless: [[sky,'M7 1h2v3h1v2h2v1h3v2h-3v1h-2v2H9v3H7v-3H6v-2H4V9H1V7h3V6h2V4h1z'],['#ffffff','M7 5h2v2h2v2H9v2H7V9H5V7h2z'],[gold,'M2 1h1v1h1v1H3v1H2V3H1V2h1zM13 11h1v1h1v1h-1v1h-1v-1h-1v-1h1z']],
  wrath: [[red,'M8 1h6v2h-1v1h-1v2h2v2h-2v2h-2v2H8v2H6v1H4v-2h1v-2h1V9H2V7h1V5h2V3h2V1z'],[gold,'M8 1h5v1h-1v1h-1v1h-1v2H8v1h5v1h-2v2H9v2H7v1H6v-2h1V8H3V7h1V5h2V3h2z'],[ivory,'M8 1h3v1H9v2H8v1H6V4h1V3h1z']],
  fate: [['#916bb6','M7 1h2v1h2v2h2v3h1v5H2V7h1V4h2V2h2z'],['#c599ec','M6 2h4v1h2v5h-2v2H5V9H4V5h1V3h1z'],['#fff3ff','M7 3h2v1H7v1H6v2H5V4h2zM10 6h1v1h1v1h-1v1h-1V8H9V7h1z'],[clay,'M3 12h10v3H3z'],[gold,'M3 12h10v1H3zM7 13h2v2H7z']],
  crown: [[clay,'M1 4h2v2h2v1h1V5h1V2h2v3h1v2h1V6h2V4h2v4h-1v3h-1v3H3v-3H2V8H1z'],[gold,'M1 3h2v2h2v1h1V4h1V2h2v2h1v2h1V5h2V3h2v3h-1v3h-1v2H3V9H2V6H1zM3 12h10v1H3z'],[ivory,'M7 2h1v2H7zM1 3h2v1H1zM13 3h2v1h-2z'],[red,'M7 7h2v2H7z']],
  house: [['#d08e59','M2 7h12v7H2z'],[ivory,'M3 8h8v6H3z'],[red,'M1 7h2V5h2V3h2V1h2v2h2v2h2v2h2v2h-3V8H4v1H1z'],[gold,'M2 7h1V5h2V3h2V2h2v2H6v2H4v2H2z'],[ink,'M5 10h2v4H5zM8 10h2v2H8zM12 10h1v2h-1z']],
  war: [[red,'M2 2h12v7h-1v2h-2v2H9v1H7v-1H5v-2H3V9H2z'],[clay,'M8 3h5v6h-1v1h-2v2H8z'],[gold,'M2 2h12v2H2zM7 5h2v4H7zM7 10h2v1H7z']],
  book: [[clay,'M1 3h14v11H9v1H7v-1H1z'],[gold,'M1 2h5v1h4V2h5v10h-5v1H6v-1H1z'],[ivory,'M2 2h4v1h1v8H2zM9 3h1V2h4v9H9z'],[clay,'M3 5h3v1H3zM3 7h3v1H3zM10 5h3v1h-3zM10 7h3v1h-3z'],[red,'M11 2h2v4h-1V5h-1z']],
  map: [[teal,'M1 3h4V2h2v1h4V2h4v11h-4v1H9v-1H5v1H1z'],[mint,'M2 4h3V3h2v8H5v1H2zM10 4h2V3h2v8h-2v1h-2z'],[sky,'M6 3h2v1h2v9H8v-1H6z'],[gold,'M2 5h2V4h2v2H5v2H2zM10 7h3V6h1v4h-2v1h-2z']],
  layers: [[teal,'M1 9h14v2h-2v1h-2v1H9v1H7v-1H5v-1H3v-1H1z'],[mint,'M1 7h14v1h-2v1h-2v1H9v1H7v-1H5V9H3V8H1z'],[ivory,'M7 1h2v1h2v1h2v1h2v1h-2v1h-2v1H9v1H7V7H5V6H3V5H1V4h2V3h2V2h2z']],
  scroll: [[clay,'M3 1h11v5h-2v7h-1v2H2v-1H1v-4h2z'],[ivory,'M4 2h8v1h-1v9H4z'],[gold,'M2 11h7v2h1v1H3v-1H2zM12 2h2v3h-2z'],[clay,'M5 4h5v1H5zM5 6h5v1H5zM5 8h3v1H5z']],
  dice: [[clay,'M3 2h10v1h2v10h-2v2H3v-2H1V3h2z'],[ivory,'M3 1h9v1h2v9h-2v2H3v-2H1V3h2z'],[ink,'M3 3h2v2H3zM10 3h2v2h-2zM3 9h2v2H3zM10 9h2v2h-2zM6 6h3v2H6z']],
  compass: [[mist,'M7 1h2v2h1v3h1v3h1v3h1v3h-2v-1H9v-1H7v1H5v1H3v-3h1V9h1V6h1V3h1z'],[red,'M7 1h2v2h1v3h1v3H5V6h1V3h1z'],[ivory,'M7 2h1v6H6V6h1z']],
  rotate: [[mist,'M5 1h6v1h2v2h1v2h1v5H9V9h2V8h2V6h-1V5h-1V4H9V3H6v1H4v2H2V4h1V2h2zM1 7h2v3h1v1h1v1h2v1h4v-1h2v2h-2v1H5v-1H3v-2H2v-2H1z']],
  target: [[ivory,'M7 1h2v4H7zM7 11h2v4H7zM1 7h4v2H1zM11 7h4v2h-4zM4 3h3v1H4v3H3V4h1zM9 3h3v1h1v3h-1V4H9zM3 9h1v3h3v1H4v-1H3zM12 9h1v3h-1v1H9v-1h3z'],[gold,'M6 6h4v4H6z']],
  spring: [[leaf,'M7 6h2v8H7zM1 5h5v1h1v4H3V9H2V8H1zM9 4h2V3h4v3h-1v2h-2v1H9z'],[mint,'M1 5h5v1h1v2H5V7H3V6H1zM10 4h1V3h4v1h-2v1h-2v1H9V5h1z'],[clay,'M4 13h7v1H4z']],
  summer: [[gold,'M5 4h6v1h1v6h-1v1H5v-1H4V5h1zM7 1h2v2H7zM7 13h2v2H7zM1 7h2v2H1zM13 7h2v2h-2zM2 2h2v2H2zM12 2h2v2h-2zM2 12h2v2H2zM12 12h2v2h-2z'],[ivory,'M6 5h4v1H7v2H5V6h1z']],
  autumn: [[red,'M3 2h9v2h1v5h-1v2h-2v1H5V9H3z'],[gold,'M2 1h4v1h3v1h2v1h2v2H9V5H7v1H4v2H3V5H2z'],[clay,'M11 4h2v2h-2v2H9v2H7v2H5v2H3v-2h2v-2h2V8h2V6h2z']],
  winter: [[sky,'M7 1h2v14H7zM1 7h14v2H1zM3 3h2v2H3zM11 3h2v2h-2zM3 11h2v2H3zM11 11h2v2h-2z'],[mist,'M5 5h6v6H5z']],
} satisfies Record<string, Layer[]>;

export type IconName = keyof typeof ART;

export function icon(name: IconName, size = 20): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(ns, 'svg');
  el.setAttribute('viewBox', '0 0 16 16');
  el.setAttribute('width', String(size));
  el.setAttribute('height', String(size));
  el.setAttribute('class', 'ws-glyph');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('shape-rendering', 'crispEdges');
  for (const [color, d] of ART[name]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('fill', color);
    path.setAttribute('d', d);
    el.appendChild(path);
  }
  return el;
}
