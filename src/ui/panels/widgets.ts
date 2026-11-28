// Reusable DOM building blocks for the panels.

import type { EntityRef, Id, Modifier } from '../../core/types';
import { h } from '../dom';
import { Env, clamp, fmtSpan, pct, safe } from './core';
import { link, pixelImg, portraitSrc } from './links';
import type { Character } from '../../core/types';

export type Node_ = Node | string | null | undefined | false;

/** Section with a heading; the builder is guarded so one broken section never blanks the panel. */
type Part = Node | null | undefined | false;
export function sec(title: string | null, build: () => Part | Part[], cls = ''): HTMLElement | null {
  let content: Node[] = [];
  try {
    const r = build();
    if (r === null || r === undefined || r === false) return null;
    content = (Array.isArray(r) ? r : [r]).filter((x): x is Node => !!x);
  } catch (err) {
    content = [h('div', { class: 'wp-error', text: `Section failed: ${(err as Error)?.message ?? err}` })];
  }
  return h('section', { class: `wp-sec ${cls}`.trim() }, title ? h('div', { class: 'ws-label wp-sec-title', text: title }) : null, ...content);
}

export function kv(label: string, value: Node_ | Node_[], tip?: { env: Env; text: string }): HTMLElement {
  const v = h('span', { class: 'wp-v' }, ...(Array.isArray(value) ? value : [value]));
  const l = h('span', { class: 'wp-k', text: label });
  const row = h('div', { class: 'ws-row wp-kv' }, l, v);
  if (tip) tip.env.shell.tooltip(row, tip.text);
  return row;
}

/** Label above, value block below (for link lists). */
export function kvBlock(label: string, value: Node_ | Node_[]): HTMLElement {
  return h('div', { class: 'wp-kvb' }, h('div', { class: 'wp-k', text: label }), h('div', { class: 'wp-kvb-v' }, ...(Array.isArray(value) ? value : [value])));
}

export function bar(frac: number, color?: string, text?: string, cls = ''): HTMLElement {
  const f = clamp(Number.isFinite(frac) ? frac : 0, 0, 1);
  const el = h('div', { class: `ws-bar wp-bar ${cls}`.trim() }, h('i', { style: `width:${(f * 100).toFixed(1)}%;${color ? `background:${color}` : ''}` }));
  if (text) el.appendChild(h('span', { class: 'wp-bar-txt', text }));
  return el;
}

/** Labelled bar row: label | bar | value. */
export function meter(label: string, value: number, max: number, color: string, text?: string, tip?: { env: Env; text: string }): HTMLElement {
  const row = h('div', { class: 'wp-meter' }, h('span', { class: 'wp-k', text: label }), bar(max > 0 ? value / max : 0, color), h('span', { class: 'wp-mv', text: text ?? String(Math.round(value)) }));
  if (tip) tip.env.shell.tooltip(row, tip.text);
  return row;
}

/** Bar centred on zero (-1..1) with pole labels. */
export function polar(value: number, left: string, right: string, colorPos = '#e8c170', colorNeg = '#8fd3ff'): HTMLElement {
  const v = clamp(Number.isFinite(value) ? value : 0, -1, 1);
  const fill = h('i', {
    style: v >= 0 ? `left:50%;width:${(v * 50).toFixed(1)}%;background:${colorPos}` : `left:${(50 + v * 50).toFixed(1)}%;width:${(-v * 50).toFixed(1)}%;background:${colorNeg}`,
  });
  return h(
    'div',
    { class: 'wp-polar' },
    h('span', { class: `wp-pl${v < -0.25 ? ' is-on' : ''}`, text: left }),
    h('div', { class: 'ws-bar wp-pbar' }, fill, h('b', { class: 'wp-mid' })),
    h('span', { class: `wp-pr${v > 0.25 ? ' is-on' : ''}`, text: right }),
  );
}

export function chip(text: string, tone?: 'good' | 'bad' | 'neutral' | 'gold', env?: Env, tip?: string, icon?: string): HTMLElement {
  const el = h('span', { class: `ws-chip${tone === 'good' ? ' is-good' : tone === 'bad' ? ' is-bad' : tone === 'gold' ? ' is-gold' : ''}` }, icon ? h('span', { class: 'wp-chip-ico', text: icon }) : null, text);
  if (env && tip) env.shell.tooltip(el, tip);
  return el;
}

export function tabs(names: { id: string; label: string }[], active: string, onPick: (id: string) => void): HTMLElement {
  const el = h('div', { class: 'ws-tabs wp-tabs' });
  for (const t of names) {
    const b = h('button', { class: `ws-tab${t.id === active ? ' is-active' : ''}`, text: t.label, on: { click: () => onPick(t.id) } });
    el.appendChild(b);
  }
  return el;
}

export function empty(text: string): HTMLElement {
  return h('div', { class: 'ws-dim wp-empty', text });
}

export function mods(env: Env, list: Modifier[]): HTMLElement | null {
  const live = list.filter((m) => m.untilTick > env.tick);
  if (!live.length) return null;
  const wrap = h('div', { class: 'wp-mods' });
  for (const m of live) {
    const eff = Object.entries(m.effects)
      .map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${Math.round(v * 100) / 100}`)
      .join(', ');
    const good = Object.entries(m.effects).reduce((a, [k, v]) => a + (k === 'unrest' || k === 'warDesire' ? -v : v), 0) >= 0;
    const left = m.untilTick === Infinity ? 'permanent' : fmtSpan(m.untilTick - env.tick);
    wrap.appendChild(chip(`${m.label} · ${left}`, good ? 'good' : 'bad', env, eff || m.label));
  }
  return wrap;
}

/** Stacked share bar + legend (culture/religion composition). */
export function shares(
  env: Env,
  data: Record<Id, number>,
  type: 'culture' | 'religion',
  colorOf: (id: Id) => number | undefined,
  max = 5,
): HTMLElement {
  const entries = Object.entries(data)
    .map(([k, v]) => [+k, v] as const)
    .filter(([, v]) => v > 0.004)
    .sort((a, b) => b[1] - a[1]);
  const wrap = h('div', { class: 'wp-shares' });
  const stack = h('div', { class: 'wp-stack ws-inset' });
  for (const [id, v] of entries) {
    const col = colorOf(id);
    const seg = h('i', { style: `width:${(v * 100).toFixed(2)}%;background:${col === undefined ? '#666' : '#' + col.toString(16).padStart(6, '0')}` });
    stack.appendChild(seg);
  }
  wrap.appendChild(stack);
  const legend = h('div', { class: 'wp-legend' });
  for (const [id, v] of entries.slice(0, max)) {
    const col = colorOf(id);
    legend.appendChild(
      h('div', { class: 'wp-legend-row' }, h('span', { class: 'ws-swatch', style: `background:${col === undefined ? '#666' : '#' + col.toString(16).padStart(6, '0')}` }), link(env, { type, id }, { noIcon: true }), h('span', { class: 'ws-dim wp-pctv', text: pct(v) })),
    );
  }
  if (entries.length > max) legend.appendChild(h('div', { class: 'ws-dim', text: `+${entries.length - max} more` }));
  wrap.appendChild(legend);
  return wrap;
}

export interface PowerAct {
  id: string;
  ref: EntityRef;
  ref2?: EntityRef;
  label?: string;
  /** Overrides the click (used by two-step powers). */
  onClick?: () => void;
}

/** "Divine acts" strip. Only powers that exist are offered. */
export function acts(env: Env, list: PowerAct[], title = 'Divine acts'): HTMLElement | null {
  const wrap = h('div', { class: 'wp-acts' });
  let n = 0;
  for (const a of list) {
    const def = safe(() => env.api.powers.get(a.id), undefined);
    if (!def) continue;
    const afford = safe(() => env.api.powers.canAfford(a.id), false);
    const b = h(
      'button',
      { class: `ws-btn wp-act${afford ? '' : ' is-disabled'}`, on: { click: () => (a.onClick ? a.onClick() : afford && env.shell.usePower(a.id, a.ref, a.ref2)) } },
      h('span', { class: 'wp-act-ico', text: def.icon }),
      h('span', { text: a.label ?? def.name }),
      h('span', { class: 'wp-act-cost', text: String(def.cost) }),
    );
    env.shell.tooltip(b, () => `${def.name} - cost ${def.cost}${afford ? '' : ' (not enough divine power)'}\n${def.desc}`);
    wrap.appendChild(b);
    n++;
  }
  if (!n) return null;
  return h('section', { class: 'wp-sec wp-actsec' }, h('div', { class: 'ws-label wp-sec-title', text: title }), wrap);
}

export function portraitEl(env: Env, c: Character, px = 64, cls = ''): HTMLElement {
  const wrap = h('span', { class: `wp-portrait ${cls}`.trim(), style: `width:${px}px;height:${px}px` });
  wrap.appendChild(pixelImg(portraitSrc(env, c), px, px));
  return wrap;
}

/** Mini portrait + name link, vertical or inline. */
export function personLink(env: Env, id: Id | null | undefined, opts: { size?: number; sub?: string } = {}): HTMLElement {
  if (id === null || id === undefined || !env.world.characters.has(id)) return h('span', { class: 'ws-dim', text: 'none' });
  const c = env.world.characters.get(id)!;
  const size = opts.size ?? 32;
  const el = h('div', { class: 'wp-person' }, portraitEl(env, c, size), h('div', { class: 'wp-person-t' }, link(env, { type: 'character', id }, { noIcon: true }), opts.sub ? h('div', { class: 'ws-dim wp-sub', text: opts.sub }) : null));
  return el;
}

export function grid2(...kids: Node_[]): HTMLElement {
  return h('div', { class: 'wp-grid2' }, ...kids);
}
