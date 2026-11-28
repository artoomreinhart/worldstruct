// Compact family tree: two generations up, two down, siblings and spouses on the focus row.

import type { Character, Id } from '../../../core/types';
import { isAlive } from '../../../core/util';
import { h } from '../../dom';
import { Env } from '../core';
import { pixelImg, portraitSrc, refSummary } from '../links';

const CELL_W = 46;
const CELL_H = 58;
const PORT = 32;

interface N {
  id: Id;
  x: number;
  level: number;
}
interface Edge {
  parents: Id[];
  kids: Id[];
}

export function familyTree(env: Env, focus: Character): HTMLElement {
  const w = env.world;
  const get = (id: Id | null | undefined): Character | undefined => (id === null || id === undefined ? undefined : w.characters.get(id));
  const nodes = new Map<Id, N>();
  const edges: Edge[] = [];

  // ---- descendants ----
  const kidsOf = (c: Character): Character[] =>
    c.childIds
      .map((i) => get(i))
      .filter((k): k is Character => !!k)
      .slice(0, 7);
  const layoutDesc = (c: Character, level: number, x0: number): number => {
    const kids = level < 2 ? kidsOf(c) : [];
    if (!kids.length) {
      nodes.set(c.id, { id: c.id, x: x0, level });
      return 1;
    }
    let cursor = x0;
    for (const k of kids) cursor += layoutDesc(k, level + 1, cursor);
    const first = nodes.get(kids[0].id)!.x;
    const last = nodes.get(kids[kids.length - 1].id)!.x;
    nodes.set(c.id, { id: c.id, x: (first + last) / 2, level });
    const spouse = c.spouseIds.map((s) => get(s)).find((s) => !!s && level === 0);
    void spouse;
    edges.push({ parents: [c.id], kids: kids.map((k) => k.id) });
    return Math.max(1, cursor - x0);
  };
  layoutDesc(focus, 0, 0);
  const fx = nodes.get(focus.id)!.x;

  // spouses to the right (first two)
  const spouses = focus.spouseIds.map((s) => get(s)).filter((s): s is Character => !!s).slice(0, 2);
  const kids = kidsOf(focus);
  spouses.forEach((s, i) => {
    nodes.set(s.id, { id: s.id, x: fx + 1 + i, level: 0 });
  });
  // re-point child edge to the couple (focus + spouse who shares the kids)
  if (kids.length) {
    const e = edges.find((ed) => ed.parents[0] === focus.id);
    const co = spouses.find((s) => kids.some((k) => k.fatherId === s.id || k.motherId === s.id));
    if (e && co) e.parents = [focus.id, co.id];
  }
  // push descendants clear of the spouse column if they overlap on row 0 (they never share a row; fine)

  // ---- siblings ----
  const sibIds: Id[] = [];
  const father = get(focus.fatherId);
  const mother = get(focus.motherId);
  for (const p of [father, mother]) if (p) for (const k of p.childIds) if (k !== focus.id && !sibIds.includes(k) && get(k)) sibIds.push(k);
  const sibs = sibIds.slice(0, 4);
  sibs.forEach((s, i) => nodes.set(s, { id: s, x: fx - 1 - i, level: 0 }));
  const leftmost = sibs.length ? fx - sibs.length : fx;

  // ---- ancestors ----
  const cp = (leftmost + fx) / 2;
  const parents = [father, mother].filter((p): p is Character => !!p);
  if (parents.length === 2) {
    nodes.set(father!.id, { id: father!.id, x: cp - 1, level: -1 });
    nodes.set(mother!.id, { id: mother!.id, x: cp + 1, level: -1 });
  } else if (parents.length === 1) nodes.set(parents[0].id, { id: parents[0].id, x: cp, level: -1 });
  if (parents.length) edges.push({ parents: parents.map((p) => p.id), kids: [focus.id, ...sibs] });
  for (const p of parents) {
    const px = nodes.get(p.id)!.x;
    const gf = get(p.fatherId);
    const gm = get(p.motherId);
    const gps = [gf, gm].filter((g): g is Character => !!g);
    if (gps.length === 2) {
      nodes.set(gf!.id, { id: gf!.id, x: px - 0.5, level: -2 });
      nodes.set(gm!.id, { id: gm!.id, x: px + 0.5, level: -2 });
    } else if (gps.length === 1) nodes.set(gps[0].id, { id: gps[0].id, x: px, level: -2 });
    if (gps.length) edges.push({ parents: gps.map((g) => g.id), kids: [p.id] });
  }

  // ---- normalise & draw ----
  let minX = Infinity;
  let maxX = -Infinity;
  let minL = 0;
  let maxL = 0;
  for (const n of nodes.values()) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minL = Math.min(minL, n.level);
    maxL = Math.max(maxL, n.level);
  }
  const pxX = (n: N): number => (n.x - minX) * CELL_W + 6;
  const pxY = (n: N): number => (n.level - minL) * CELL_H + 4;
  const widthPx = (maxX - minX) * CELL_W + CELL_W + 12;
  const heightPx = (maxL - minL) * CELL_H + CELL_H + 4;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', String(widthPx));
  svg.setAttribute('height', String(heightPx));
  svg.setAttribute('class', 'wp-tree-svg');
  const line = (x1: number, y1: number, x2: number, y2: number, cls = ''): void => {
    const l = document.createElementNS(svgNS, 'line');
    l.setAttribute('x1', String(x1));
    l.setAttribute('y1', String(y1));
    l.setAttribute('x2', String(x2));
    l.setAttribute('y2', String(y2));
    if (cls) l.setAttribute('class', cls);
    svg.appendChild(l);
  };
  const cxOf = (n: N): number => pxX(n) + CELL_W / 2 - 3;
  const midY = (n: N): number => pxY(n) + PORT / 2;
  for (const e of edges) {
    const ps = e.parents.map((i) => nodes.get(i)).filter((n): n is N => !!n);
    const ks = e.kids.map((i) => nodes.get(i)).filter((n): n is N => !!n);
    if (!ps.length || !ks.length) continue;
    const xs = ps.map(cxOf);
    const pLevel = ps[0].level;
    if (ps.length === 2) line(Math.min(...xs), midY(ps[0]), Math.max(...xs), midY(ps[0]), 'wp-t-couple');
    const bx = ps.length === 2 ? (xs[0] + xs[1]) / 2 : xs[0];
    const busY = pxY(ps[0]) + PORT + (CELL_H - PORT) / 2 + 2 - 6;
    const fromY = ps.length === 2 ? midY(ps[0]) : pxY(ps[0]) + PORT;
    line(bx, fromY, bx, busY);
    const kxs = ks.map(cxOf);
    line(Math.min(bx, ...kxs), busY, Math.max(bx, ...kxs), busY);
    for (const k of ks) line(cxOf(k), busY, cxOf(k), pxY(k));
    void pLevel;
  }
  // spouses of focus connected by a couple line when no children
  for (const s of spouses) {
    const a = nodes.get(focus.id)!;
    const b = nodes.get(s.id)!;
    if (!edges.some((e) => e.parents.includes(s.id))) line(cxOf(a), midY(a), cxOf(b), midY(b), 'wp-t-couple');
  }

  const root = h('div', { class: 'wp-tree', style: `width:${widthPx}px;height:${heightPx}px` });
  root.appendChild(svg as unknown as Node);
  for (const n of nodes.values()) {
    const c = get(n.id);
    if (!c) continue;
    const alive = isAlive(c);
    const cell = h(
      'div',
      { class: `wp-tn${n.id === focus.id ? ' is-focus' : ''}${alive ? '' : ' is-dead'}${c.rulerOf !== null ? ' is-ruler' : ''}`, style: `left:${pxX(n)}px;top:${pxY(n)}px;width:${CELL_W - 6}px` },
      pixelImg(portraitSrc(env, c), PORT, PORT),
      h('div', { class: 'wp-tn-name', text: c.name }),
    );
    if (n.id !== focus.id) cell.addEventListener('click', () => env.select({ type: 'character', id: n.id }, false));
    env.shell.tooltip(cell, () => refSummary(env, { type: 'character', id: n.id }));
    root.appendChild(cell);
  }
  const wrap = h('div', { class: 'wp-treewrap', dataset: { scroll: 'tree' } }, root);
  return wrap;
}
