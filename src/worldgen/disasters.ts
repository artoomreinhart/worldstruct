// Rare natural disasters (~1 per 15-25 years worldwide): eruption, earthquake, drought, great flood.

import type { Ctx } from '../core/api';
import { Biome, MAX_HEIGHT, MOUNTAIN_LEVEL, SEA_LEVEL } from '../core/constants';
import { markDirty } from '../core/grid';
import type { Settlement } from '../core/types';
import { addMod, years } from '../core/util';
import { FERT_RANGE } from './biomes';
import { reclassifyRect } from './reclassify';
import { natureState } from './state';

type Kind = 'volcano' | 'earthquake' | 'drought' | 'flood';

/** Pick a random settlement (or null). */
function randomSettlement(ctx: Ctx): Settlement | null {
  const n = ctx.world.settlements.size;
  if (!n) return null;
  let k = ctx.rng.int(0, n - 1);
  for (const s of ctx.world.settlements.values()) if (k-- === 0) return s;
  return null;
}

/** Find a tile satisfying `ok`, searching near a random settlement half of the time, else anywhere. */
function findSite(ctx: Ctx, ok: (i: number) => boolean, nearRadius: number): { x: number; y: number } | null {
  const w = ctx.world;
  const rng = ctx.rng;
  const near = rng.next() < 0.55 ? randomSettlement(ctx) : null;
  if (near) {
    for (let t = 0; t < 120; t++) {
      const x = near.x + rng.int(-nearRadius, nearRadius);
      const y = near.y + rng.int(-nearRadius, nearRadius);
      if (x < 0 || y < 0 || x >= w.width || y >= w.height_) continue;
      if (ok(y * w.width + x)) return { x, y };
    }
  }
  for (let t = 0; t < 600; t++) {
    const i = rng.int(0, w.width * w.height_ - 1);
    if (ok(i)) return { x: i % w.width, y: (i / w.width) | 0 };
  }
  // rare terrain (great rivers, high peaks) can be missed by sampling: pick among all matching tiles
  const all: number[] = [];
  for (let i = 0; i < w.width * w.height_; i++) if (ok(i)) all.push(i);
  if (!all.length) return null;
  const i = all[rng.int(0, all.length - 1)];
  return { x: i % w.width, y: (i / w.width) | 0 };
}

function report(ctx: Ctx, kind: string, x: number, y: number, radius: number, text: (where: string) => string, baseImportance: 2 | 3 = 2): void {
  const s = ctx.api.society?.nearestSettlement?.(x, y, radius + 4) ?? null;
  const big = !!s && s.tier >= 3;
  const where = s ? `near ${s.name}` : 'in the wilds';
  ctx.events.emit('disaster', { kind, x, y, radius });
  ctx.chronicle({
    category: 'disaster',
    importance: big ? 3 : baseImportance,
    text: text(where),
    x,
    y,
    refs: s ? [{ type: 'settlement', id: s.id }] : undefined,
  });
}

function volcano(ctx: Ctx): boolean {
  const w = ctx.world;
  const site = findSite(ctx, (i) => w.biome[i] === Biome.Mountain && w.height[i] >= MOUNTAIN_LEVEL, 16);
  if (!site) return false;
  const { x: cx, y: cy } = site;
  const W = w.width;
  const R = 3.2;
  for (let dy = -9; dy <= 9; dy++) {
    for (let dx = -9; dx <= 9; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= w.height_) continue;
      const i = y * W + x;
      if (w.biome[i] <= Biome.Lake) continue;
      const d = Math.hypot(dx, dy);
      if (d <= 1.5) w.height[i] = Math.min(MAX_HEIGHT, w.height[i] + (d < 0.5 ? 5 : 3));
      if (d <= R) {
        w.biome[i] = Biome.Wasteland;
        w.flora[i] = 0;
        w.fertility[i] = Math.min(w.fertility[i], FERT_RANGE[Biome.Wasteland][1]);
        w.moisture[i] = Math.min(w.moisture[i], 140); // scorched: stays ashen for a long while
        w.river[i] = 0;
      }
      if (d <= 5 && ctx.rng.next() < 0.75 - d * 0.1) w.fire[i] = ctx.rng.int(150, 230);
      else if (d > R && d <= 9 && w.biome[i] !== Biome.Ice) w.fertility[i] = Math.min(FERT_RANGE[w.biome[i]]?.[1] ?? 255, w.fertility[i] + 12); // ash-enriched soil
      markDirty(w, x, y);
    }
  }
  reclassifyRect(w, cx - 10, cy - 10, cx + 10, cy + 10);
  ctx.api.society?.damageArea?.(cx, cy, 4, 0.7, 'eruption');
  ctx.events.emit('effect', { kind: 'eruption', x: cx, y: cy, radius: 6 });
  report(ctx, 'volcano', cx, cy, 6, (where) => `A mountain ${where} erupts, burying the land in ash and fire.`);
  return true;
}

function earthquake(ctx: Ctx): boolean {
  const w = ctx.world;
  const site = findSite(ctx, (i) => w.biome[i] > Biome.Lake, 12);
  if (!site) return false;
  const { x: cx, y: cy } = site;
  const R = ctx.rng.int(7, 11);
  const W = w.width;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 4 || y < 4 || x >= W - 4 || y >= w.height_ - 4) continue;
      const d = Math.hypot(dx, dy);
      if (d > R) continue;
      const i = y * W + x;
      if (w.biome[i] <= Biome.Lake) continue;
      if (ctx.rng.next() < 0.32 * (1 - d / R)) {
        const delta = ctx.rng.chance(0.5) ? 2 : -2;
        const nh = w.height[i] + delta;
        if (nh >= SEA_LEVEL + 1 && nh <= MAX_HEIGHT && !(w.biome[i] === Biome.Mountain && delta < 0 && nh < MOUNTAIN_LEVEL)) w.height[i] = nh;
      }
      markDirty(w, x, y);
    }
  }
  reclassifyRect(w, cx - R, cy - R, cx + R, cy + R);
  ctx.api.society?.damageArea?.(cx, cy, Math.round(R * 0.65), 0.45, 'earthquake');
  ctx.events.emit('effect', { kind: 'earthquake', x: cx, y: cy, radius: R });
  report(ctx, 'earthquake', cx, cy, R, (where) => `The earth shakes ${where}; houses crack and the ground heaves.`);
  return true;
}

function drought(ctx: Ctx): boolean {
  const w = ctx.world;
  const st = natureState(w);
  const site = findSite(ctx, (i) => w.biome[i] > Biome.Lake && w.biome[i] !== Biome.Desert && w.biome[i] !== Biome.Ice && w.moisture[i] > 70, 14);
  if (!site) return false;
  const { x: cx, y: cy } = site;
  const R = ctx.rng.int(14, 22);
  const W = w.width;
  const dur = ctx.rng.int(3, 7);
  const until = w.tick + years(dur);
  const cells: number[] = [];
  let x0 = cx;
  let y0 = cy;
  let x1 = cx;
  let y1 = cy;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= w.height_) continue;
      const d = Math.hypot(dx, dy);
      if (d > R) continue;
      const i = y * W + x;
      if (w.biome[i] <= Biome.Lake) continue;
      const removed = Math.min(w.moisture[i], Math.round(85 * Math.pow(1 - d / R, 0.6)));
      if (removed <= 0) continue;
      w.moisture[i] -= removed;
      cells.push(i, removed);
      if (w.flora[i] > 0 && ctx.rng.next() < 0.12) w.flora[i]--;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  st.droughts.push({ x0, y0, x1, y1, untilTick: until, cells });
  reclassifyRect(w, x0, y0, x1, y1);
  let hit = 0;
  for (const s of w.settlements.values()) {
    if (Math.hypot(s.x - cx, s.y - cy) > R) continue;
    addMod(s.mods, { id: 'drought', label: 'Drought', untilTick: until, effects: { foodYield: -0.3, popGrowth: -0.06 } });
    if (hit++ < 6) ctx.api.society?.damageArea?.(s.x, s.y, 2, 0.04, 'drought');
  }
  ctx.events.emit('effect', { kind: 'curse', x: cx, y: cy, radius: R * 0.6, color: 0xc89b3c });
  report(ctx, 'drought', cx, cy, R, (where) => `The rains fail ${where}; a drought parches the land for ${dur} years.`);
  return true;
}

function flood(ctx: Ctx): boolean {
  const w = ctx.world;
  const W = w.width;
  const H = w.height_;
  // a great river by preference; small worlds may only have streams
  const site =
    findSite(ctx, (i) => w.river[i] >= 2 && w.biome[i] > Biome.Lake, 14) ?? findSite(ctx, (i) => w.river[i] >= 1 && w.biome[i] > Biome.Lake, 14);
  if (!site) return false;
  // walk along connected river tiles
  const seen = new Set<number>();
  const q: number[] = [site.y * W + site.x];
  seen.add(q[0]);
  const dist = new Map<number, number>([[q[0], 0]]);
  while (q.length) {
    const c = q.shift()!;
    const dc = dist.get(c)!;
    if (dc >= 14) continue;
    const x = c % W;
    const y = (c / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (seen.has(j) || w.river[j] < 1 || w.biome[j] <= Biome.Lake) continue;
      seen.add(j);
      dist.set(j, dc + 1);
      q.push(j);
    }
  }
  let x0 = W;
  let y0 = H;
  let x1 = 0;
  let y1 = 0;
  let k = 0;
  let hits = 0;
  for (const c of seen) {
    const x = c % W;
    const y = (c / W) | 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        const b = w.biome[j];
        if (b <= Biome.Lake) continue;
        if (Math.abs(w.height[j] - w.height[c]) > 3) continue;
        w.moisture[j] = Math.min(255, w.moisture[j] + 12);
        const hi = FERT_RANGE[b]?.[1] ?? 255;
        w.fertility[j] = Math.min(hi, w.fertility[j] + 18); // silt
        w.fire[j] = 0;
        markDirty(w, nx, ny);
      }
    }
    x0 = Math.min(x0, x - 2);
    y0 = Math.min(y0, y - 2);
    x1 = Math.max(x1, x + 2);
    y1 = Math.max(y1, y + 2);
    if (k++ % 4 === 0 && hits < 10) {
      hits++;
      ctx.api.society?.damageArea?.(x, y, 2, 0.35, 'flood');
      if (hits <= 4) ctx.events.emit('effect', { kind: 'flood', x, y, radius: 3 });
    }
  }
  reclassifyRect(w, Math.max(0, x0), Math.max(0, y0), Math.min(W - 1, x1), Math.min(H - 1, y1));
  report(ctx, 'flood', site.x, site.y, 8, (where) => `The great river bursts its banks ${where}, drowning fields and villages.`);
  return true;
}

/** Roll one disaster; returns true if something happened. */
export function triggerDisaster(ctx: Ctx, forced?: Kind): boolean {
  const kinds: Kind[] = ['volcano', 'earthquake', 'drought', 'flood'];
  const weights = [0.22, 0.3, 0.26, 0.22];
  let order: Kind[];
  if (forced) order = [forced];
  else {
    order = [];
    const ks = kinds.slice();
    const ws = weights.slice();
    while (ks.length) {
      const k = ctx.rng.weighted(ks, ws)!;
      const at = ks.indexOf(k);
      ks.splice(at, 1);
      ws.splice(at, 1);
      order.push(k);
    }
  }
  for (const k of order) {
    const ok = k === 'volcano' ? volcano(ctx) : k === 'earthquake' ? earthquake(ctx) : k === 'drought' ? drought(ctx) : flood(ctx);
    if (ok) return true;
  }
  return false;
}

/** Monthly: restore finished droughts and roll for a new disaster when due. */
export function monthlyDisasters(ctx: Ctx): void {
  const w = ctx.world;
  const st = natureState(w);
  for (let k = st.droughts.length - 1; k >= 0; k--) {
    const d = st.droughts[k];
    if (w.tick < d.untilTick) continue;
    for (let c = 0; c < d.cells.length; c += 2) {
      const i = d.cells[c];
      w.moisture[i] = Math.min(255, w.moisture[i] + d.cells[c + 1]);
    }
    st.droughts.splice(k, 1);
    reclassifyRect(w, d.x0, d.y0, d.x1, d.y1);
    ctx.chronicle({
      category: 'disaster',
      importance: 1,
      text: 'The long drought finally breaks and the rains return.',
      x: Math.round((d.x0 + d.x1) / 2),
      y: Math.round((d.y0 + d.y1) / 2),
    });
  }
  if (st.nextDisasterTick < 0) st.nextDisasterTick = w.tick + years(ctx.rng.range(6, 15));
  if (w.tick >= st.nextDisasterTick) {
    if (triggerDisaster(ctx)) st.disasterCount++;
    st.nextDisasterTick = w.tick + years(ctx.rng.range(15, 25));
  }
}
