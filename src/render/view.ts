import { CP, SP, type CameraRig } from './camera';

/** Project axis-aligned bounds onto the two screen axes. Values are in world units. This avoids a
 * matrix multiply per tree and, unlike a circle around the camera, includes all four screen corners. */
export class ViewBounds {
  private x = 0;
  private z = 0;
  private y = 0;
  private c = 0;
  private s = 0;
  private w = 0;
  private h = 0;
  private diagonal = 0;

  set(rig: CameraRig): void {
    this.x = rig.x;
    this.z = rig.y;
    this.y = rig.lookY;
    this.c = Math.cos(rig.yaw);
    this.s = Math.sin(rig.yaw);
    this.w = rig.wa / (2 * rig.ppu);
    this.h = rig.ha / (2 * rig.ppu);
    this.diagonal = Math.abs(this.c) + Math.abs(this.s);
  }

  intersects(x: number, z: number, bottom: number, top: number, half: number, margin = 0): boolean {
    const dx = x - this.x, dz = z - this.z;
    const r = this.diagonal * half;
    if (Math.abs(dx * this.c - dz * this.s) > this.w + r + margin) return false;
    const up = -(dx * this.s + dz * this.c) * SP - this.y * CP;
    const bound = this.h + r * SP + margin;
    return up + top * CP >= -bound && up + bottom * CP <= bound;
  }

  /** Normalised centre distance for front-to-back scheduling. */
  priority(x: number, z: number, y: number): number {
    const dx = x - this.x, dz = z - this.z;
    const a = (dx * this.c - dz * this.s) / this.w;
    const b = (-(dx * this.s + dz * this.c) * SP + (y - this.y) * CP) / this.h;
    return a * a + b * b;
  }
}
