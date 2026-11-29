// Reader for Minecraft Java worlds (the Anvil region format, 1.18+), enough to get every block of a
// world that Arnis generated: region file -> chunks -> sections -> palette + packed block indices.

async function inflate(bytes: Uint8Array, format: 'deflate' | 'gzip'): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** One 16x16x16 section of a chunk. */
export interface AnvilSection {
  /** Section index: its blocks span Y = y*16 .. y*16+15. */
  y: number;
  /** Block names without the "minecraft:" prefix; slabs and stairs carry their shape, e.g. "oak_stairs[facing=east,half=bottom]". */
  palette: string[];
  /** Palette index of each block, in y, z, x order (index = (y*16 + z)*16 + x); null when the whole section is palette[0]. */
  blocks: Uint16Array | null;
}

export interface AnvilChunk {
  /** Chunk coordinates: its blocks span X = x*16 .. x*16+15, Z likewise. */
  x: number;
  z: number;
  sections: AnvilSection[];
}

// ---- NBT, read only as far as block data needs ----

class Nbt {
  pos = 0;
  readonly dv: DataView;
  constructor(readonly buf: Uint8Array) {
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  u8(): number {
    return this.buf[this.pos++];
  }
  i16(): number {
    const v = this.dv.getInt16(this.pos);
    this.pos += 2;
    return v;
  }
  i32(): number {
    const v = this.dv.getInt32(this.pos);
    this.pos += 4;
    return v;
  }
  str(): string {
    const n = this.dv.getUint16(this.pos);
    this.pos += 2;
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.buf[this.pos + i]); // names are ASCII
    this.pos += n;
    return s;
  }
  /** Skip a payload of the given tag type. */
  skip(type: number): void {
    switch (type) {
      case 1: this.pos += 1; break;
      case 2: this.pos += 2; break;
      case 3: case 5: this.pos += 4; break;
      case 4: case 6: this.pos += 8; break;
      case 7: {
        const len = this.i32();
        this.pos += len;
        break;
      }
      case 8: this.pos += this.dv.getUint16(this.pos) + 2; break;
      case 9: {
        const t = this.u8();
        const n = this.i32();
        for (let i = 0; i < n; i++) this.skip(t);
        break;
      }
      case 10:
        for (;;) {
          const t = this.u8();
          if (t === 0) break;
          this.pos += this.dv.getUint16(this.pos) + 2;
          this.skip(t);
        }
        break;
      case 11: {
        const len = this.i32();
        this.pos += len * 4;
        break;
      }
      case 12: {
        const len = this.i32();
        this.pos += len * 8;
        break;
      }
      default: throw new Error('Bad NBT');
    }
  }
}

function readPalette(n: Nbt): string[] {
  const out: string[] = [];
  const type = n.u8();
  const count = n.i32();
  for (let i = 0; i < count; i++) {
    if (type !== 10) {
      n.skip(type);
      continue;
    }
    let name = 'air';
    let props = '';
    for (;;) {
      const t = n.u8();
      if (t === 0) break;
      const key = n.str();
      if (t === 8 && key === 'Name') name = n.str().replace(/^minecraft:/, '');
      else if (t === 10 && key === 'Properties') {
        // only the properties that change a block's outline are kept
        for (;;) {
          const t2 = n.u8();
          if (t2 === 0) break;
          const k2 = n.str();
          if (t2 === 8 && (k2 === 'type' || k2 === 'half' || k2 === 'facing')) props += `${props ? ',' : ''}${k2}=${n.str()}`;
          else n.skip(t2);
        }
      } else n.skip(t);
    }
    out.push(props && (name.endsWith('_slab') || name.endsWith('_stairs')) ? `${name}[${props}]` : name);
  }
  return out;
}

function readSection(n: Nbt): AnvilSection {
  let y = 0;
  let palette: string[] = [];
  let dataPos = -1;
  let dataLen = 0;
  for (;;) {
    const t = n.u8();
    if (t === 0) break;
    const key = n.str();
    if (key === 'Y' && t === 1) y = (n.u8() << 24) >> 24;
    else if (key === 'Y' && t === 3) y = n.i32();
    else if (key === 'block_states' && t === 10) {
      for (;;) {
        const t2 = n.u8();
        if (t2 === 0) break;
        const k2 = n.str();
        if (k2 === 'palette' && t2 === 9) palette = readPalette(n);
        else if (k2 === 'data' && t2 === 12) {
          dataLen = n.i32();
          dataPos = n.pos;
          n.pos += dataLen * 8;
        } else n.skip(t2);
      }
    } else n.skip(t);
  }
  let blocks: Uint16Array | null = null;
  if (dataPos >= 0 && palette.length > 1) {
    // indices are packed low bits first into 64-bit words and never straddle a word
    const bits = Math.max(4, Math.ceil(Math.log2(palette.length)));
    const perLong = Math.floor(64 / bits);
    const mask = (1 << bits) - 1;
    blocks = new Uint16Array(4096);
    const dv = n.dv;
    let i = 0;
    for (let l = 0; l < dataLen && i < 4096; l++) {
      const hi = dv.getUint32(dataPos + l * 8);
      const lo = dv.getUint32(dataPos + l * 8 + 4);
      for (let k = 0; k < perLong && i < 4096; k++) {
        const shift = k * bits;
        let v: number;
        if (shift + bits <= 32) v = (lo >>> shift) & mask;
        else if (shift >= 32) v = (hi >>> (shift - 32)) & mask;
        else v = ((lo >>> shift) | (hi << (32 - shift))) & mask;
        blocks[i++] = v < palette.length ? v : 0;
      }
    }
  }
  return { y, palette, blocks };
}

function readChunk(bytes: Uint8Array): AnvilChunk | null {
  const n = new Nbt(bytes);
  if (n.u8() !== 10) return null;
  n.str();
  const chunk: AnvilChunk = { x: 0, z: 0, sections: [] };
  for (;;) {
    const t = n.u8();
    if (t === 0) break;
    const key = n.str();
    if (key === 'xPos' && t === 3) chunk.x = n.i32();
    else if (key === 'zPos' && t === 3) chunk.z = n.i32();
    else if (key === 'sections' && t === 9) {
      const type = n.u8();
      const count = n.i32();
      for (let i = 0; i < count; i++) {
        if (type === 10) chunk.sections.push(readSection(n));
        else n.skip(type);
      }
    } else n.skip(t);
  }
  return chunk;
}

/** Every chunk stored in one region file (r.X.Z.mca). */
export async function readRegion(file: Uint8Array): Promise<AnvilChunk[]> {
  if (file.length < 8192) return [];
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const jobs: Array<Promise<AnvilChunk | null>> = [];
  for (let i = 0; i < 1024; i++) {
    const loc = dv.getUint32(i * 4);
    const offset = (loc >>> 8) * 4096;
    if (!offset || offset + 5 > file.length) continue;
    const length = dv.getUint32(offset);
    const scheme = file[offset + 4];
    const body = file.subarray(offset + 5, offset + 4 + length);
    if (scheme === 2) jobs.push(inflate(body, 'deflate').then(readChunk));
    else if (scheme === 1) jobs.push(inflate(body, 'gzip').then(readChunk));
    else if (scheme === 3) jobs.push(Promise.resolve(readChunk(body)));
    // (4 = LZ4 is a server option Arnis does not use)
  }
  const out: AnvilChunk[] = [];
  for (const c of await Promise.all(jobs)) if (c) out.push(c);
  return out;
}
