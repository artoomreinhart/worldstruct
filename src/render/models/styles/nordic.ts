import type { Kit, HallOpts } from '../kit';
import type { VoxelBuilder } from '../builder';
import { bandAll, flag, frontDoor, gable, hip, palisadeRect, postsAll, stripsAll, windows } from '../shapes';

const PLANK = 0x5e4330, PLANK2 = 0x46301f, ROOF = 0x3b3744, ROOF2 = 0x5d7f35, PALE = 0xd2aa62, STONE = 0x7a7a80, DOORC = 0x2b1d12, GOLD = 0xe0b848;

function horns(b: VoxelBuilder, x: number, z: number, y: number): void {
  b.box(x, y, z, 1, 2, 1, PALE);
  b.box(x - 1, y + 1, z, 1, 1, 1, PALE);
  b.box(x + 1, y + 1, z, 1, 1, 1, PALE);
}

function hall(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, o: HallOpts = {}): number {
  const wh = Math.max(2, Math.min(5, h - 2));
  b.box(x0, 0, z0, w, 1, d, STONE);
  b.box(x0, 1, z0, w, wh, d, PLANK);
  stripsAll(b, x0, z0, w, d, 1, wh, PLANK2, 2);
  postsAll(b, x0, z0, w, d, 1, wh, PALE);
  if (wh >= 4 && !o.noWindows) windows(b, x0, z0, w, d, 3, DOORC, { h: 1, skipDoor: o.door !== false });
  if (o.door !== false) frontDoor(b, x0, z0, w, d, 1, Math.min(3, wh), DOORC, 2, PALE);
  const ridgeX = o.ridgeX ?? w >= d;
  const top = gable(b, x0, 1 + wh, z0, w, d, ROOF, { rise: 2, inset: 1, ridgeX, ridgeCol: ROOF2, tint: 0.6 });
  if (ridgeX) { horns(b, x0, z0 + Math.floor((d - 1) / 2), top - 1); horns(b, x0 + w - 1, z0 + Math.floor((d - 1) / 2), top - 1); }
  else { horns(b, x0 + Math.floor((w - 1) / 2), z0, top - 1); horns(b, x0 + Math.floor((w - 1) / 2), z0 + d - 1, top - 1); }
  return top + 1;
}

export const nordic: Kit = {
  style: 'nordic', wall: PLANK, trim: PALE, roof: ROOF, dark: DOORC, wood: PLANK2,
  hall,
  tower(b, cx, cz, half, y0, h, o = {}) {
    const s = half * 2;
    b.box(cx - half, y0, cz - half, s, 1, s, STONE);
    b.box(cx - half, y0 + 1, cz - half, s, h - 1, s, PLANK);
    stripsAll(b, cx - half, cz - half, s, s, y0 + 1, h - 1, PLANK2, 2);
    postsAll(b, cx - half, cz - half, s, s, y0 + 1, h - 1, PALE);
    bandAll(b, cx - half, cz - half, s, s, y0 + h - 3, 1, PALE);
    b.box(cx - half - 1, y0 + h - 2, cz - half - 1, s + 2, 2, s + 2, PLANK2);
    b.decal('pz', cz + half + 1, cx - 1, y0 + h - 2, 2, 1, DOORC);
    let top = hip(b, cx - half - 1, y0 + h, cz - half - 1, s + 2, s + 2, ROOF, { rise: 2, inset: 1, tint: 0.6 });
    horns(b, cx, cz, top - 1);
    top += 1;
    if (o.flag) top = flag(b, cx + 1, top, cz, 4);
    return top;
  },
  ring(b, x0, z0, w, d, h, gap = 4) {
    palisadeRect(b, x0, z0, w, d, h, 0x4a3524, gap, 0, 0, PALE);
  },
  finial(b, cx, cz, y, s) {
    horns(b, cx, cz, y);
    b.box(cx, y + 2, cz, 1, s + 1, 1, PALE);
    b.box(cx, y + 3 + s, cz, 1, 1, 1, GOLD);
    return y + 4 + s;
  },
  temple(b, level) {
    // stave church: tiered steep roofs, dragon-head finials
    const tiersN = [1, 2, 3, 3][level];
    let w = [7, 9, 11, 12][level], d = [8, 11, 12, 13][level];
    const wh = level >= 2 ? 4 : 3;
    b.box(-Math.ceil(w / 2) - 1, 0, -Math.ceil(d / 2) - 1, w + 2, 1, d + 2, STONE);
    let y = 1;
    let top = y;
    for (let i = 0; i < tiersN; i++) {
      const x0 = -Math.floor(w / 2), z0 = -Math.floor(d / 2);
      b.box(x0, y, z0, w, wh, d, PLANK);
      stripsAll(b, x0, z0, w, d, y, wh, PLANK2, 2);
      postsAll(b, x0, z0, w, d, y, wh, PALE);
      if (i === 0) frontDoor(b, x0, z0, w, d, y, 3, DOORC, 2, PALE);
      // skirt roof flaring over the tier
      b.box(x0 - 1, y + wh, z0 - 1, w + 2, 1, d + 2, ROOF, 0.6);
      b.box(x0, y + wh + 1, z0, w, 1, d, ROOF, 0.6);
      top = y + wh + 2;
      y = top;
      w = Math.max(4, w - 3); d = Math.max(4, d - 3);
    }
    // final steep roof + dragon heads
    const rw = w + 2, rd = d + 2;
    const t2 = gable(b, -Math.floor(rw / 2), top, -Math.floor(rd / 2), rw, rd, ROOF, { rise: 2, inset: 1, ridgeX: false, ridgeCol: ROOF2, tint: 0.6 });
    horns(b, 0, -Math.floor(rd / 2), t2 - 1);
    horns(b, 0, Math.floor(rd / 2) - 1, t2 - 1);
    b.box(0, t2, 0, 1, 2 + level, 1, PALE);
    b.box(-1, t2 + 1, 0, 3, 1, 1, GOLD);
    void hip;
  },
};
