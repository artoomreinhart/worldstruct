import type { Kit, HallOpts } from '../kit';
import type { VoxelBuilder } from '../builder';
import { bandAll, flag, frontDoor, gable, hip, palisadeRect, postsAll, windows } from '../shapes';

const W = 0xd6b47a, W2 = 0xbf9a62, BEAM = 0x5b3d22, THATCH = 0xd1af48, THATCH2 = 0xe6cb72, DOOR = 0x4a2f1b, WIN = 0x2f4458, STONE = 0x8a897f;

function hall(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, o: HallOpts = {}): number {
  const st = o.storeys ?? 1;
  b.box(x0, 0, z0, w, 1, d, STONE);
  if (st >= 2) {
    const h1 = Math.ceil(h * 0.5);
    b.box(x0, 1, z0, w, h1 - 1, d, W);
    b.box(x0 - 1, h1, z0 - 1, w + 2, h - h1, d + 2, W2);
    postsAll(b, x0, z0, w, d, 1, h1 - 1, BEAM);
    bandAll(b, x0, z0, w, d, h1 - 1, 1, BEAM);
    postsAll(b, x0 - 1, z0 - 1, w + 2, d + 2, h1, h - h1, BEAM);
    bandAll(b, x0 - 1, z0 - 1, w + 2, d + 2, h - 1, 1, BEAM);
    if (!o.noWindows) {
      windows(b, x0, z0, w, d, 3, WIN, { skipDoor: o.door !== false });
      windows(b, x0 - 1, z0 - 1, w + 2, d + 2, h1 + 2, WIN, { step: 5 });
    }
    if (o.door !== false) frontDoor(b, x0, z0, w, d, 1, 3, DOOR, 2);
  } else {
    b.box(x0, 1, z0, w, h - 1, d, W);
    postsAll(b, x0, z0, w, d, 1, h - 1, BEAM);
    bandAll(b, x0, z0, w, d, h - 1, 1, BEAM);
    if (h >= 6) bandAll(b, x0, z0, w, d, 1, 1, BEAM);
    if (!o.noWindows) windows(b, x0, z0, w, d, Math.min(3, h - 3), WIN, { skipDoor: o.door !== false });
    if (o.door !== false) frontDoor(b, x0, z0, w, d, 1, Math.min(3, h - 2), DOOR, 2);
  }
  return gable(b, x0 - 1, h, z0 - 1, w + 2, d + 2, THATCH, { rise: 1, inset: 1, ridgeX: o.ridgeX, ridgeCol: THATCH2, tint: 0.6, ridgeTint: 0.6 });
}

export const timber: Kit = {
  style: 'timber', wall: W, trim: BEAM, roof: THATCH, dark: DOOR, wood: 0x8a5d34,
  hall,
  tower(b, cx, cz, half, y0, h, o = {}) {
    const s = half * 2;
    const x0 = cx - half, z0 = cz - half;
    const posts: [number, number][] = [[x0, z0], [x0 + s - 1, z0], [x0, z0 + s - 1], [x0 + s - 1, z0 + s - 1]];
    for (const [px, pz] of posts) b.box(px, y0, pz, 1, h, 1, BEAM);
    b.box(x0 + 1, y0 + Math.floor(h / 2), z0 + 1, s - 2, 1, s - 2, 0x8a5d34);
    b.box(x0 - 1, y0 + h, z0 - 1, s + 2, 1, s + 2, 0x8a5d34);
    b.box(x0 - 1, y0 + h + 1, z0 - 1, s + 2, 1, 1, BEAM);
    b.box(x0 - 1, y0 + h + 1, z0 + s, s + 2, 1, 1, BEAM);
    b.box(x0 - 1, y0 + h + 1, z0, 1, 1, s, BEAM);
    b.box(x0 + s, y0 + h + 1, z0, 1, 1, s, BEAM);
    for (const [px, pz] of posts) b.box(px, y0 + h + 1, pz, 1, 2, 1, BEAM);
    const top = hip(b, x0 - 1, y0 + h + 3, z0 - 1, s + 2, s + 2, THATCH, { tint: 0.6, capCol: THATCH2, capTint: 0.6 });
    if (o.flag) flag(b, cx, top, cz, 4);
    return o.flag ? top + 4 : top;
  },
  ring(b, x0, z0, w, d, h, gap = 4) {
    palisadeRect(b, x0, z0, w, d, h, 0x9a6b3c, gap);
  },
  finial(b, cx, cz, y, s) {
    b.box(cx, y, cz, 1, 2 + s, 1, BEAM);
    b.box(cx - 1, y + 1 + s, cz, 3, 1, 1, 0xe0b848, 1);
    return y + 3 + s;
  },
  temple(b, level) {
    if (level === 0) {
      const top = hall(b, -4, -4, 8, 8, 6, {});
      b.box(0, top, -1, 1, 3, 1, BEAM);
      b.box(-1, top + 2, -1, 3, 1, 1, 0xe0b848, 1);
      return;
    }
    const nw = 8 + level, nd = 10 + level;
    const zb = -Math.floor(nd / 2);
    hall(b, -Math.floor(nw / 2), zb, nw, nd, 6 + level, { door: true });
    const tz = zb - 1;
    const th = 8 + level * 2;
    b.box(-3, 0, tz - 3, 6, th, 6, W2);
    postsAll(b, -3, tz - 3, 6, 6, 0, th, BEAM);
    bandAll(b, -3, tz - 3, 6, 6, th - 1, 1, BEAM);
    bandAll(b, -3, tz - 3, 6, 6, 5, 1, BEAM);
    b.decal('pz', tz + 3, -1, th - 4, 2, 2, DOOR);
    b.decal('px', 3, tz - 1, th - 4, 2, 2, DOOR);
    const t2 = hip(b, -4, th, tz - 4, 8, 8, THATCH, { rise: 2, inset: 1, tint: 0.6, capCol: THATCH2, capTint: 0.6 });
    b.box(0, t2, tz, 1, 3, 1, BEAM);
    b.box(-1, t2 + 1, tz, 3, 1, 1, 0xe0b848, 1);
    if (level >= 3) {
      b.box(-7, 0, zb + 2, 2, 7, 6, W2);
      b.box(5, 0, zb + 2, 2, 7, 6, W2);
    }
  },
};
