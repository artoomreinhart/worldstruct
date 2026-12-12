// Articulated close-up animals. The torso origin is the underside of the belly,
// the head hinges at the shoulder and the leg meshes pivot down from the hip.
import type { Gen } from './kit';
import { hexRGB, toLin } from '../palette';

function shape(length: number, height: number, width: number, leg: number, girth: number, dark: number,
  colors: number[], scale: number, browse: number) {
  return { length, height, width, leg, girth, dark, coats: colors.map(c => toLin(hexRGB(c))), scale, browse };
}

// Herd species 0–5, then predator species 0–2. Colour variations share a mesh.
export const ANIMALS = [
  shape(6, 3, 3, 4, 1, 0x62391e, [0xc27a39, 0x965128, 0xd08f4a], 0.65, 1.33), // deer
  shape(6, 4, 4, 2, 1, 0x473633, [0xfff7dd, 0x716566, 0xeee8da], 0.63, 0.72), // sheep
  shape(8, 4, 4, 3, 1, 0x40231a, [0x845037, 0x69392a, 0x90543a], 0.76, 0.53), // bison
  shape(7, 4, 3, 4, 1, 0x331e19, [0x9e532c, 0xefe7d4, 0x49332c], 0.72, 1.28), // horse
  shape(7, 3, 3, 5, 1, 0x895229, [0xd6a05b, 0xe1b672, 0xc9864d], 0.73, 1.32), // camel
  shape(8, 5, 5, 3, 2, 0x503527, [0x895a41, 0x704939, 0x9a7054], 0.85, 0.14), // mammoth
  shape(6, 3, 3, 3, 1, 0x414558, [0x818595, 0x565d6e, 0xadb4bc], 0.58, 0.54), // wolf
  shape(7, 5, 4, 2, 2, 0x35221c, [0x76472e, 0x422c23, 0x966442], 0.77, 0.43), // bear
  shape(7, 3, 3, 3, 1, 0x3e241c, [0xe99232, 0xffdfaf, 0xc77222], 0.68, 0.51), // cat
];

const FUR = 0xffffff, CREAM = 0xffebc8, NOSE = 0x241c20, HORN = 0xffe7b0;

export const wildBody: Gen = (b, { variant: i }) => {
  const { length: l, width: w, height: h, dark } = ANIMALS[i];
  const x = -Math.floor(l / 2), z = -Math.floor(w / 2);
  b.box(x, 0, z, i === 2 ? 4 : l, h, w, FUR, 1);
  if (i === 1) {
    b.box(x + 1, h, z, l - 2, 1, w, FUR, 1);
    b.box(x - 1, 1, 0, 1, 2, 1, CREAM);
  } else if (i === 2 || i === 5 || i === 7) {
    if (i !== 2) b.box(x + 2, h, z, l - 3, 1, w, dark, 0.45);
    if (i === 2) {
      b.box(0, 0, z, 4, h + 1, w, dark, 0.26);
      b.box(1, h + 1, z + 1, 2, 1, 2, dark, 0.44);
    }
    b.box(x - 1, 1, 0, 1, 2, 1, dark);
  } else {
    for (const side of [-1, 1] as const) {
      const face = side < 0 ? 'nz' : 'pz';
      const plane = side < 0 ? z : z + w;
      if (i !== 3) b.decal(face, plane, x + 1, 0, l - 2, 1, CREAM, 0.18);
      if (i === 0) {
        b.decal(face, plane, x, 1, 1, 2, CREAM);
        b.decal(face, plane, x + 2, 2, 1, 1, CREAM);
      }
      if (i === 8) for (let k = 1; k < 6; k += 2) b.decal(face, plane, x + k, 1, 1, k === 3 ? 1 : 2, dark);
    }
    if (i === 4) b.box(-2, h, z, 3, 2, w, FUR, 1);
    if (i === 6) b.box(x + 1, h, 0, l - 2, 1, 1, dark);
    if (i === 8) {
      b.box(x - 3, 2, 0, 3, 1, 1, FUR, 1);
      b.box(x - 3, 3, 0, 1, 2, 1, dark);
    } else if (i === 6) {
      b.box(x - 2, 2, 0, 2, 1, 1, dark);
      b.box(x - 3, 3, 0, 2, 1, 1, CREAM);
    } else if (i === 0) b.box(x - 1, 2, 0, 1, 2, 1, CREAM);
    else b.box(x - 1, -1, 0, 1, h + 1, 1, dark);
  }
};

export const wildHead: Gen = (b, { variant: i }) => {
  const { dark } = ANIMALS[i];
  const tall = i === 0 || i === 3 || i === 4;
  const y = tall ? 2 : -1;
  const face = i === 1 || i === 2 ? dark : FUR;
  const tint = face === dark ? 0.1 : 1;
  if (tall) {
    b.box(0, -1, -1, 2, 3, 3, FUR, 1);
    b.decal('px', 2, 0, 0, 1, 2, CREAM);
    if (i === 3) b.box(-1, 0, 0, 1, 4, 1, dark);
  }
  b.box(0, y, -1, 3, 3, 3, face, tint);
  for (const z of [-1, 1]) {
    b.box(0, y + 3, z, 1, i === 6 ? 2 : 1, 1, dark, 0.2);
    b.decal(z < 0 ? 'nz' : 'pz', z < 0 ? -1 : 2, 2, y + 1, 1, 1, NOSE);
    if (i === 0) {
      b.box(1, y + 3, z, 1, 2, 1, HORN);
      b.box(1, y + 4, z * 2, 1, 3, 1, HORN);
      b.box(2, y + 5, z * 2, 1, 1, 1, HORN);
    } else if (i === 2) {
      b.box(1, y + 2, z * 2, 1, 2, 1, HORN);
    } else if (i === 5) {
      b.box(0, y, z * 2, 2, 3, 1, dark, 0.4);
      b.box(2, y - 1, z, 3, 1, 1, HORN);
      b.box(5, y, z, 1, 1, 1, HORN);
    }
  }
  if (i === 5) {
    b.box(3, y - 3, 0, 1, 5, 1, FUR, 1);
    b.box(4, y - 3, 0, 1, 1, 1, dark);
  } else {
    b.box(3, y, 0, 1, 2, 1, CREAM, 0.14);
    b.box(4, y + 1, 0, 1, 1, 1, NOSE);
  }
};

export const wildLeg: Gen = (b, { variant: i }) => {
  const { girth: g, leg, dark } = ANIMALS[i];
  b.box(0, -leg + 1, 0, g, leg, g, dark, 0.4);
  b.box(0, -leg, 0, g, 1, g, NOSE, 0.16);
};

// The whole group takes only a few pixels at continental scale.
export const wildDistant: Gen = (b, { variant: i }) => {
  const { height: h, dark } = ANIMALS[i];
  for (const z of i < 6 ? [-4, 2] : [-1]) {
    const x = z > 0 ? -2 : -5;
    b.box(x, 0, z, 6, h, 3, FUR, 1);
    b.box(x + 5, h - 1, z, 2, 2, 2, dark);
  }
};
