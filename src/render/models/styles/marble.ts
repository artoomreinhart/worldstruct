import type { Kit, HallOpts } from '../kit';
import type { VoxelBuilder } from '../builder';
import { bandAll, dome, flag, frontDoor, gable, hip, windows, wallRing } from '../shapes';

const WALL = 0xf0ece0, BASE = 0xd5d0c2, COL = 0xfbf9f2, ROOF = 0xc8572f, ROOF2 = 0xdc7b4a, GOLD = 0xe0b848, WIN = 0x4a6a8a, DOORC = 0x6b4a2a;

function pediment(b: VoxelBuilder, x: number, y: number, z: number, w: number, tint = 0): void {
  for (let i = 0; i < 20; i++) {
    const ww = w - 2 * i;
    if (ww <= 0) break;
    b.box(x + i, y + i, z, ww, 1, 1, WALL, tint);
    if (ww <= 2) break;
  }
}

function hall(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, o: HallOpts = {}): number {
  b.box(x0 - 1, 0, z0 - 1, w + 2, 1, d + 4, BASE);
  b.box(x0, 1, z0, w, h - 1, d, WALL);
  bandAll(b, x0, z0, w, d, 1, 1, BASE);
  // porch columns (front, +z)
  const cols = w >= 10 ? [x0, x0 + Math.floor((w - 2) / 2), x0 + w - 2] : [x0, x0 + w - 2];
  for (const cx of cols) b.box(cx, 1, z0 + d, 2, h - 1, 2, COL);
  b.box(x0 - 1, h, z0 - 1, w + 2, 1, d + 4, WALL);
  b.box(x0 - 1, h, z0 + d + 2, w + 2, 1, 1, GOLD);
  if (!o.noWindows) windows(b, x0, z0, w, d, Math.min(3, h - 3), WIN, { skipDoor: true, h: 2 });
  if (o.door !== false) b.decal('pz', z0 + d, x0 + Math.floor(w / 2) - 1, 1, 2, Math.min(3, h - 2), DOORC);
  void frontDoor;
  const top = gable(b, x0 - 1, h + 1, z0 - 1, w + 2, d + 4, ROOF, { rise: 1, inset: 1, ridgeX: false, ridgeCol: ROOF2, tint: 0.6, ridgeTint: 0.6 });
  pediment(b, x0 - 1, h + 1, z0 + d + 3, w + 2);
  pediment(b, x0 - 1, h + 1, z0 - 2, w + 2);
  return top;
}

export const marble: Kit = {
  style: 'marble', wall: WALL, trim: BASE, roof: ROOF, dark: DOORC, wood: 0x8a5d34,
  hall,
  tower(b, cx, cz, half, y0, h, o = {}) {
    const s = half * 2, x0 = cx - half, z0 = cz - half;
    b.box(x0 - 1, y0, z0 - 1, s + 2, 1, s + 2, BASE);
    b.box(x0, y0 + 1, z0, s, h - 1, s, WALL);
    bandAll(b, x0, z0, s, s, y0 + h - 3, 1, GOLD);
    for (const [px, pz] of [[x0 - 1, z0 - 1], [x0 + s - 1, z0 - 1], [x0 - 1, z0 + s - 1], [x0 + s - 1, z0 + s - 1]]) b.box(px, y0 + 1, pz, 2, h - 1, 2, COL);
    b.box(x0 - 1, y0 + h, z0 - 1, s + 2, 1, s + 2, WALL);
    b.decal('pz', z0 + s, cx - 1, y0 + 3, 2, 3, WIN);
    b.decal('px', x0 + s, cz - 1, y0 + 3, 2, 3, WIN);
    let top = hip(b, x0 - 1, y0 + h + 1, z0 - 1, s + 2, s + 2, ROOF, { rise: 1, inset: 1, tint: 0.6, capCol: GOLD, capTint: 0 });
    if (o.flag) top = flag(b, cx, top, cz, 4);
    return top;
  },
  ring(b, x0, z0, w, d, h, gap = 4) {
    const gx = x0 + Math.floor((w - gap) / 2);
    b.box(x0, 0, z0, w, h, 1, WALL);
    b.box(x0, 0, z0 + 1, 1, h, d - 2, WALL);
    b.box(x0 + w - 1, 0, z0 + 1, 1, h, d - 2, WALL);
    b.box(x0 + 1, 0, z0 + d - 1, gx - x0 - 1, h, 1, WALL);
    b.box(gx + gap, 0, z0 + d - 1, x0 + w - 1 - gx - gap, h, 1, WALL);
    b.box(gx - 1, 0, z0 + d - 2, 2, h + 3, 2, COL);
    b.box(gx + gap - 1, 0, z0 + d - 2, 2, h + 3, 2, COL);
    b.box(gx - 1, h + 3, z0 + d - 2, gap + 2, 1, 2, GOLD);
    bandAll(b, x0, z0, w, d, h - 2, 1, GOLD);
    wallRing(b, x0, z0, w, d, h, 1, 1, BASE);
  },
  finial(b, cx, cz, y, s) {
    const t = dome(b, cx, y, cz, 1 + s, GOLD);
    b.box(cx, t, cz, 1, 2, 1, GOLD);
    return t + 2;
  },
  temple(b, level) {
    if (level <= 1) {
      const w = level === 0 ? 6 : 8, d = level === 0 ? 7 : 9, h = level === 0 ? 5 : 6;
      hall(b, -w / 2, -Math.floor((d + 2) / 2), w, d, h, {});
      return;
    }
    // peristyle temple: cella + colonnade all round
    const cw = level === 2 ? 8 : 10, cd = level === 2 ? 10 : 12;
    const tw = cw + 4, td = cd + 4;
    const x0 = -Math.floor(tw / 2), z0 = -Math.floor(td / 2);
    const h = level === 2 ? 7 : 9;
    b.box(x0 - 1, 0, z0 - 1, tw + 2, 1, td + 2, BASE);
    b.box(x0, 1, z0, tw, 1, td, WALL);
    b.box(x0 + 2, 2, z0 + 2, cw, h - 1, cd, WALL);
    windows(b, x0 + 2, z0 + 2, cw, cd, 4, WIN, { skipDoor: true });
    b.decal('pz', z0 + 2 + cd, -1, 2, 2, 4, DOORC);
    const step = 3;
    for (let x = x0; x <= x0 + tw - 2; x += step) {
      const xx = Math.min(x, x0 + tw - 2);
      b.box(xx, 2, z0, 2, h - 1, 2, COL);
      b.box(xx, 2, z0 + td - 2, 2, h - 1, 2, COL);
      if (xx === x0 + tw - 2) break;
    }
    for (let z = z0 + step; z < z0 + td - 3; z += step) {
      b.box(x0, 2, z, 2, h - 1, 2, COL);
      b.box(x0 + tw - 2, 2, z, 2, h - 1, 2, COL);
    }
    b.box(x0, h + 1, z0, tw, 1, td, WALL);
    bandAll(b, x0, z0, tw, td, h + 1, 1, GOLD);
    gable(b, x0 - 1, h + 2, z0 - 1, tw + 2, td + 2, ROOF, { rise: 1, inset: 1, ridgeX: false, ridgeCol: ROOF2, tint: 0.6, ridgeTint: 0.6 });
    pediment(b, x0 - 1, h + 2, z0 + td + 1, tw + 2);
    pediment(b, x0 - 1, h + 2, z0 - 2, tw + 2);
    if (level >= 3) {
      b.box(-1, h + 2 + 6, z0 + td + 1, 2, 2, 1, GOLD);
    }
  },
};
