import type { Battle, World } from '../core/types';
import { topY } from './terrain';

interface Area {
  x: number;
  z: number;
  y: number;
  radius: number;
}

/** A formation only needs an unobstructed sight line to the camera. Project each
 * nearby model against those lines, leaving buildings behind the action intact.
 * Only lots close to active fields enter this pass, and the arrays are reused. */
export class BattlefieldClearance {
  private areas: Area[] = [];
  private count = 0;
  private sin = 0;
  private cos = 1;

  begin(world: World, yaw: number, fields: readonly Battle[]): void {
    this.sin = Math.sin(yaw);
    this.cos = Math.cos(yaw);
    this.count = 0;
    for (const b of fields) {
      for (const r of b.regiments) {
        if (r.men <= 0 || r.state === 'gone') continue;
        const a = this.areas[this.count] ??= { x: 0, z: 0, y: 0, radius: 0 };
        this.count++;
        a.x = r.x;
        a.z = r.y;
        const ix = Math.min(world.width - 1, Math.max(0, Math.round(r.x)));
        const iz = Math.min(world.height_ - 1, Math.max(0, Math.round(r.y)));
        a.y = topY(world, iz * world.width + ix);
        a.radius = Math.max(0.48, r.frontage * 0.52) + (r.state === 'routing' ? 0.28 : 0);
      }
    }
  }

  /** Opacity as a normalised byte, from a full cutaway to solid scenery. */
  opacity(x: number, z: number, y: number, height: number, half: number): number {
    let result = 1;
    for (let i = 0; i < this.count; i++) {
      const a = this.areas[i];
      const dx = x - a.x, dz = z - a.z;
      if (Math.abs(dx) > 6 || Math.abs(dz) > 6) continue;
      const lateral = dx * this.cos - dz * this.sin;
      const radius = half + a.radius;
      if (Math.abs(lateral) > radius + 0.54) continue;
      // With a 30° camera a tall model can hide a unit several tiles behind it.
      const toward = dx * this.sin + dz * this.cos;
      const reach = Math.max(0, Math.min(4, (height + y - a.y - 0.1) * Math.sqrt(3)));
      const depth = toward < 0 ? -toward : Math.max(0, toward - reach);
      const d2 = lateral * lateral + depth * depth;
      if (d2 <= radius * radius) return 0;
      result = Math.min(result, (d2 - radius * radius) / (radius + 0.25));
    }
    return Math.round(Math.max(0, result) * 255);
  }
}
