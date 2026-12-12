import type { MapRect, CameraState } from '../core/api';
import type { Battle } from '../core/types';
import { CP, SP, type CameraRig } from './camera';

/** Frame the actual troops in the unobstructed part of the screen. A fixed radius
 * crops long deployments on portrait screens and loses small fights on a desktop. */
export function battleCamera(
  rig: CameraRig, b: Battle, viewport: MapRect, cssPerArt: number, fit: boolean, regiment: number | null = null,
): CameraState {
  const theta = Math.PI / 4 + rig.rotation * Math.PI / 2;
  const c = Math.cos(theta), s = Math.sin(theta);
  const elevation = rig.groundHeight(b.x, b.y);
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  for (const r of b.regiments) {
    if (r.state === 'gone' || r.men <= 0 || (regiment !== null && r.id !== regiment)) continue;
    const dx = r.x - b.x, dy = r.y - b.y;
    const u = dx * c - dy * s;
    const v = -(dx * s + dy * c) * SP + (rig.groundHeight(r.x, r.y) - elevation) * CP;
    const pad = Math.max(0.82, r.frontage * 0.55 + 0.3);
    left = Math.min(left, u - pad);
    right = Math.max(right, u + pad);
    bottom = Math.min(bottom, v - 0.64);
    top = Math.max(top, v + 1.08);
  }
  if (!Number.isFinite(left)) return { x: b.x, y: b.y, zoom: rig.zoomIdx, rotation: rig.rotation, elevation };
  const width = rig.wd * cssPerArt / rig.ps, height = rig.hd * cssPerArt / rig.ps;
  const availableW = Math.max(120, viewport.right - viewport.left - 24);
  const availableH = Math.max(80, viewport.bottom - viewport.top - 30);
  const unit = rig.density * Math.SQRT1_2 * cssPerArt;
  let zoom = rig.zoomIdx;
  if (fit) {
    // Leave room for movement between camera updates. At close quarters allow the
    // player to use the last zoom level themselves for a tighter view.
    const ppu = regiment === null
      ? Math.min(availableW / Math.max(4.3, right - left), availableH / Math.max(2.6, top - bottom))
      : Math.min(availableW / Math.max(2.2, right - left), availableH / (top - bottom));
    zoom = 0;
    const last = rig.levels.length - 1;
    while (zoom < last && rig.levels[zoom + 1] <= 64 && rig.levels[zoom + 1] * unit <= ppu) zoom++;
    zoom = Math.min(last, Math.max(zoom, rig.levels.findIndex(level => level > 8)));
  }
  const scale = rig.levels[zoom] * unit;
  const screenX = (viewport.left + viewport.right - width) / 2;
  const screenY = (height - viewport.top - viewport.bottom) / 2 - 8;
  const u = (left + right) * 0.5 - screenX / scale;
  const v = ((top + bottom) * 0.5 - screenY / scale) / SP;
  return { x: b.x + c * u - s * v, y: b.y - s * u - c * v, zoom, elevation, rotation: rig.rotation };
}
