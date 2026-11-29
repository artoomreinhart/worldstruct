// A minimal Mapbox Vector Tile reader (the protobuf format OpenStreetMap vector tiles are served in).

export type MvtValue = string | number | boolean;

export interface MvtFeature {
  /** 1 = points, 2 = lines, 3 = polygons. */
  type: number;
  props: Record<string, MvtValue>;
  /** One flat [x0, y0, x1, y1, ...] array per line / ring (or per point), in tile units 0..extent. */
  parts: number[][];
}

export interface MvtLayer {
  name: string;
  extent: number;
  features: MvtFeature[];
}

class Reader {
  pos: number;
  constructor(readonly buf: Uint8Array, start = 0, readonly end = buf.length) {
    this.pos = start;
  }
  varint(): number {
    let result = 0;
    let mul = 1;
    for (;;) {
      const b = this.buf[this.pos++];
      result += (b & 0x7f) * mul;
      if (b < 0x80 || this.pos > this.end) return result;
      mul *= 128;
    }
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.varint();
    else if (wire === 5) this.pos += 4;
    else throw new Error('Bad vector tile');
  }
  /** A length-delimited field as a sub-reader; advances past it. */
  sub(): Reader {
    const len = this.varint();
    const r = new Reader(this.buf, this.pos, this.pos + len);
    this.pos += len;
    return r;
  }
  text(): string {
    const s = this.sub();
    return utf8.decode(s.buf.subarray(s.pos, s.end));
  }
}

const utf8 = new TextDecoder();
const zigzag = (n: number): number => (n % 2 === 1 ? -(n + 1) / 2 : n / 2);

function readValue(r: Reader): MvtValue {
  let v: MvtValue = '';
  const dv = new DataView(r.buf.buffer, r.buf.byteOffset, r.buf.byteLength);
  while (r.pos < r.end) {
    const tag = r.varint();
    const field = tag >> 3;
    if (field === 1) v = r.text();
    else if (field === 2) {
      v = dv.getFloat32(r.pos, true);
      r.pos += 4;
    } else if (field === 3) {
      v = dv.getFloat64(r.pos, true);
      r.pos += 8;
    } else if (field === 4 || field === 5) v = r.varint();
    else if (field === 6) v = zigzag(r.varint());
    else if (field === 7) v = r.varint() !== 0;
    else r.skip(tag & 7);
  }
  return v;
}

function readGeometry(cmds: number[], type: number): number[][] {
  const parts: number[][] = [];
  let x = 0;
  let y = 0;
  let cur: number[] | null = null;
  for (let i = 0; i < cmds.length; ) {
    const cmd = cmds[i] & 7;
    const count = cmds[i] >> 3;
    i++;
    if (cmd === 1) {
      for (let k = 0; k < count && i + 1 < cmds.length; k++) {
        x += zigzag(cmds[i++]);
        y += zigzag(cmds[i++]);
        cur = [x, y];
        parts.push(cur);
      }
    } else if (cmd === 2) {
      for (let k = 0; k < count && i + 1 < cmds.length; k++) {
        x += zigzag(cmds[i++]);
        y += zigzag(cmds[i++]);
        if (cur && type !== 1) cur.push(x, y);
      }
    } else if (cmd !== 7) break;
  }
  return parts;
}

/** Decode the named layers of a vector tile (all layers when `want` is omitted). */
export function decodeMvt(bytes: Uint8Array, want?: ReadonlySet<string>): Map<string, MvtLayer> {
  const out = new Map<string, MvtLayer>();
  const tile = new Reader(bytes);
  while (tile.pos < tile.end) {
    const tag = tile.varint();
    if (tag >> 3 !== 3 || (tag & 7) !== 2) {
      tile.skip(tag & 7);
      continue;
    }
    const layer = tile.sub();
    // first pass: the layer's name, extent and string tables; remember where the features are
    let name = '';
    let extent = 4096;
    const keys: string[] = [];
    const values: MvtValue[] = [];
    const feats: Reader[] = [];
    while (layer.pos < layer.end) {
      const t = layer.varint();
      const field = t >> 3;
      if (field === 1) name = layer.text();
      else if (field === 2) feats.push(layer.sub());
      else if (field === 3) keys.push(layer.text());
      else if (field === 4) values.push(readValue(layer.sub()));
      else if (field === 5) extent = layer.varint();
      else layer.skip(t & 7);
    }
    if (want && !want.has(name)) continue;
    const features: MvtFeature[] = [];
    for (const f of feats) {
      let type = 0;
      const props: Record<string, MvtValue> = {};
      let cmds: number[] = [];
      while (f.pos < f.end) {
        const t = f.varint();
        const field = t >> 3;
        if (field === 2 && (t & 7) === 2) {
          const s = f.sub();
          while (s.pos < s.end) {
            const k = s.varint();
            const v = s.varint();
            if (k < keys.length && v < values.length) props[keys[k]] = values[v];
          }
        } else if (field === 3) type = f.varint();
        else if (field === 4 && (t & 7) === 2) {
          const s = f.sub();
          cmds = [];
          while (s.pos < s.end) cmds.push(s.varint());
        } else f.skip(t & 7);
      }
      if (type >= 1 && type <= 3) features.push({ type, props, parts: readGeometry(cmds, type) });
    }
    const prev = out.get(name);
    if (prev) prev.features.push(...features);
    else out.set(name, { name, extent, features });
  }
  return out;
}
