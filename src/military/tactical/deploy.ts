// Battlefield placement: choosing the centre, deploying battle lines, reinforcement entry.

import { Biome } from '../../core/constants';
import { dryPath } from './route';
import type { Battle, Regiment, World } from '../../core/types';
import { clamp } from '../../core/util';
import { depthFor, frontageFor, isLandAt, nearestStandable, standable } from './field';
import { rext, type BattleExt } from './types';

/** A land tile near (mx, my) whose surroundings are mostly dry land. */
export function chooseCentre(w: World, mx: number, my: number, radius: number): { x: number; y: number } {
  let best = { x: Math.round(mx), y: Math.round(my) };
  let bs = -Infinity;
  const r = Math.ceil(radius);
  for (let oy = -5; oy <= 5; oy++) {
    for (let ox = -5; ox <= 5; ox++) {
      const cx = Math.round(mx) + ox;
      const cy = Math.round(my) + oy;
      if (!isLandAt(w, cx, cy)) continue;
      let land = 0;
      let all = 0;
      let bad = 0;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > radius * radius) continue;
          all++;
          if (isLandAt(w, cx + dx, cy + dy)) {
            land++;
            const i = Math.round(cy + dy) * w.width + Math.round(cx + dx);
            if (w.biome[i] === Biome.Mountain) bad++;
          }
        }
      }
      const score = land / all - 0.1 * (bad / all) - 0.035 * Math.hypot(ox, oy);
      if (score > bs) {
        bs = score;
        best = { x: cx, y: cy };
      }
    }
  }
  return best;
}

/** Longer-ranged ages fight over wider ground (index = tech age). */
export const FIELD_SCALE = [1, 1.15, 1.22, 1.28, 1.32, 1.36];
export const radiusFor = (men: number, age = 0): number => clamp(3.4 + Math.sqrt(men) / 11, 5, 8) * (FIELD_SCALE[age] ?? 1);

interface Layout {
  /** Front-line centre point and the direction toward the rear of this line. */
  ox: number;
  oy: number;
  bx: number;
  by: number;
  /** Facing of the line (toward the enemy). */
  facing: number;
}

const KIND_ORDER: Record<string, number> = { guard: 0, spearmen: 1, infantry: 2 };

function place(r: Regiment, be: BattleExt, L: Layout, u: number, lat: number): void {
  const nx = -L.by;
  const ny = L.bx;
  r.x = L.ox + L.bx * u + nx * lat;
  r.y = L.oy + L.by * u + ny * lat;
  r.facing = L.facing;
  const e = rext(be, r);
  e.hx = r.x;
  e.hy = r.y;
}

/** Arrange one side's regiments in a battle order around its layout. Positions are not yet validated. */
function layoutSide(be: BattleExt, regs: Regiment[], L: Layout, radius: number): void {
  const front: Regiment[] = [];
  const missile: Regiment[] = [];
  const screen: Regiment[] = [];
  const wings: Regiment[] = [];
  const reserve: Regiment[] = [];
  for (const r of regs) {
    const e = rext(be, r);
    if (r.hasGeneral && r.kind === 'guard') {
      e.role = 'reserve';
      reserve.push(r);
    } else if (e.role === 'front') front.push(r);
    else if (e.role === 'missile') missile.push(r);
    else if (e.role === 'screen') screen.push(r);
    else wings.push(r);
  }
  const wingW = wings.length ? Math.max(...wings.map((r) => r.frontage)) + 0.35 : 0.3;
  const cap = Math.max(3, 1.75 * radius - 2 * wingW - 0.6);
  const total = front.reduce((s, r) => s + r.frontage + 0.12, 0);
  const rows = clamp(Math.ceil(total / cap), 1, 3);
  front.sort((a, b) => (KIND_ORDER[a.kind] ?? 3) - (KIND_ORDER[b.kind] ?? 3));
  const rowRegs: Regiment[][] = Array.from({ length: rows }, () => []);
  front.forEach((r, i) => rowRegs[i % rows].push(r));
  let width = 0;
  for (let ri = 0; ri < rows; ri++) {
    const list = rowRegs[ri];
    // centre-out ordering: strongest in the middle
    const left: Regiment[] = [];
    const right: Regiment[] = [];
    list.forEach((r, i) => (i % 2 === 0 ? right : left).push(r));
    const ordered = [...left.reverse(), ...right];
    const w = ordered.reduce((s, r) => s + r.frontage + 0.12, 0);
    width = Math.max(width, w);
    let lat = -w / 2;
    for (const r of ordered) {
      lat += r.frontage / 2 + 0.06;
      place(r, be, L, ri * 0.85, lat);
      lat += r.frontage / 2 + 0.06;
    }
  }
  const spanW = Math.max(width, 3);
  const spread = (list: Regiment[], u: number, w: number): void => {
    const n = list.length;
    list.forEach((r, i) => place(r, be, L, u, n === 1 ? 0 : -w / 2 + (w * i) / (n - 1)));
  };
  const rowsDepth = (rows - 1) * 0.85;
  if (screen.length) spread(screen, -1.0, spanW);
  // archers: up to two ranks
  if (missile.length) {
    const half = missile.length > 3 ? Math.ceil(missile.length / 2) : missile.length;
    spread(missile.slice(0, half), rowsDepth + 1.1, spanW * 0.9);
    if (missile.length > half) spread(missile.slice(half), rowsDepth + 1.9, spanW * 0.8);
  }
  if (reserve.length) spread(reserve, rowsDepth + (missile.length ? 2.5 : 1.8), spanW * 0.4);
  // cavalry on the wings, alternating sides, stacked outward
  const sorted = [...wings].sort((a, b) => b.men - a.men);
  const used = [0, 0];
  sorted.forEach((r, i) => {
    const sideIdx = i % 2;
    const k = used[sideIdx]++;
    const lat = (sideIdx === 0 ? -1 : 1) * (spanW / 2 + wingW / 2 + 0.15 + k * (wingW + 0.15));
    place(r, be, L, 0.3 + (k >= 2 ? 0.9 : 0), lat);
  });
}

function relax(w: World, b: Battle, regs: Regiment[], be: BattleExt): void {
  for (let it = 0; it < 10; it++) {
    let moved = false;
    for (let i = 0; i < regs.length; i++) {
      for (let j = i + 1; j < regs.length; j++) {
        const a = regs[i];
        const c = regs[j];
        const n = overlapNorm(a, c, 0.92);
        if (n >= 0.92) continue;
        let dx = c.x - a.x;
        let dy = c.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d < 1e-4) {
          dx = Math.cos(a.id);
          dy = Math.sin(a.id);
          d = 1;
        }
        const push = (0.92 - n) * 0.5 * Math.min(a.frontage, c.frontage, 1.2);
        for (const [r, s] of [[a, -1], [c, 1]] as const) {
          const nx = r.x + (dx / d) * push * s;
          const ny = r.y + (dy / d) * push * s;
          if (standable(w, b, nx, ny, 0.96)) {
            r.x = nx;
            r.y = ny;
            moved = true;
          }
        }
      }
    }
    if (!moved) break;
  }
  for (const r of regs) {
    const e = rext(be, r);
    e.hx = r.x;
    e.hy = r.y;
  }
}

/** Normalised overlap measure of two regiment footprints (< 1 = overlapping). */
export function overlapNorm(a: Regiment, c: Regiment, cutoff = Infinity): number {
  if (Math.abs(c.x - a.x) > 3.2 || Math.abs(c.y - a.y) > 3.2) return 9;
  const ex = (depthFor(a.kind, a.men, a.age) + depthFor(c.kind, c.men, c.age)) / 2 + 0.1;
  const ey = (a.frontage + c.frontage) / 2 + 0.08;
  const dx = c.x - a.x;
  const dy = c.y - a.y;
  // An ellipse cannot reach beyond its longer radius, at any angle. The caller only needs the
  // exact score below its cutoff, so most pairs require no trigonometry or square roots.
  const bound = Math.max(ex, ey) * cutoff;
  if (dx * dx + dy * dy > bound * bound + 1e-10) return 9;
  const ca = Math.cos(a.facing);
  const sa = Math.sin(a.facing);
  const n1 = Math.hypot((dx * ca + dy * sa) / ex, (-dx * sa + dy * ca) / ey);
  const cc = Math.cos(c.facing);
  const sc = Math.sin(c.facing);
  const n2 = Math.hypot((dx * cc + dy * sc) / ex, (-dx * sc + dy * cc) / ey);
  return (n1 + n2) / 2;
}

function snapAll(w: World, b: Battle, regs: Regiment[]): void {
  for (const r of regs) {
    const p = nearestStandable(w, b, r.x, r.y);
    r.x = p.x;
    r.y = p.y;
  }
}

/** Deploy both sides of a field battle on opposite sides of the centre, perpendicular to the axis. */
export function deployField(w: World, b: Battle, be: BattleExt, sides: [Regiment[], Regiment[]]): void {
  const ax = Math.cos(be.axis);
  const ay = Math.sin(be.axis);
  const g = 0.45 * b.radius;
  for (let s = 0; s < 2; s++) {
    const sign = s === 0 ? -1 : 1;
    const L: Layout = {
      ox: b.x + ax * sign * g,
      oy: b.y + ay * sign * g,
      bx: ax * sign,
      by: ay * sign,
      facing: s === 0 ? be.axis : be.axis + Math.PI,
    };
    for (const r of sides[s]) r.frontage = frontageFor(r.kind, r.men, r.age);
    layoutSide(be, sides[s], L, b.radius);
  }
  const all = [...sides[0], ...sides[1]];
  snapAll(w, b, all);
  relax(w, b, all, be);
  // arrival offset: formations form up from slightly behind their slot
  for (const r of all) {
    const e = rext(be, r);
    const back = r.side === 0 ? -1 : 1;
    const sx = e.hx + ax * back * 0.9;
    const sy = e.hy + ay * back * 0.9;
    const p = standable(w, b, sx, sy, 0.99) && dryPath(w, sx, sy, e.hx, e.hy) ? { x: sx, y: sy } : { x: e.hx, y: e.hy };
    r.x = p.x;
    r.y = p.y;
    r.state = 'deploying';
  }
}

/** Assault: defenders tight around the settlement, attackers in line out toward where they camp. */
export function deployAssault(w: World, b: Battle, be: BattleExt, att: Regiment[], def: Regiment[], approach: number): void {
  const ax = Math.cos(approach);
  const ay = Math.sin(approach);
  // attackers: line at 0.6R from the settlement toward the approach direction
  const L: Layout = {
    ox: b.x + ax * b.radius * 0.62,
    oy: b.y + ay * b.radius * 0.62,
    bx: ax,
    by: ay,
    facing: approach + Math.PI,
  };
  for (const r of att) r.frontage = frontageFor(r.kind, r.men, r.age);
  layoutSide(be, att, L, b.radius * 0.9);
  // defenders: spears on the attacker-facing arc, archers just behind the wall line
  const spears = def.filter((r) => rext(be, r).role === 'front');
  const bows = def.filter((r) => rext(be, r).role !== 'front');
  const arc = (list: Regiment[], rad: number): void => {
    list.forEach((r, i) => {
      const n = list.length;
      const ang = approach + (n === 1 ? 0 : -0.9 + (1.8 * i) / (n - 1));
      r.x = b.x + Math.cos(ang) * rad;
      r.y = b.y + Math.sin(ang) * rad;
      r.facing = approach;
      rext(be, r).hx = r.x;
      rext(be, r).hy = r.y;
    });
  };
  arc(spears, 1.25);
  arc(bows, 0.45);
  const all = [...att, ...def];
  snapAll(w, b, all);
  relax(w, b, all, be);
  for (const r of att) {
    const e = rext(be, r);
    const sx = e.hx + ax * 0.9;
    const sy = e.hy + ay * 0.9;
    if (standable(w, b, sx, sy, 0.99) && dryPath(w, sx, sy, e.hx, e.hy)) {
      r.x = sx;
      r.y = sy;
    }
    r.state = 'deploying';
  }
  for (const r of def) r.state = 'deploying';
}

/** Reinforcing regiments arrive at the rim of the field in the direction they came from. */
export function enterField(w: World, b: Battle, be: BattleExt, regs: Regiment[], angle: number): void {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const nx = -dy;
  const ny = dx;
  let lat = 0;
  const total = regs.reduce((s, r) => s + r.frontage + 0.1, 0);
  lat = -total / 2;
  let row = 0;
  for (const r of regs) {
    lat += r.frontage / 2;
    const px = b.x + dx * b.radius * (0.9 - row * 0.06) + nx * lat;
    const py = b.y + dy * b.radius * (0.9 - row * 0.06) + ny * lat;
    const p = nearestStandable(w, b, px, py);
    r.x = p.x;
    r.y = p.y;
    r.facing = angle + Math.PI;
    r.state = 'advancing';
    const e = rext(be, r);
    e.hx = r.x;
    e.hy = r.y;
    lat += r.frontage / 2 + 0.1;
    if (lat > b.radius * 0.7) {
      lat = -total / 2;
      row++;
    }
  }
  relax(w, b, regs, be);
}
