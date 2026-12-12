import type { Gen } from '../kit';
import { gable } from '../shapes';
import { block, door, fins, onFace, panes, ribbon } from './buildingsKit';

// The two compact city forms share a kit of balconies and corner cores. The older
// houses in each set stay in the mix, so big cities have both blocks and individual homes.
const MATERIALS = [
  // outer wall, glazing, cornice, accent, evening windows
  [0xbb6448, 0x36435b, 0xe3bd90, 0x57484b, 0xffbd56],
  [0xe6d6bc, 0x405674, 0xf9ecd4, 0x985848, 0xffd490],
  [0x658a9c, 0x234461, 0xd4e4eb, 0x66b8cb, 0x84effc],
  [0xd3ebe7, 0x225669, 0xf6ffef, 0x0fb9a7, 0x85ffe7],
  [0x434065, 0x292443, 0xb3abdb, 0xa555e3, 0x5eeeff],
];

export const terrace: Gen = (b, { age = 1, variant, level }) => {
  const [wall, glass, trim, accent, light] = MATERIALS[age - 1];
  const corner = variant === 3;
  const w = corner ? 9 : 12;
  const d = corner ? 11 : 8;
  const x = corner ? -5 : -6;
  const z = 4 - d;
  const rows = level + (age > 1 ? 2 : 1);
  const height = rows * 4 + 2;
  const r = block(b, x, 0, z, w, height, d, wall);
  panes(b, r, 2, rows, 4, glass, { gap: 3, w: age > 2 ? 2.25 : 1.5, lit: light, share: 0.24 });
  door(b, r, glass, 2, 3);
  b.box(-2, 0, 4, 4, 1, 2, trim);
  if (age === 1) {
    // Brick walk-up, pale string courses and paired flues.
    for (let i = 1; i <= rows; i++) ribbon(b, r, i * 4 + 0.3, 0.55, trim);
    const roof = gable(b, x - 1, height, z - 1, w + 2, d + 2, 0x505769, { ridgeX: !corner, ridgeCol: accent, tint: 0.18 });
    b.smokeAt(-3, roof + 2, -2);
    for (const px of [-4, 2]) {
      b.box(px, height, -3, 2, roof - height + 1, 2, wall);
      b.box(px, roof + 1, -3, 2, 1, 2, accent);
    }
  } else {
    b.box(x - 1, height, z - 1, w + 2, 1, d + 2, trim);
    if (age === 2) {
      // Rooftop plant room and projecting balconies.
      b.box(x + 1, height + 1, z + 1, 4, 3, 4, accent);
      b.box(x + 1, height + 4, z + 1, 4, 1, 4, trim);
      for (let i = 1; i < rows; i++) {
        b.box(x, i * 4, 4, w, 1, 2, trim);
        b.box(x, i * 4 + 1, 5, w, 1, 1, accent, 0.35);
      }
    } else {
      // A glazed lift core and one planted roof terrace.
      const core = block(b, x + w - 2, 0, z + 1, 4, height + age, 4, glass);
      ribbon(b, core, height + age - 1, 1, light);
      fins(b, core, 0, height + age - 1, accent, 2, 0.35, 0, 0.75);
      b.box(x + 1, height + 1, z + 1, 4, 1, d - 2, 0x629564);
      b.box(x + 2, height + 2, z + 2, 2, 2, 3, 0x85c366);
      if (age === 3) {
        b.box(x, height + 3, z, 4, 1, 3, glass);
        b.box(x, height + 1, z + 2, 1, 2, 1, trim);
        b.box(x + 3, height + 1, z + 2, 1, 2, 1, trim);
      } else if (age === 4) {
        for (let i = 1; i <= rows; i += 2) {
          b.box(x - 1, i * 4, z - 1, w + 2, 1, 1, accent);
          b.box(x - 1, i * 4, z, 1, 1, d, accent);
          b.box(x - 1, i * 4, 4, w + 2, 1, 1, light);
        }
      } else {
        b.box(x, height + 1, z + 2, 1, 6, 2, accent);
        b.box(x + 1, height + 6, z + 2, w, 1, 2, light);
        b.box(x + w, height + 5, z + 2, 1, 4, 1, trim);
        onFace(b, r, 'pz', 0.25, 1, 0.6, height - 1, light);
      }
    }
  }
  b.box(-2, 4, 4, 4, 1, 2, accent, 0.82);
  if (corner) {
    b.box(-7, 0, -4, 2, Math.max(3, height - 4), 6, accent, 0.35);
    b.box(-7, height - 4, -4, 2, 1, 6, trim);
  }
};
