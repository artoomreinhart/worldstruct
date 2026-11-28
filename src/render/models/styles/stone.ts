import type { Kit, HallOpts } from '../kit';
import type { VoxelBuilder } from '../builder';
import { bandAll, cone, crenels, flag, frontDoor, gable, postsAll, windows } from '../shapes';

const W = 0x9fa1a8, W2 = 0x80838b, Q = 0xbcbec4, SLATE = 0x5a6680, SLATE2 = 0x7a87a1, DOOR = 0x4a2f1b, WIN = 0x1f2a38;

function hall(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, o: HallOpts = {}): number {
  b.box(x0, 0, z0, w, h, d, W);
  for (let y = 2; y < h - 1; y += 3) bandAll(b, x0, z0, w, d, y, 1, W2);
  postsAll(b, x0, z0, w, d, 0, h, Q);
  if (o.storeys && o.storeys >= 2) bandAll(b, x0, z0, w, d, Math.floor(h / 2), 1, 0x6d7078);
  if (!o.noWindows) {
    windows(b, x0, z0, w, d, Math.min(3, h - 3), WIN, { skipDoor: o.door !== false });
    if (o.storeys && o.storeys >= 2) windows(b, x0, z0, w, d, Math.floor(h / 2) + 2, WIN, { skipDoor: false });
  }
  if (o.door !== false) frontDoor(b, x0, z0, w, d, 0, Math.min(3, h - 2), DOOR, 2, 0x6d7078);
  return gable(b, x0, h, z0, w, d, SLATE, { rise: 1, inset: 1, ridgeX: o.ridgeX, ridgeCol: SLATE2, tint: 0.6, ridgeTint: 0.6 });
}

function tower(b: VoxelBuilder, cx: number, cz: number, half: number, y0: number, h: number, o: { flag?: boolean } = {}): number {
  const s = half * 2, x0 = cx - half, z0 = cz - half;
  b.box(x0, y0, z0, s, h, s, W);
  for (let y = y0 + 2; y < y0 + h - 1; y += 3) bandAll(b, x0, z0, s, s, y, 1, W2);
  postsAll(b, x0, z0, s, s, y0, h, Q);
  b.decal('pz', z0 + s, cx - 1, y0 + h - 5, 1, 3, WIN);
  b.decal('px', x0 + s, cz - 1, y0 + h - 5, 1, 3, WIN);
  b.decal('nz', z0, cx, y0 + h - 5, 1, 3, WIN);
  b.decal('nx', x0, cz, y0 + h - 5, 1, 3, WIN);
  b.box(x0 - 1, y0 + h, z0 - 1, s + 2, 1, s + 2, W2);
  crenels(b, x0 - 1, y0 + h + 1, z0 - 1, s + 2, s + 2, W, 0, 1);
  b.box(x0, y0 + h + 1, z0, s, 1, s, SLATE, 0.6);
  let top = y0 + h + 2;
  if (o.flag) top = flag(b, cx, top, cz, 5);
  return top;
}

export const stone: Kit = {
  style: 'stone', wall: W, trim: W2, roof: SLATE, dark: DOOR, wood: 0x6a4a2a,
  hall,
  tower,
  ring(b, x0, z0, w, d, h, gap = 4) {
    const gx = x0 + Math.floor((w - gap) / 2);
    b.box(x0, 0, z0, w, h, 2, W);
    b.box(x0, 0, z0 + 2, 2, h, d - 2, W);
    b.box(x0 + w - 2, 0, z0 + 2, 2, h, d - 2, W);
    b.box(x0 + 2, 0, z0 + d - 2, gx - x0 - 2, h, 2, W);
    b.box(gx + gap, 0, z0 + d - 2, x0 + w - 2 - gx - gap, h, 2, W);
    b.box(gx - 1, h - 1, z0 + d - 2, gap + 2, 1, 2, W2);
    for (let y = 2; y < h - 1; y += 3) bandAll(b, x0, z0, w, d, y, 1, W2);
    crenels(b, x0, h, z0, w, d, W2);
  },
  finial(b, cx, cz, y, s) {
    const t = cone(b, cx, y, cz, 2, 4 + s * 2, SLATE, 0.6);
    b.box(cx, t, cz, 1, 2, 1, 0xe0b848, 1);
    return t + 2;
  },
  temple(b, level) {
    const nw = [6, 8, 10, 12][level], nd = [8, 11, 13, 14][level], nh = [5, 7, 8, 9][level];
    const zb = -Math.floor(nd / 2);
    hall(b, -Math.floor(nw / 2), zb + (level ? 2 : 0), nw, nd - (level ? 2 : 0), nh, { ridgeX: false });
    if (level >= 1) {
      const th = [0, 9, 12, 14][level];
      const half = level >= 2 ? 3 : 2;
      const cz = zb + half;
      b.box(-half, 0, cz - half, half * 2, th, half * 2, W);
      for (let y = 2; y < th - 1; y += 3) bandAll(b, -half, cz - half, half * 2, half * 2, y, 1, W2);
      postsAll(b, -half, cz - half, half * 2, half * 2, 0, th, Q);
      b.decal('pz', cz + half, -1, th - 5, 2, 3, 0x1f2a38);
      b.decal('px', half, cz - 1, th - 5, 2, 3, 0x1f2a38);
      const t = cone(b, 0, th, cz, half + 1, 5 + level * 2, SLATE, 0.6);
      b.box(0, t, cz, 1, 2, 1, 0xe0b848, 1);
    } else {
      b.box(0, nh + 3, zb + 2, 1, 3, 1, 0x666a72);
      b.box(-1, nh + 4, zb + 2, 3, 1, 1, 0xe0b848, 1);
    }
    if (level >= 2) {
      b.box(-nw / 2 - 3, 0, -2, nw + 6, nh - 2, 5, W);
      gable(b, -nw / 2 - 3, nh - 2, -2, nw + 6, 5, SLATE, { ridgeX: true, tint: 0.6, ridgeCol: SLATE2, ridgeTint: 0.6 });
      b.decal('pz', 3, -2, 2, 4, 3, 0x3a8fb7);
    }
    if (level >= 3) for (const sx of [-1, 1]) b.box(sx * 7 - 1, 0, 0, 2, 9, 2, Q);
    if (level === 0) b.decal('pz', zb + nd, -1, 0, 2, 3, DOOR);
  },
};
