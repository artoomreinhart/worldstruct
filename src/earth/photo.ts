// Open aerial photography, used to give a block world its real colours from above: lawns, driveways,
// roofs and treetops as they actually look. Only public-domain sources are used.
//
//   USA (lower 48): USDA NAIP, served by the USGS National Map (about 0.6 m per pixel, public domain)

import { decodePng } from './png';

export interface GeoBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export const PHOTO_ATTRIBUTION = 'Aerial photography: USDA NAIP via the USGS National Map (public domain).';

const NAIP = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage';

/** Is there an open aerial photo source for this spot? */
export const hasAerialPhoto = (lat: number, lon: number): boolean => lat > 24.3 && lat < 49.5 && lon > -125 && lon < -66.5;

/**
 * The area as seen from above, `width` x `height` pixels (north at the top), as packed RGB bytes.
 * Null where no open source covers the area or it cannot be reached — the caller then keeps its own colours.
 */
export async function fetchAerialPhoto(b: GeoBounds, width: number, height: number): Promise<Uint8Array | null> {
  if (!hasAerialPhoto((b.south + b.north) / 2, (b.west + b.east) / 2)) return null;
  try {
    const url = `${NAIP}?bbox=${b.west},${b.south},${b.east},${b.north}&bboxSR=4326&imageSR=4326&size=${width},${height}&format=png&f=image`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const img = await decodePng(new Uint8Array(await res.arrayBuffer()));
    if (img.width !== width || img.height !== height || img.channels < 3) return null;
    const out = new Uint8Array(width * height * 3);
    let lit = 0;
    for (let i = 0; i < width * height; i++) {
      const r = img.data[i * img.channels];
      const g = img.data[i * img.channels + 1];
      const bl = img.data[i * img.channels + 2];
      out[i * 3] = r;
      out[i * 3 + 1] = g;
      out[i * 3 + 2] = bl;
      if (r + g + bl > 24) lit++;
    }
    return lit > width * height * 0.5 ? out : null; // (an empty answer is a black picture)
  } catch (err) {
    console.warn('[photo] no aerial photo', err);
    return null;
  }
}
