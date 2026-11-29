// A small PNG reader for elevation tiles: 8-bit greyscale / RGB / RGBA, not interlaced. Reading the bytes
// ourselves (rather than drawing to a canvas) keeps the exact sample values and works outside the browser.

export interface PngImage {
  width: number;
  height: number;
  channels: number;
  data: Uint8Array;
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function decodePng(bytes: Uint8Array): Promise<PngImage> {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 33 || sig.some((v, i) => bytes[i] !== v)) throw new Error('Not a PNG image');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0;
  let height = 0;
  let channels = 0;
  const parts: Uint8Array[] = [];
  let total = 0;
  for (let p = 8; p + 12 <= bytes.length; ) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    const body = bytes.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = dv.getUint32(p + 8);
      height = dv.getUint32(p + 12);
      const depth = bytes[p + 16];
      const colour = bytes[p + 17];
      channels = colour === 0 ? 1 : colour === 2 ? 3 : colour === 4 ? 2 : colour === 6 ? 4 : 0;
      if (depth !== 8 || !channels || bytes[p + 20] !== 0) throw new Error('Unsupported PNG format');
    } else if (type === 'IDAT') {
      parts.push(body);
      total += len;
    } else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (!width || !height || !parts.length) throw new Error('PNG has no image data');
  const packed = new Uint8Array(total);
  let o = 0;
  for (const part of parts) {
    packed.set(part, o);
    o += part.length;
  }
  const raw = await inflate(packed);
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) throw new Error('PNG image data is truncated');
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[dst + x - channels] : 0;
      const b = y > 0 ? out[dst + x - stride] : 0;
      const c = x >= channels && y > 0 ? out[dst + x - stride - channels] : 0;
      let v = raw[src + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[dst + x] = v & 255;
    }
  }
  return { width, height, channels, data: out };
}
