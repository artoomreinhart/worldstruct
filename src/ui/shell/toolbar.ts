// God-power toolbar (bottom centre): inspect mode, category tabs, power grid, brush size, armed banner.

import type { PowerCategory, PowerDef } from '../../core/api';
import { h } from '../dom';
import { icon } from './icons';
import { CATEGORY_META, CATEGORY_ORDER, type Hud } from './env';

export interface Toolbar {
  refresh(): void;
  el: HTMLElement;
  collapse(): boolean;
}

const TARGET_HINT: Record<PowerDef['target'], string> = {
  brush: 'Hold and drag to paint',
  point: 'Click a spot on the map',
  entity: 'Click a settlement, realm or ruler',
};
const ARMED_HINT: Record<PowerDef['target'], string> = {
  brush: 'drag to paint',
  point: 'click to cast',
  entity: 'click a target',
};

export function createToolbar(hud: Hud): Toolbar {
  const { ctx, tools, shell } = hud;
  const powers = ctx.api.powers;
  const all = powers.list();
  const present = new Set(all.map((p) => p.category));
  const cats: PowerCategory[] = [
    ...CATEGORY_ORDER.filter((c) => present.has(c)),
    ...[...present].filter((c) => !CATEGORY_ORDER.includes(c)),
  ];
  let tab: PowerCategory = cats[0] ?? 'terrain';
  const buttons = new Map<string, HTMLButtonElement>();
  let lastArmed: string | null = null;
  let expanded = false;

  const inspectBtn = h('button', { class: 'ws-btn ws-tool-inspect', on: { click: () => {
    expanded = false;
    tools.arm(null);
    refresh();
  } } }, icon('inspect', 28), h('span', { text: 'Inspect' }));
  shell.tooltip(inspectBtn, 'Inspect mode\nClick settlements, armies and tiles to select them.\nEsc also returns here.');

  const tabsEl = h('div', { class: 'ws-tool-tabs' });
  const tabBtns = new Map<string, HTMLButtonElement>();
  for (const c of cats) {
    const meta = CATEGORY_META[c] ?? { icon: '•', label: c, color: 0xffffff };
    const b = h(
      'button',
      { class: 'ws-btn ws-tool-tab', style: `--tab-color:#${meta.color.toString(16).padStart(6, '0')}`, on: { click: () => setTab(c) } },
      icon(c, 28),
      h('span', { class: 'ws-tab-label', text: meta.label }),
    );
    shell.tooltip(b, `${meta.label} powers`);
    tabBtns.set(c, b);
    tabsEl.appendChild(b);
  }

  // brush size
  const slider = h('input', { class: 'ws-range', attrs: { 'aria-label': 'Brush radius', type: 'range', min: '1', max: '10', step: '1', value: '3' } });
  const sizeVal = h('span', { class: 'ws-size-val', text: '3' });
  const sizeBox = h(
    'div',
    { class: 'ws-tool-size' },
    h('span', { class: 'ws-label', text: 'Size' }),
    slider,
    sizeVal,
  );
  slider.addEventListener('input', () => tools.setRadius(Number(slider.value)));
  const unfocus = (): void => slider.blur();
  slider.addEventListener('pointerup', unfocus);
  slider.addEventListener('change', unfocus);
  shell.tooltip(sizeBox, 'Brush size  ( [ and ] )');

  const head = h('div', { class: 'ws-tool-head' }, inspectBtn, h('span', { class: 'ws-tool-sep' }), tabsEl);
  const grid = h('div', { class: 'ws-tool-grid' });

  const bannerName = h('b', { class: 'ws-gold' });
  const bannerHint = h('span', { class: 'ws-dim' });
  const banner = h(
    'div',
    { class: 'ws-banner ws-panel', style: 'display:none' },
    bannerName,
    bannerHint,
    sizeBox,
    h('button', { class: 'ws-btn ws-btn-icon ws-banner-x', attrs: { 'aria-label': 'Put away power' }, on: { click: () => tools.arm(null) } }, icon('close', 14)),
  );

  const panel = h('div', { class: 'ws-tool-panel ws-panel' }, banner, grid, head);
  const el = h('div', { class: 'ws-toolbar' }, panel);
  hud.root.appendChild(el);
  hud.onDispose(() => el.remove());

  function powerTip(def: PowerDef): HTMLElement {
    const poor = !powers.canAfford(def.id);
    const sandbox = hud.world.divine.sandbox;
    const range = def.maxRadius > def.minRadius ? `Radius ${def.minRadius}-${def.maxRadius} (default ${def.radius})` : def.target === 'entity' ? '' : `Radius ${def.radius}`;
    return h(
      'div',
      null,
      h('div', { class: 'ws-gold', text: `${def.icon} ${def.name}` }),
      h('div', { text: def.desc, style: 'margin:3px 0' }),
      h('div', { class: poor ? 'ws-bad' : 'ws-good', text: sandbox ? 'Cost: free (sandbox)' : `Cost: ${def.cost} divine power${def.target === 'brush' ? ' per stroke' : ''}${poor ? ' (not enough)' : ''}` }),
      h('div', { class: 'ws-dim', text: TARGET_HINT[def.target] + (range ? ' · ' + range : '') }),
    );
  }

  function buildGrid(): void {
    grid.replaceChildren();
    buttons.clear();
    for (const def of all.filter((p) => p.category === tab)) {
      const b = h(
        'button',
        { class: 'ws-btn ws-power', dataset: { id: def.id }, attrs: { 'aria-label': def.name } },
        h('span', { class: 'ws-power-ico', text: def.icon }),
        h('span', { class: 'ws-power-name', text: def.name }),
        h('span', { class: 'ws-power-cost', text: hud.world.divine.sandbox ? '' : String(def.cost) }),
      );
      b.addEventListener('click', () => tools.arm(tools.armed() === def.id ? null : def.id));
      b.addEventListener('pointerup', () => b.blur());
      shell.tooltip(b, () => powerTip(def));
      buttons.set(def.id, b);
      grid.appendChild(b);
    }
  }

  function setTab(c: PowerCategory): void {
    expanded = tab !== c || !expanded;
    if (c !== tab) {
      tab = c;
      tools.arm(null);
      expanded = true;
      buildGrid();
    }
    refresh();
  }

  function refresh(): void {
    const armed = tools.armed();
    if (armed && lastArmed !== armed) expanded = true;
    if (!armed && lastArmed) expanded = false;
    grid.hidden = !expanded;
    el.classList.toggle('is-open', expanded);
    inspectBtn.classList.toggle('is-active', !armed && !expanded);
    inspectBtn.setAttribute('aria-pressed', String(!armed));
    for (const [c, b] of tabBtns) {
      b.classList.toggle('is-current', c === tab && (expanded || !!armed));
      b.setAttribute('aria-expanded', String(c === tab && expanded));
    }
    for (const [id, b] of buttons) {
      b.classList.toggle('is-armed', id === armed);
      b.setAttribute('aria-pressed', String(id === armed));
      b.classList.toggle('is-poor', !powers.canAfford(id));
    }
    const def = armed ? powers.get(armed) : undefined;
    banner.style.display = def ? '' : 'none';
    if (def) {
      bannerName.textContent = `${def.icon} ${def.name}`;
      bannerHint.textContent = ARMED_HINT[def.target];
      if (armed !== lastArmed && def.category !== tab && tabBtns.has(def.category)) {
        tab = def.category;
        buildGrid();
        for (const [id, b] of buttons) {
          b.classList.toggle('is-armed', id === armed);
          b.classList.toggle('is-poor', !powers.canAfford(id));
        }
        for (const [c, b] of tabBtns) b.classList.toggle('is-current', c === tab);
      }
    }
    lastArmed = armed;
    const sizeable = !!def && def.maxRadius > def.minRadius;
    sizeBox.style.display = sizeable ? '' : 'none';
    if (sizeable && def) {
      slider.min = String(def.minRadius);
      slider.max = String(def.maxRadius);
      slider.value = String(tools.radius());
      sizeVal.textContent = String(tools.radius());
    }
  }

  tools.onChange(refresh);
  buildGrid();
  refresh();
  return { refresh, el, collapse() {
    if (!expanded) return false;
    expanded = false;
    refresh();
    return true;
  } };
}
