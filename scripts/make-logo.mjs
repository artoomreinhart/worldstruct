// Draws the Worldstruct logo as true pixel art and writes it to assets/:
//   icon.svg / icon.png   the emblem (floating voxel world), 64x64 art pixels
//   logo.svg / logo.png   emblem stacked over the wordmark, transparent background
// Run with: node scripts/make-logo.mjs

import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const OUTLINE = '#0b0d14';

// ---- canvas ----------------------------------------------------------------
function canvas(w, h) {
  const px = new Array(w * h).fill(null);
  const c = {
    w,
    h,
    get: (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? px[y * w + x] : null),
    set(x, y, col) {
      if (x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = col;
    },
    rect(x, y, rw, rh, col) {
      for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) c.set(x + i, y + j, col);
    },
    /** Paint rows of characters through a character -> colour map ('.' is transparent). */
    stamp(x, y, rows, map) {
      rows.forEach((row, j) => [...row].forEach((ch, i) => map[ch] && c.set(x + i, y + j, map[ch])));
    },
    /** One-pixel dark rim around everything drawn so far. */
    outline(col = OUTLINE) {
      const rim = [];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (!c.get(x, y) && (c.get(x - 1, y) || c.get(x + 1, y) || c.get(x, y - 1) || c.get(x, y + 1)))
            rim.push([x, y]);
      for (const [x, y] of rim) c.set(x, y, col);
    },
    blit(src, x, y) {
      for (let j = 0; j < src.h; j++)
        for (let i = 0; i < src.w; i++) if (src.get(i, j)) c.set(x + i, y + j, src.get(i, j));
    },
  };
  return c;
}

// ---- emblem ----------------------------------------------------------------
const MAT = {
  grass: { top: '#74b04c', hi: '#92c862', left: '#8a6641', right: '#684a2f', lip: ['#5c9440', '#467a33'] },
  meadow: { top: '#69a647', hi: '#80bb55', left: '#8a6641', right: '#684a2f', lip: ['#538a3a', '#3f702e'] },
  sand: { top: '#e6d79d', hi: '#f3e8b8', left: '#cfaa68', right: '#ae8a52' },
  water: { top: '#3f8fbf', hi: '#6fc0e0', left: '#3279a8', right: '#276089' },
  earth: { top: '#7f5d3c', hi: '#7f5d3c', left: '#714f33', right: '#573d27' },
  deep: { top: '#634529', hi: '#634529', left: '#573d27', right: '#432f1f' },
  rock: { top: '#999792', hi: '#b5b3ac', left: '#7f7f7d', right: '#5b5b5d' },
  snow: { top: '#f4f8fb', hi: '#ffffff', left: '#dde8f1', right: '#aec4d8' },
};

// 2:1 isometric block: a 12x6 diamond on top of two 6px-wide faces.
const HALF = 6;
const LEVEL = 4;
const TOP_ROWS = [4, 8, 12, 12, 8, 4];

function block(c, sx, sy, mat, capped) {
  const m = MAT[mat];
  for (let x = -HALF; x < HALF; x++) {
    const dist = Math.abs(x + 0.5);
    const bottom = dist < 2 ? 5 : dist < 4 ? 4 : 3;
    for (let k = 1; k <= LEVEL; k++) {
      let col = x < 0 ? m.left : m.right;
      if (capped && m.lip && (k === 1 || (k === 2 && (x + 12) % 4 === 1))) col = m.lip[x < 0 ? 0 : 1];
      c.set(sx + x, sy + bottom + k, col);
    }
  }
  TOP_ROWS.forEach((rw, r) => c.rect(sx - rw / 2, sy + r, rw, 1, m.top));
  // light catching the back edges
  c.rect(sx - 2, sy, 4, 1, m.hi);
}

/** A four-sided pyramid standing on a tile's top diamond, snow on the upper `snow` rows. */
function peak(c, sx, sy, rise, snow) {
  const apex = sy + 3 - rise;
  for (let x = -HALF; x < HALF; x++) {
    const dist = Math.abs(x + 0.5);
    const from = Math.round(apex + (rise * (dist - 0.5)) / (HALF - 0.5));
    const to = sy + (dist < 2 ? 5 : dist < 4 ? 4 : 3);
    for (let y = from; y <= to; y++) {
      const white = y - apex < snow + ((x + 12) % 3 === 0 ? 2 : 0);
      const m = white ? MAT.snow : MAT.rock;
      c.set(sx + x, y, x < 0 ? (white ? m.top : m.hi) : m.right);
    }
  }
}

function emblem() {
  const c = canvas(64, 64);
  const ox = 32;
  const oy = 18;
  const at = (gx, gy, z) => [ox + (gx - gy) * HALF, oy + ((gx + gy) * HALF) / 2 - z * LEVEL];

  // surface height and material per tile; gx runs down-right, gy down-left
  const height = [
    [2, 1, 0, 0, 0],
    [1, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
  ]; // height[gy][gx]
  const top = [
    ['rock', 'rock', 'meadow', 'meadow', 'grass'],
    ['rock', 'meadow', 'meadow', 'grass', 'sand'],
    ['meadow', 'grass', 'grass', 'sand', 'water'],
    ['grass', 'meadow', 'grass', 'sand', 'water'],
    ['meadow', 'grass', 'grass', 'grass', 'sand'],
  ];
  // how many blocks of ground hang below sea level, tapering to a floating-island point
  const depth = [
    [1, 1, 1, 1, 0],
    [1, 2, 2, 1, 1],
    [1, 2, 3, 3, 1],
    [1, 1, 3, 4, 1],
    [0, 1, 1, 1, 0],
  ];

  const tiles = [];
  for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 5; gx++) tiles.push([gx, gy]);
  tiles.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));

  for (const [gx, gy] of tiles) {
    const h = height[gy][gx];
    for (let z = -depth[gy][gx]; z <= h; z++) {
      let mat;
      if (z === h) mat = top[gy][gx];
      else if (z >= 0) mat = 'rock';
      else mat = z < -2 ? 'deep' : 'earth';
      block(c, ...at(gx, gy, z), mat, z === h);
    }
  }

  // peaks, back to front
  peak(c, ...at(0, 0, 2), 11, 6);
  peak(c, ...at(1, 0, 1), 8, 3);
  peak(c, ...at(0, 1, 1), 7, 3);

  // waterfall spilling off the eastern edge
  const [wx, wy] = at(4, 2, 0);
  for (let x = 1; x < 5; x++) {
    const start = wy + (x < 2 ? 6 : x < 4 ? 5 : 4);
    const len = [0, 13, 17, 15, 11][x];
    for (let k = 0; k < len; k++) {
      const foam = (k + x * 3) % 7 < 2;
      c.set(wx + x, start + k, k >= len - 2 ? '#d8f3ff' : foam ? '#9bdcf2' : '#4ea6d2');
    }
  }
  const [rx, ry] = at(4, 3, 0);
  c.rect(rx - 1, ry + 2, 3, 1, '#9bdcf2');
  c.rect(wx - 2, wy + 3, 3, 1, '#9bdcf2');

  // pines
  const pine = (gx, gy, z) => {
    const [x, y] = at(gx, gy, z);
    c.stamp(
      x - 3,
      y - 5,
      ['..al..', '..al..', '.aald.', '.aadd.', 'aaaldd', 'aaaddd', '..tt..', '..tt..'],
      { a: '#3f8538', l: '#5aa64a', d: '#285a2c', t: '#4a3422' },
    );
  };
  pine(3, 0, 0);
  pine(0, 2, 0);
  pine(0, 3, 0);

  // keep with a realm banner, rimmed so it stands clear of the mountain
  const [kx, ky] = at(2, 3, 0);
  const keep = canvas(13, 12);
  keep.stamp(
    1,
    1,
    [
      '.c.c.c.d.d.',
      '.ccccccddd.',
      '..cccccdd..',
      '..cccccdd..',
      '..cccccwd..',
      '..cccccwd..',
      '..cccccdd..',
      '..ccookdd..',
      '..ccookdd..',
      '....ook....',
    ],
    { p: '#3a2a1c', R: '#e0604f', r: '#a83a30', c: '#ebe4cf', d: '#a39c8b', w: '#2f3750', o: '#4a3422', k: '#33231a' },
  );
  keep.outline('#2a2320');
  c.blit(keep, kx - 6, ky - 10);
  c.stamp(kx, ky - 13, ['pRRRR', 'pRRRr', 'pRrr.', 'p....'], { p: '#3a2a1c', R: '#e0604f', r: '#a83a30' });

  // cottage beside it
  const [hx, hy] = at(3, 4, 0);
  c.stamp(
    hx - 4,
    hy - 3,
    ['...RR...', '..RRrr..', '.RRRrrr.', 'RRRRrrrr', '.wwwsss.', '.wowsys.', '.wowsss.'],
    { R: '#d9723f', r: '#a84f2a', w: '#ebe4cf', s: '#b8ae94', o: '#4a3422', y: '#ffd36b' },
  );

  c.outline();

  // divine spark: the player's hand on the world
  const star = (x, y, r) => {
    for (let i = 1; i <= r; i++)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) c.set(x + dx * i, y + dy * i, i === r ? '#e8c170' : '#ffe9a8');
    if (r > 2) for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) c.set(x + dx, y + dy, '#e8c170');
    c.set(x, y, '#ffffff');
  };
  star(53, 10, 5);
  star(46, 4, 2);
  star(11, 16, 2);

  return c;
}

// ---- wordmark --------------------------------------------------------------
const GLYPHS = {
  W: ['##...##', '##...##', '##...##', '##...##', '##.#.##', '##.#.##', '#######', '###.###', '##...##'],
  O: ['.#####.', '#######', '##...##', '##...##', '##...##', '##...##', '##...##', '#######', '.#####.'],
  R: ['######.', '#######', '##...##', '##...##', '#######', '######.', '##.##..', '##..##.', '##...##'],
  L: ['##....', '##....', '##....', '##....', '##....', '##....', '##....', '######', '######'],
  D: ['#####..', '######.', '##..###', '##...##', '##...##', '##...##', '##..###', '######.', '#####..'],
  S: ['.######', '#######', '##.....', '###....', '.#####.', '....###', '.....##', '#######', '######.'],
  T: ['########', '########', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...', '...##...'],
  U: ['##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '#######', '.#####.'],
  C: ['.#####.', '#######', '##...##', '##.....', '##.....', '##.....', '##...##', '#######', '.#####.'],
};
// face colour per glyph row, light from above
const FACE = ['#fff6d0', '#ffe9a8', '#ffe29a', '#f4d283', '#f4d283', '#e8c170', '#e8c170', '#dcae5c', '#d4a24e'];
const EXTRUDE = ['#80511f', '#5a3614'];

function wordmark(text) {
  const GAP = 2;
  const width = [...text].reduce((n, ch) => n + GLYPHS[ch][0].length + GAP, -GAP);
  const c = canvas(width + 2, FACE.length + EXTRUDE.length + 2);
  const paint = (dy, colourAt) => {
    let x = 1;
    for (const ch of text) {
      const rows = GLYPHS[ch];
      rows.forEach((row, j) => [...row].forEach((p, i) => p === '#' && c.set(x + i, 1 + j + dy, colourAt(j))));
      x += rows[0].length + GAP;
    }
  };
  for (let d = EXTRUDE.length; d > 0; d--) paint(d, () => EXTRUDE[d - 1]);
  paint(0, (j) => FACE[j]);
  c.outline();
  return c;
}

// ---- output ----------------------------------------------------------------
function toSvg(c, title) {
  const paths = new Map();
  for (let y = 0; y < c.h; y++) {
    for (let x = 0; x < c.w; ) {
      const col = c.get(x, y);
      let n = 1;
      while (x + n < c.w && c.get(x + n, y) === col) n++;
      if (col) paths.set(col, (paths.get(col) ?? '') + `M${x} ${y}h${n}v1h-${n}z`);
      x += n;
    }
  }
  const body = [...paths].map(([col, d]) => `  <path fill="${col}" d="${d}"/>`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${c.w} ${c.h}" width="${c.w * 4}" height="${c.h * 4}" shape-rendering="crispEdges">
  <title>${title}</title>
${body}
</svg>
`;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let v = n;
  for (let k = 0; k < 8; k++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
  return v >>> 0;
});

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let crc = 0xffffffff;
  for (const b of body) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}

/** Nearest-neighbour upscaled RGBA PNG. */
function toPng(c, scale) {
  const w = c.w * scale;
  const h = c.h * scale;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const col = c.get((x / scale) | 0, (y / scale) | 0);
      if (!col) continue;
      const at = y * (w * 4 + 1) + 1 + x * 4;
      raw.writeUInt32BE(((parseInt(col.slice(1), 16) << 8) | 255) >>> 0, at);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const icon = emblem();
const word = wordmark('WORLDSTRUCT');
const logo = canvas(word.w + 4, icon.h + word.h + 3);
logo.blit(icon, Math.floor((logo.w - icon.w) / 2), 0);
logo.blit(word, 2, icon.h + 1);

const assets = (name) => fileURLToPath(new URL(`../assets/${name}`, import.meta.url));
for (const [name, art, scale] of [['icon', icon, 8], ['logo', logo, 10]]) {
  writeFileSync(assets(`${name}.svg`), toSvg(art, 'Worldstruct'));
  writeFileSync(assets(`${name}.png`), toPng(art, scale));
  console.log(`assets/${name}.svg, assets/${name}.png (${art.w * scale}x${art.h * scale})`);
}
