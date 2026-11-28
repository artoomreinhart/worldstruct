import type { Kit, HallOpts } from '../kit';
import type { VoxelBuilder } from '../builder';
import { cone, disc, flag, palisadeRect } from '../shapes';

const FELT = 0xeee4cc, FELT2 = 0xd9caa4, WOOD = 0x7d5a38, DARK = 0x4a3523, DOORC = 0x8a2f22, GOLD = 0xe0b848;

function tent(b: VoxelBuilder, cx: number, cz: number, r: number, wh: number, big = false): number {
  const lo = Math.max(1, wh - 2);
  disc(b, cx, 0, cz, r, lo, FELT);
  disc(b, cx, lo, cz, r, 1, 0xffffff, 1); // coloured band (tinted)
  disc(b, cx, lo + 1, cz, r, wh - lo - 1, FELT);
  // roof cone, slightly overhanging
  const rh = Math.max(4, Math.round(r * 1.4));
  const top = cone(b, cx, wh, cz, r + 1, rh, FELT2, 0);
  // tinted crown stripe at the roof edge
  disc(b, cx, wh, cz, r + 1, 1, FELT2, 0.5);
  b.box(cx, top, cz, 1, 2, 1, WOOD);
  b.box(cx + 1, top + 1, cz, 2, 1, 1, 0xffffff, 1);
  // door on +z
  b.decal('pz', cz + r, cx - 1, 0, 2, Math.min(3, wh - 1), DOORC);
  b.decal('pz', cz + r, cx - 1, Math.min(3, wh - 1), 2, 1, DARK);
  void big;
  return top + 2;
}

function hall(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, o: HallOpts = {}): number {
  const r = Math.max(2, Math.min(6, Math.floor(Math.min(w, d) / 2)));
  const wh = Math.max(3, Math.round(h * 0.6));
  const cxm = x0 + Math.floor(w / 2), czm = z0 + Math.floor(d / 2);
  void o;
  if (w >= d * 1.7) {
    const n = Math.max(2, Math.floor(w / (2 * r)));
    let top = 0;
    for (let i = 0; i < n; i++) top = tent(b, x0 + r + Math.round((i * (w - 2 * r)) / Math.max(1, n - 1)), czm, r, wh);
    return top;
  }
  return tent(b, cxm, czm, r, wh);
}

function totem(b: VoxelBuilder, x: number, z: number, h: number, y = 0): number {
  b.box(x, y, z, 2, h, 2, WOOD);
  b.box(x, y + 2, z, 2, 1, 2, 0xffffff, 1);
  b.box(x, y + 5, z, 2, 1, 2, GOLD);
  b.box(x - 1, y + h - 2, z, 4, 1, 2, WOOD); // wings
  b.box(x, y + h, z, 2, 2, 2, 0xffffff, 1);
  b.box(x + 2, y + h - 1, z, 1, 1, 2, DARK);
  return y + h + 2;
}

export const yurt: Kit = {
  style: 'yurt', wall: FELT, trim: WOOD, roof: FELT2, dark: DARK, wood: WOOD,
  hall,
  tower(b, cx, cz, half, y0, h, o = {}) {
    // lookout totem: tall pole with a platform and little felt canopy
    totem(b, cx - 1, cz - 1, h - 2, y0);
    b.box(cx - half, y0 + h - 5, cz - half, half * 2, 1, half * 2, WOOD);
    cone(b, cx, y0 + h - 4, cz, half, 3, FELT2, 0.6);
    let top = y0 + h + 2;
    if (o.flag) top = flag(b, cx + 1, top - 2, cz, 4);
    return top;
  },
  ring(b, x0, z0, w, d, h, gap = 4) {
    palisadeRect(b, x0, z0, w, d, h, 0x8a6a40, gap);
  },
  finial(b, cx, cz, y, s) {
    b.box(cx, y, cz, 1, 2 + s * 2, 1, WOOD);
    b.box(cx - 1, y + 1 + s * 2, cz, 3, 1, 1, GOLD);
    b.box(cx + 1, y + s, cz, 2, 2, 1, 0xffffff, 1);
    return y + 3 + s * 2;
  },
  temple(b, level) {
    // great ceremonial tent surrounded by totems
    const r = [4, 5, 6, 7][level];
    const wh = [4, 5, 6, 7][level];
    const lo = wh - 2;
    disc(b, 0, 0, 0, r, lo, FELT);
    disc(b, 0, lo, 0, r, 1, 0xffffff, 1);
    disc(b, 0, lo + 1, 0, r, wh - lo - 1, FELT);
    let top = cone(b, 0, wh, 0, r + 1, Math.round(r * 1.2), FELT2);
    disc(b, 0, wh, 0, r + 1, 1, FELT2, 0.5);
    if (level >= 3) {
      // second, smaller tier
      disc(b, 0, top - 1, 0, 3, 2, 0xffffff, 1);
      top = cone(b, 0, top + 1, 0, 3, 3, FELT2) ;
    }
    b.box(0, top, 0, 1, 3, 1, WOOD);
    b.box(-1, top + 2, 0, 3, 1, 1, GOLD);
    b.box(1, top + 1, 0, 3, 2, 1, 0xffffff, 1);
    b.decal('pz', r, -1, 0, 3, Math.min(4, wh - 1), DOORC);
    if (level >= 1) totem(b, -r - 1, r - 2, 8 + level, 0);
    if (level >= 1) totem(b, r - 1, r - 2, 8 + level, 0);
    if (level >= 2) totem(b, -r - 1, -r + 1, 7 + level, 0);
    if (level >= 3) totem(b, r - 1, -r + 1, 10, 0);
  },
};
