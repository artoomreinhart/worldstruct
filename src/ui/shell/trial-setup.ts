import { ERA_NAMES } from '../../core/constants';
import { BATTLEFIELDS, BANNERS, TRIAL_LIMITS, type TrialSettings } from '../../core/trial';
import { h } from '../dom';
import { icon } from './icons';

export function trialDefaults(): TrialSettings {
  return { seed: 42, terrain: 'meadow', armies: [{ size: 1200, era: 4 }, { size: 1200, era: 4 }] };
}

type Field = TrialSettings['terrain'];

/** Small hand-pixelled landscape swatches with the same sky, horizon and light. */
function landscape(field: Field): HTMLCanvasElement {
  const canvas = h('canvas', { class: 'ws-pixel', attrs: { 'aria-hidden': 'true', width: '60', height: '32' } });
  const c = canvas.getContext('2d')!;
  function rect(col: string, x: number, y: number, w: number, h: number): void {
    c.fillStyle = col;
    c.fillRect(x, y, w, h);
  }
  function tree(x: number, y: number, s: number): void {
    rect('#457735', x - 1, y, s * 2 + 2, 1);
    rect('#613f2a', x, y - s, 1, s);
    for (let n = 0; n < s * 3; n++) {
      const r = Math.min(s, Math.floor(n * 0.39));
      rect('#1e5649', x - r, y - 3 * s - 1 + n, 2 * r + 1, 1);
      rect(n % 4 === 0 ? '#6da84a' : '#4c8c4c', x - r, y - 3 * s - 1 + n, r + 1, 1);
    }
  }
  rect('#72c1cc', 0, 0, 60, 32);
  rect('#9ed6d9', 0, 7, 60, 10);
  rect('#fff1c0', 45, 4, 5, 7);
  rect('#fff1c0', 44, 5, 7, 5);
  rect('#efefd1', 6, 5, 13, 2);
  rect('#efefd1', 9, 3, 6, 2);
  for (let x = 0; x < 60; x++) {
    const far = Math.round(10 + Math.sin(x * 0.2) * 2 + Math.sin(x * 0.5));
    rect('#518888', x, far, 1, 21);
    const peak = Math.min(Math.abs(x - 18) * 0.7, Math.abs(x - 34) * 0.72 + 3);
    const top = field === 'ridge' ? Math.min(16, 2 + Math.floor(peak)) : Math.round(14 + 2 * Math.sin(x * 0.13));
    const light = x < 18 || (x > 28 && x < 34);
    rect(field === 'ridge' ? (light ? '#979b91' : '#596475') : '#478065', x, top, 1, 30);
    if (field === 'ridge' && peak < 4.5) rect(light ? '#fffae7' : '#c4d7d7', x, top, 1, Math.floor(5 - peak));
    const y = Math.round(18 - Math.sin(x * 0.14) * 1.7);
    rect('#92b84e', x, y, 1, 16);
    rect('#699a42', x, y + 4 + Math.round(Math.cos(x * 0.25)), 1, 14);
    const shore = field === 'coast' ? Math.floor(12 + x * 0.31 + Math.sin(x * 0.23)) : 40;
    if (shore < 32) {
      rect('#e4c77d', x, shore - 2, 1, 5);
      rect('#a1e8d7', x, shore, 1, 12);
      rect('#42b1b8', x, shore + 1, 1, 19);
      rect('#297da6', x, shore + 5, 1, 20);
    }
    if (field === 'lake' && x > 8 && x < 52) {
      const lo = x < 27 ? 20 : 24;
      const span = Math.round(4 - Math.abs(x - (x < 27 ? 17 : 39)) / 4);
      rect('#99e1db', x, lo - span + 1, 1, span * 2 + 1);
      rect('#3b91b4', x, lo - span + 2, 1, span * 2 - 1);
    }
  }
  if (field === 'woods') for (let i = 0; i < 14; i++) tree((i * 17) % 60, 18 + Math.floor(i / 4) * 3, 2 + i % 3);
  if (field !== 'coast') { tree(6, 24, 3); tree(10, 29, 4); }
  if (field === 'meadow') {
    rect('#aec751', 16, 25, 17, 1);
    for (const [x, y] of [[14, 28], [31, 29], [18, 24], [44, 25], [37, 22], [24, 27]]) rect('#f7d356', x, y, 2, 1);
  }
  tree(55, 27, 4);
  tree(50, 23, 2);
  return canvas;
}

export function buildTrialSetup(body: HTMLElement, settings: TrialSettings, play: () => void): void {
  const fields = h('div', { class: 'ws-trial-fields' });
  const buttons: HTMLButtonElement[] = [];
  for (const field of Object.keys(BATTLEFIELDS) as Field[]) {
    const button = h('button', {
      class: 'ws-btn', attrs: { 'aria-pressed': String(field === settings.terrain) },
      on: { click: () => {
        settings.terrain = field;
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
      } },
    }, landscape(field), h('span', { text: BATTLEFIELDS[field] }));
    buttons.push(button);
    fields.append(button);
  }

  const sizes: HTMLInputElement[] = [];
  const sides = settings.armies.map((army, i) => {
    const name = BANNERS[i].name;
    const size = h('input', {
      class: 'ws-input', attrs: { type: 'number', inputmode: 'numeric', min: String(TRIAL_LIMITS.min), max: String(TRIAL_LIMITS.max),
        value: String(army.size), 'aria-label': name + ' troops' },
    });
    sizes.push(size);
    const era = h('select', { class: 'ws-input', attrs: { 'aria-label': name + ' era' } },
      ERA_NAMES.map((label, v) => h('option', { text: label, attrs: { value: String(v) } })));
    era.value = String(army.era);
    era.addEventListener('change', () => { army.era = Number(era.value); });
    size.addEventListener('input', () => {
      army.size = Math.max(TRIAL_LIMITS.min, Math.min(TRIAL_LIMITS.max, Math.round(Number(size.value) || 0)));
    });
    size.addEventListener('change', () => { size.value = String(army.size); });
    return h('section', { class: 'ws-trial-force side-' + i },
      h('h3', null, h('i', { class: 'ws-pennant' }), name),
      h('label', null, 'Troops', size),
      h('label', null, 'Era', era),
    );
  });
  const presets = h('div', { class: 'ws-trial-presets' });
  for (const [label, a, b] of [['Skirmish', 120, 90], ['Even', 1200, 1200], ['Outnumbered', 850, 1450], ['Grand battle', 3500, 2800]] as const) {
    presets.append(h('button', { class: 'ws-btn', text: label, on: { click: () => {
      [a, b].forEach((size, side) => {
        settings.armies[side].size = size;
        sizes[side].value = String(size);
      });
    } } }));
  }
  const seed = h('input', { class: 'ws-input', attrs: { type: 'number', min: '0', max: '4294967295', 'aria-label': 'Battle seed', value: String(settings.seed) } });
  seed.addEventListener('input', () => { settings.seed = Math.max(0, Math.min(0xffffffff, Math.floor(Number(seed.value) || 0))); });
  seed.addEventListener('change', () => { seed.value = String(settings.seed); });
  const random = h('button', { class: 'ws-btn ws-btn-icon', attrs: { 'aria-label': 'Random battle seed' }, on: { click: () => {
    settings.seed = Math.floor(Math.random() * 2 ** 31);
    seed.value = String(settings.seed);
  } } }, icon('dice', 20));
  body.append(
    h('p', { class: 'ws-trial-intro', text: 'Your world stays paused. Reuse a seed to compare matchups. Tap a formation or its numbers to follow it.' }),
    fields, h('div', { class: 'ws-trial-forces' }, sides), presets,
    h('div', { class: 'ws-trial-foot' }, h('label', null, 'Seed', seed), random,
      h('button', { class: 'ws-btn is-primary', attrs: { 'aria-label': 'Start battle' }, on: { click: play } }, icon('play', 15), 'Start battle')),
  );
}
