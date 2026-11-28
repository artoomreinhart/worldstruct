import type { Kit, HallOpts } from '../kit';
import type { VoxelBuilder } from '../builder';
import { bandAll, flag, frontDoor, hip, postsAll, windows } from '../shapes';

const RED = 0xb42b2b, CREAM = 0xf0e3c2, ROOF = 0x33425a, ROOF2 = 0x4a5d7a, GOLD = 0xe0b848, STONE = 0x9a9aa2, LATT = 0x6a3d22;

/** One tier: stone/wall block + broad upturned roof. Returns top y of the roof (excluding cap). */
function tier(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, y: number, h: number, big = 2, last = true, door = false): number {
  b.box(x0, y, z0, w, h, d, CREAM);
  postsAll(b, x0, z0, w, d, y, h, RED, 1);
  bandAll(b, x0, z0, w, d, y + h - 1, 1, RED);
  if (h >= 3) windows(b, x0 + 1, z0 + 1, w - 2, d - 2, y + 1, LATT, { h: Math.min(2, h - 2), skipDoor: door });
  if (door) frontDoor(b, x0, z0, w, d, y, Math.min(3, h - 1), RED, 2, GOLD);
  const ry = y + h;
  b.box(x0 - big, ry, z0 - big, w + 2 * big, 1, d + 2 * big, ROOF, 0.6);
  // upturned corners
  const ex = x0 - big, ez = z0 - big, ew = w + 2 * big, ed = d + 2 * big;
  for (const [px, pz] of [[ex, ez], [ex + ew - 1, ez], [ex, ez + ed - 1], [ex + ew - 1, ez + ed - 1]]) b.box(px, ry + 1, pz, 1, 1, 1, ROOF2, 0.6);
  const top = hip(b, x0 - big + 1, ry + 1, z0 - big + 1, w + 2 * big - 2, d + 2 * big - 2, ROOF, { rise: 1, inset: big > 1 ? 2 : 1, tint: 0.6, capCol: ROOF2, capTint: 0.6 });
  return top;
}

function hall(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, o: HallOpts = {}): number {
  b.box(x0 - 1, 0, z0 - 1, w + 2, 1, d + 2, STONE);
  const st = o.storeys ?? 1;
  let top: number;
  if (st >= 2) {
    const h1 = Math.max(4, Math.round(h * 0.4));
    tier(b, x0, z0, w, d, 1, h1, 2, false, o.door !== false);
    top = tier(b, x0 + 2, z0 + 2, w - 4, d - 4, 1 + h1 + 3, Math.max(4, h - h1 - 3), 2, true);
  } else top = tier(b, x0, z0, w, d, 1, Math.max(4, h - 1), 2, true, o.door !== false);
  b.box(Math.round(x0 + w / 2) - 1, top, Math.round(z0 + d / 2) - 1, 1, 2, 1, GOLD);
  return top + 2;
}

export const pagoda: Kit = {
  style: 'pagoda', wall: CREAM, trim: RED, roof: ROOF, dark: LATT, wood: RED,
  hall,
  tower(b, cx, cz, half, y0, h, o = {}) {
    let y = y0;
    let hw = half;
    const tiers = h >= 12 ? 3 : 2;
    const th = Math.max(3, Math.floor((h - tiers * 3) / tiers));
    let top = y;
    for (let i = 0; i < tiers; i++) {
      const last = i === tiers - 1;
      top = tier(b, cx - hw, cz - hw, hw * 2, hw * 2, y, th, 1, last);
      y = y + th + 2;
      hw = Math.max(1, hw - 1);
    }
    if (o.flag) top = flag(b, cx, top, cz, 4);
    return top;
  },
  ring(b, x0, z0, w, d, h, gap = 4) {
    const gx = x0 + Math.floor((w - gap) / 2);
    const seg = (x: number, z: number, ww: number, dd: number) => {
      if (ww <= 0 || dd <= 0) return;
      b.box(x, 0, z, ww, h, dd, CREAM);
      b.box(x, h, z, ww, 1, dd, ROOF, 0.6);
      bandAll(b, x, z, ww, dd, 0, 1, RED);
    };
    seg(x0, z0, w, 1);
    seg(x0, z0 + 1, 1, d - 2);
    seg(x0 + w - 1, z0 + 1, 1, d - 2);
    seg(x0 + 1, z0 + d - 1, gx - x0 - 1, 1);
    seg(gx + gap, z0 + d - 1, x0 + w - 1 - gx - gap, 1);
    b.box(gx - 1, 0, z0 + d - 2, 2, h + 2, 2, RED);
    b.box(gx + gap - 1, 0, z0 + d - 2, 2, h + 2, 2, RED);
    b.box(gx - 2, h + 2, z0 + d - 2, gap + 4, 1, 2, ROOF, 0.6);
  },
  finial(b, cx, cz, y, s) {
    b.box(cx, y, cz, 1, 1 + 2 * s, 1, GOLD);
    for (let i = 0; i < s + 1; i++) b.box(cx - 1, y + 1 + i * 2, cz - 1, 3, 1, 3, GOLD);
    return y + 2 + 2 * s;
  },
  temple(b, level) {
    // multi-tier pagoda; each level adds a tier
    b.box(-8, 0, -8, 16, 1, 16, STONE);
    if (level >= 2) b.box(-7, 1, -7, 14, 1, 14, 0xb4b4bc);
    const floor = level >= 2 ? 2 : 1;
    const tiers = [1, 2, 3, 4][level];
    let w = [8, 8, 8, 8][level];
    let y = floor;
    let top = y;
    const th = level >= 3 ? 3 : 4;
    for (let i = 0; i < tiers; i++) {
      const last = i === tiers - 1;
      top = tier(b, -w / 2, -w / 2, w, w, y, th, i === 0 && level >= 2 ? 3 : 2, last, i === 0);
      y += th + 2;
      w = Math.max(4, w - 2);
    }
    // finial spire
    b.box(0, top, 0, 1, 3 + level * 1, 1, GOLD);
    for (let i = 0; i < level + 1; i++) b.box(-1, top + 1 + i * 2, -1, 3, 1, 3, GOLD);
    if (level >= 3) {
      flag(b, -7, 1, 7, 6);
      flag(b, 6, 1, 7, 6);
    }
  },
};
