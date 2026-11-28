import type { Kit, HallOpts } from '../kit';
import type { VoxelBuilder } from '../builder';
import { flag, gable, hip, palisadeRect, stairsPz, stripsAll, steppedPyramid, windows } from '../shapes';

const STILT = 0x6b4a28, FLOOR = 0x946c3c, WALL = 0xb48f50, WALL2 = 0x8a6a34, PALM = 0x5aa23a, PALM2 = 0x7cc04c, STONE = 0x96a38c, MOSS = 0x5d8f45, GOLD = 0xe0b848, DARK = 0x2a2018;

function hall(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, o: HallOpts = {}): number {
  const L = 3;
  for (const [px, pz] of [[x0, z0], [x0 + w - 1, z0], [x0, z0 + d - 1], [x0 + w - 1, z0 + d - 1]]) b.box(px, 0, pz, 1, L, 1, STILT);
  if (w > 8) { b.box(x0 + Math.floor(w / 2), 0, z0, 1, L, 1, STILT); b.box(x0 + Math.floor(w / 2), 0, z0 + d - 1, 1, L, 1, STILT); }
  b.box(x0 - 1, L - 1, z0 - 1, w + 2, 1, d + 2, FLOOR);
  const wh = Math.max(3, h - L);
  b.box(x0, L, z0, w, wh, d, WALL);
  stripsAll(b, x0, z0, w, d, L, wh, WALL2, 2);
  if (!o.noWindows) windows(b, x0, z0, w, d, L + 1, DARK, { h: 2, skipDoor: o.door !== false });
  if (o.door !== false) b.decal('pz', z0 + d, x0 + Math.floor(w / 2) - 1, L, 2, 3, DARK);
  stairsPz(b, x0 + Math.floor(w / 2) - 1, z0 + d + 1, 2, L - 1, STILT);
  // big palm-thatch roof with overhang
  const top = gable(b, x0 - 2, L + wh, z0 - 2, w + 4, d + 4, PALM, { rise: 1, inset: 1, ridgeX: o.ridgeX, ridgeCol: PALM2, tint: 0.6, ridgeTint: 0.6 });
  return top;
}

function head(b: VoxelBuilder, x: number, z: number, y = 0): void {
  b.box(x, y, z, 3, 3, 3, STONE);
  b.decal('pz', z + 3, x, y + 2, 3, 1, MOSS);
  b.decal('pz', z + 3, x, y + 1, 1, 1, DARK);
  b.decal('pz', z + 3, x + 2, y + 1, 1, 1, DARK);
}

export const jungle: Kit = {
  style: 'jungle', wall: WALL, trim: STILT, roof: PALM, dark: DARK, wood: STILT,
  hall,
  tower(b, cx, cz, half, y0, h, o = {}) {
    const s = half * 2, x0 = cx - half, z0 = cz - half;
    for (const [px, pz] of [[x0, z0], [x0 + s - 1, z0], [x0, z0 + s - 1], [x0 + s - 1, z0 + s - 1]]) b.box(px, y0, pz, 1, h, 1, STILT);
    b.box(x0 + 1, y0 + Math.floor(h / 2), z0 + 1, s - 2, 1, s - 2, FLOOR);
    b.box(x0 - 1, y0 + h, z0 - 1, s + 2, 1, s + 2, FLOOR);
    b.box(x0 - 1, y0 + h + 1, z0 - 1, s + 2, 1, 1, STILT);
    b.box(x0 - 1, y0 + h + 1, z0 + s, s + 2, 1, 1, STILT);
    b.box(x0 - 1, y0 + h + 1, z0, 1, 1, s, STILT);
    b.box(x0 + s, y0 + h + 1, z0, 1, 1, s, STILT);
    for (const [px, pz] of [[x0, z0], [x0 + s - 1, z0], [x0, z0 + s - 1], [x0 + s - 1, z0 + s - 1]]) b.box(px, y0 + h + 1, pz, 1, 3, 1, STILT);
    let top = hip(b, x0 - 2, y0 + h + 4, z0 - 2, s + 4, s + 4, PALM, { tint: 0.6, capCol: PALM2, capTint: 0.6 });
    if (o.flag) top = flag(b, cx, top, cz, 4);
    return top;
  },
  ring(b, x0, z0, w, d, h, gap = 4) {
    palisadeRect(b, x0, z0, w, d, h, 0x9a9248, gap, 0, 0, 0xb8b05a);
    for (const [px, pz] of [[x0, z0], [x0 + w - 1, z0], [x0, z0 + d - 1], [x0 + w - 1, z0 + d - 1]]) b.box(px, h + 2, pz, 1, 1, 1, 0xf0ecd8);
  },
  finial(b, cx, cz, y, s) {
    b.box(cx, y, cz, 1, 2 + s, 1, STILT);
    b.box(cx - 1, y + 1 + s, cz, 3, 2, 1, 0xffffff, 1);
    b.box(cx, y + 3 + s, cz, 1, 1, 1, GOLD);
    return y + 4 + s;
  },
  temple(b, level) {
    const steps = [2, 3, 4, 5][level];
    const bw = [12, 13, 14, 15][level];
    b.box(-Math.floor(bw / 2) - 1, 0, -Math.floor(bw / 2) - 1, bw + 2, 1, bw + 2, 0x80897a);
    const top = steppedPyramid(b, 0, 1, 0, bw, bw, steps, 2, 1, STONE, 0x869380);
    // central stairs on +z
    const half = Math.floor(bw / 2);
    for (let i = 0; i < steps; i++) b.decal('pz', half - i, -1, 1 + i * 2, 2, 2, 0xc6c2a8);
    // moss specks
    for (let i = 0; i < steps; i++) { b.decal('pz', half - i, -half + 2 + i, 1 + i * 2, 2, 1, MOSS); b.decal('px', half - i, half - 5 - i, 2 + i * 2, 2, 1, MOSS); }
    // summit temple
    const tw = Math.max(4, bw - 2 * steps - 2);
    const ty = top;
    b.box(-tw / 2, ty, -tw / 2, tw, 4, tw, STONE);
    b.decal('pz', tw / 2, -1, ty, 2, 3, DARK);
    b.decal('px', tw / 2, -1, ty + 1, 2, 2, MOSS);
    b.box(-tw / 2 - 1, ty + 4, -tw / 2 - 1, tw + 2, 1, tw + 2, 0x80897a);
    hip(b, -tw / 2 - 1, ty + 5, -tw / 2 - 1, tw + 2, tw + 2, PALM, { tint: 0.6, rise: 1, inset: 1, capCol: PALM2, capTint: 0.6 });
    b.box(-1, ty + 5 + Math.floor((tw + 2) / 2), -1, 2, 3, 2, 0xffffff, 1); // roof comb in faith colour
    if (level >= 2) { head(b, -half - 2, half - 1); head(b, half - 1, half - 1); }
    if (level >= 3) { flag(b, -half, 1, -half, 9, 0xffffff); flag(b, half - 1, 1, -half, 9, 0xffffff); }
    void gable; void flag;
  },
};
