import type { Kit, HallOpts } from '../kit';
import type { VoxelBuilder } from '../builder';
import { bandAll, dome, flag, frontDoor, hip, windows, wallRing } from '../shapes';

const W = 0xdcb582, W2 = 0xc79f6a, TOP = 0xecd3a4, BEAMC = 0x6e4527, DOORC = 0x3d86b0, WIN = 0x2a2118, ROOFC = 0xc99a62, GOLD = 0xe0b848;

/** Cube block with tinted roof band + parapet ring + vigas. */
function block(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, y: number, h: number, vigas = true): void {
  b.box(x0, y, z0, w, h - 1, d, W);
  b.box(x0, y + h - 1, z0, w, 1, d, ROOFC, 0.6);
  wallRing(b, x0, z0, w, d, y + h, 1, 1, TOP);
  bandAll(b, x0, z0, w, d, y + h - 3, 1, W2);
  if (vigas) {
    for (let u = x0 + 2; u < x0 + w - 1; u += 3) {
      b.decal('pz', z0 + d, u, y + h - 3, 1, 1, BEAMC);
      b.decal('nz', z0, u, y + h - 3, 1, 1, BEAMC);
    }
    for (let u = z0 + 2; u < z0 + d - 1; u += 3) {
      b.decal('px', x0 + w, u, y + h - 3, 1, 1, BEAMC);
      b.decal('nx', x0, u, y + h - 3, 1, 1, BEAMC);
    }
  }
}

function hall(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, o: HallOpts = {}): number {
  const st = o.storeys ?? 1;
  if (st >= 2) {
    const h1 = Math.ceil(h * 0.58);
    block(b, x0, z0, w, d, 0, h1);
    block(b, x0, z0, w - 4, d - 2, h1 + 1, h - h1 - 1, true);
    b.box(x0 + w - 4, h1, z0, 4, 1, 1, W2); // terrace step marker
    if (!o.noWindows) windows(b, x0, z0, w, d, 2, WIN, { skipDoor: true });
    b.decal('pz', z0 + d - 1, x0 + 1, h1 + 2, 2, 2, WIN);
  } else {
    block(b, x0, z0, w, d, 0, h);
    if (!o.noWindows) windows(b, x0, z0, w, d, Math.min(3, h - 4), WIN, { skipDoor: o.door !== false, h: 2 });
    if (h >= 6) b.box(x0 + 1, h + 1, z0 + 1, 3, 2, 3, W2); // rooftop room
  }
  if (o.door !== false) frontDoor(b, x0, z0, w, d, 0, Math.min(4, h - 2), DOORC, 2, W2);
  return h + 1;
}

function cap(b: VoxelBuilder, cx: number, y: number, cz: number, r: number, tintBand = true): number {
  // faith-colour band at the dome base, then cream dome with a golden tip
  if (tintBand) b.box(cx - r, y, cz - r, 2 * r, 1, 2 * r, TOP, 0.85);
  const t = dome(b, cx, y + (tintBand ? 1 : 0), cz, r, TOP, 0);
  b.box(cx, t, cz, 1, 2, 1, GOLD);
  return t + 2;
}

export const adobe: Kit = {
  style: 'adobe', wall: W, trim: W2, roof: ROOFC, dark: BEAMC, wood: BEAMC,
  hall,
  tower(b, cx, cz, half, y0, h, o = {}) {
    const s = half * 2;
    const h1 = Math.ceil(h * 0.65);
    block(b, cx - half, cz - half, s, s, y0, h1);
    block(b, cx - half + 1, cz - half + 1, s - 2, s - 2, y0 + h1 + 1, h - h1 - 1, false);
    b.decal('pz', cz + half, cx - 1, y0 + 2, 2, 3, DOORC);
    let top = y0 + h + 1;
    if (o.flag) top = flag(b, cx, top, cz, 4);
    return top;
  },
  ring(b, x0, z0, w, d, h, gap = 4) {
    const gx = x0 + Math.floor((w - gap) / 2);
    b.box(x0, 0, z0, w, h, 2, W);
    b.box(x0, 0, z0 + 2, 2, h, d - 2, W);
    b.box(x0 + w - 2, 0, z0 + 2, 2, h, d - 2, W);
    b.box(x0 + 2, 0, z0 + d - 2, gx - x0 - 2, h, 2, W);
    b.box(gx + gap, 0, z0 + d - 2, x0 + w - 2 - gx - gap, h, 2, W);
    b.box(gx - 1, 0, z0 + d - 2, 1, h + 2, 2, W2);
    b.box(gx + gap, 0, z0 + d - 2, 1, h + 2, 2, W2);
    b.box(x0, h, z0, w, 1, 1, TOP);
    b.box(x0, h, z0 + d - 1, w, 1, 1, TOP);
    b.box(x0, h, z0 + 1, 1, 1, d - 2, TOP);
    b.box(x0 + w - 1, h, z0 + 1, 1, 1, d - 2, TOP);
  },
  finial(b, cx, cz, y, s) {
    return cap(b, cx, y, cz, 1 + s);
  },
  temple(b, level) {
    const bw = [7, 9, 11, 13][level], bh = [5, 6, 7, 8][level];
    const x0 = -Math.floor(bw / 2), z0 = -Math.floor(bw / 2);
    b.box(x0 - 1, 0, z0 - 1, bw + 2, 1, bw + 2, W2);
    block(b, x0, z0, bw, bw, 1, bh, level >= 1);
    b.decal('pz', z0 + bw, -1, 1, 3, 4, DOORC);
    b.decal('pz', z0 + bw, -1, 5, 3, 1, GOLD);
    if (level >= 1) windows(b, x0, z0, bw, bw, 3, WIN, { skipDoor: true });
    const r = [3, 4, 5, 6][level];
    cap(b, 0, bh + 2, 0, r);
    if (level >= 1) {
      // minarets
      const m = (cx: number, cz: number, hh: number) => {
        b.box(cx - 1, 1, cz - 1, 2, hh, 2, TOP);
        b.box(cx - 1, hh - 1, cz - 1, 2, 1, 2, ROOFC, 0.85);
        dome(b, cx, 1 + hh, cz, 1, TOP);
        b.box(cx, 1 + hh + 1, cz, 1, 2, 1, GOLD);
      };
      const e = Math.floor(bw / 2) + 1;
      m(-e, -e, 9 + level * 2);
      if (level >= 2) m(e - 1, -e, 9 + level * 2);
      if (level >= 3) { m(-e, e - 1, 9 + level * 2); m(e - 1, e - 1, 9 + level * 2); }
    }
    void hip;
  },
};
