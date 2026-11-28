// Tiny pixel canvas: a w*h grid of packed 0xAARRGGBB colours drawn at native resolution.
// Everything procedural (portraits, heraldry, symbols) draws into a Grid and is exported once as a data URL.

export type RGB = [number, number, number];

export function mulberry32(seed: number): () => number {
  let a = (seed | 0) ^ 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const rgb = (c: number): RGB => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
export const pack = (r: number, g: number, b: number): number =>
  (Math.max(0, Math.min(255, Math.round(r))) << 16) | (Math.max(0, Math.min(255, Math.round(g))) << 8) | Math.max(0, Math.min(255, Math.round(b)));
export function mix(a: number, b: number, t: number): number {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  return pack(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}
export const shade = (c: number, f: number): number => (f < 0 ? mix(c, 0x000000, -f) : mix(c, 0xffffff, f));
export function lum(c: number): number {
  const [r, g, b] = rgb(c);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
export function desat(c: number, amount: number): number {
  const [r, g, b] = rgb(c);
  const l = 0.3 * r + 0.59 * g + 0.11 * b;
  return pack(r + (l - r) * amount, g + (l - g) * amount, b + (l - b) * amount);
}

export class Grid {
  readonly data: Int32Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Int32Array(w * h).fill(-1);
  }
  get(x: number, y: number): number {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return -1;
    return this.data[y * this.w + x];
  }
  px(x: number, y: number, c: number): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.data[y * this.w + x] = c;
  }
  /** Paint only where nothing is drawn yet. */
  under(x: number, y: number, c: number): void {
    if (this.get(x, y) === -1) this.px(x, y, c);
  }
  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c);
  }
  hline(x0: number, x1: number, y: number, c: number): void {
    for (let x = x0; x <= x1; x++) this.px(x, y, c);
  }
  vline(x: number, y0: number, y1: number, c: number): void {
    for (let y = y0; y <= y1; y++) this.px(x, y, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: number): void {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let n = 0; n < 512; n++) {
      this.px(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  /** Filled ellipse centred on (cx, cy) (pixel-centre coordinates, may be fractional). */
  disc(cx: number, cy: number, rx: number, ry: number, c: number): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.px(x, y, c);
      }
  }
  ring(cx: number, cy: number, r: number, th: number, c: number): void {
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= r && d > r - th) this.px(x, y, c);
      }
  }
  /** Stamp a string bitmap: '#' = c, 'o' = c2, anything else transparent. */
  stamp(rows: string[], x: number, y: number, c: number, c2 = c): void {
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i < rows[j].length; i++) {
        const ch = rows[j][i];
        if (ch === '#') this.px(x + i, y + j, c);
        else if (ch === 'o') this.px(x + i, y + j, c2);
      }
  }
  /** Add a 1px outline around all drawn pixels (4-neighbourhood) in colour c. */
  outline(c: number): void {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.data[y * this.w + x] !== -1) continue;
        if (this.get(x - 1, y) !== -1 || this.get(x + 1, y) !== -1 || this.get(x, y - 1) !== -1 || this.get(x, y + 1) !== -1)
          add.push(y * this.w + x);
      }
    for (const i of add) this.data[i] = c;
  }
  /** Copy of the drawn pixels as a mask grid filled with one colour. */
  maskOf(c: number): Grid {
    const g = new Grid(this.w, this.h);
    for (let i = 0; i < this.data.length; i++) if (this.data[i] !== -1) g.data[i] = c;
    return g;
  }
  blit(src: Grid, ox: number, oy: number): void {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const v = src.data[y * src.w + x];
        if (v !== -1) this.px(ox + x, oy + y, v);
      }
  }
  map(fn: (c: number, x: number, y: number) => number): void {
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const v = this.data[y * this.w + x];
        if (v !== -1) this.data[y * this.w + x] = fn(v, x, y);
      }
  }
  toCanvas(): HTMLCanvasElement {
    const cv = document.createElement('canvas');
    cv.width = this.w;
    cv.height = this.h;
    const g = cv.getContext('2d')!;
    const img = g.createImageData(this.w, this.h);
    for (let i = 0; i < this.data.length; i++) {
      const v = this.data[i];
      if (v === -1) continue;
      img.data[i * 4] = (v >> 16) & 255;
      img.data[i * 4 + 1] = (v >> 8) & 255;
      img.data[i * 4 + 2] = v & 255;
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return cv;
  }
  toUrl(): string {
    return this.toCanvas().toDataURL('image/png');
  }
}

const urlCache = new Map<string, string>();
/** Memoise a generated data URL by key (bounded). */
export function cached(key: string, make: () => string): string {
  let v = urlCache.get(key);
  if (v === undefined) {
    if (urlCache.size > 1500) urlCache.clear();
    v = make();
    urlCache.set(key, v);
  }
  return v;
}
