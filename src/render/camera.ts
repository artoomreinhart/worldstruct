// Isometric (2:1 dimetric) orthographic camera rig with discrete pixel-stable zoom levels, pixel-snapped
// positioning with a sub-pixel remainder for the blit, eased 90-degree rotation, and canvas input handling.

import * as THREE from 'three';
import { HEIGHT_STEP, SEA_LEVEL } from '../core/constants';

/** Art-pixels per tile (width of a tile's diamond). Multiples of 4 keep the 2:1 diamond on whole pixels. */
export const ZOOM_LEVELS = [4, 6, 8, 12, 16, 24, 32, 48] as const;
export const DEFAULT_ZOOM = 4;
/** 30 degrees above the horizon => tile diamonds are exactly twice as wide as tall. */
export const PITCH = Math.PI / 6;
export const SP = Math.sin(PITCH);
export const CP = Math.cos(PITCH);
/** Height of the plane the look-at point sits on. */
export const REF_Y = SEA_LEVEL * HEIGHT_STEP + 0.6;
// far enough back that the near plane never cuts the corner of the largest map
export const CAM_DIST = 1100;
export const CAM_NEAR = 1;
export const CAM_FAR = 2400;
const PAN_SPEED_ART = 150; // art px / s

export interface GroundPt {
  x: number;
  z: number;
}

export class CameraRig {
  x = 0;
  y = 0;
  zoomIdx = DEFAULT_ZOOM;
  /** Art pixels per tile at each zoom step. Block worlds (one tile = one metre) swap in a wider range. */
  levels: readonly number[] = ZOOM_LEVELS;
  rotTarget = 0;
  rotAnim = 0;
  mapW = 1;
  mapH = 1;
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, CAM_NEAR, CAM_FAR);
  ps = 3;
  wd = 1; // canvas device px
  hd = 1;
  wa = 1; // render target art px
  ha = 1;
  /** Sub-pixel remainder to shift the blit by, in device px. */
  shiftX = 0;
  shiftY = 0;
  snapX = 0;
  snapZ = 0;

  private c = Math.SQRT1_2;
  private s = Math.SQRT1_2;
  private focusGoal: { x: number; y: number } | null = null;
  private frustumKey = '';
  // input
  private keys = new Set<string>();
  private dragId = -1;
  private lastDX = 0;
  private lastDY = 0;
  private wheelAcc = 0;
  private lastWheel = 0;
  private canvasEl: HTMLCanvasElement | null = null;
  private listeners: Array<[EventTarget, string, EventListenerOrEventListenerObject, any?]> = [];
  /** Supplied by the renderer: terrain height (render Y) under a client-space point, for zoom-to-cursor. */
  planeYAt: (clientX: number, clientY: number) => number = () => REF_Y;

  get zoom(): number {
    return this.levels[this.zoomIdx];
  }
  /** Art pixels per render unit. */
  get ppu(): number {
    return this.zoom * Math.SQRT1_2;
  }
  get yaw(): number {
    return Math.PI / 4 + this.rotAnim * (Math.PI / 2);
  }
  get rotation(): number {
    return ((Math.round(this.rotTarget) % 4) + 4) % 4;
  }

  setViewport(wd: number, hd: number, ps: number): void {
    this.wd = Math.max(1, wd);
    this.hd = Math.max(1, hd);
    this.ps = ps;
    this.wa = Math.ceil(this.wd / ps) + 3;
    this.ha = Math.ceil(this.hd / ps) + 3;
  }

  private basis(): void {
    const yaw = this.yaw;
    this.c = Math.cos(yaw);
    this.s = Math.sin(yaw);
  }

  setZoom(idx: number): void {
    this.zoomIdx = Math.max(0, Math.min(this.levels.length - 1, Math.round(idx)));
  }

  setRotation(r: number): void {
    const cur = this.rotTarget;
    const want = ((Math.round(r) % 4) + 4) % 4;
    let delta = want - (((Math.round(cur) % 4) + 4) % 4);
    if (delta > 2) delta -= 4;
    if (delta < -1) delta += 4;
    this.rotTarget = Math.round(cur) + delta;
  }

  rotate(dir: number): void {
    this.rotTarget = Math.round(this.rotTarget) + dir;
  }

  focus(x: number, y: number, instant = false): void {
    if (instant) {
      this.x = x;
      this.y = y;
      this.focusGoal = null;
      this.clampPos();
    } else this.focusGoal = { x, y };
  }

  clampPos(): void {
    const m = 8;
    this.x = Math.max(-m, Math.min(this.mapW - 1 + m, this.x));
    this.y = Math.max(-m, Math.min(this.mapH - 1 + m, this.y));
  }

  /** Move the look-at point along the screen axes (art pixels). */
  panScreen(sr: number, su: number): void {
    const k = 1 / this.ppu;
    this.basis();
    const rx = this.c;
    const rz = -this.s;
    const ux = -this.s * SP;
    const uz = -this.c * SP;
    const f = (su * k) / (SP * SP);
    this.x += rx * sr * k + ux * f;
    this.y += rz * sr * k + uz * f;
    this.clampPos();
  }

  /** Per-frame easing and keyboard panning. */
  tick(dt: number): void {
    // rotation ease
    const dr = this.rotTarget - this.rotAnim;
    if (Math.abs(dr) > 0.0015) this.rotAnim += dr * (1 - Math.exp(-dt * 11));
    else this.rotAnim = this.rotTarget;
    // normalise unwrapped angles to avoid drift
    if (Math.abs(this.rotTarget) > 8) {
      const k = Math.floor(this.rotTarget / 4) * 4;
      this.rotTarget -= k;
      this.rotAnim -= k;
    }
    // keys
    let px = 0;
    let py = 0;
    const k = this.keys;
    if (k.has('KeyA') || k.has('ArrowLeft')) px -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) px += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) py += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) py -= 1;
    if (px || py) {
      this.focusGoal = null;
      const n = Math.hypot(px, py);
      const v = PAN_SPEED_ART * dt * (k.has('ShiftLeft') || k.has('ShiftRight') ? 2.2 : 1);
      this.panScreen((px / n) * v, (py / n) * v * 1.0);
    }
    if (this.focusGoal) {
      const a = 1 - Math.exp(-dt * 7);
      const dx = this.focusGoal.x - this.x;
      const dy = this.focusGoal.y - this.y;
      if (dx * dx + dy * dy < 0.0004) {
        this.x = this.focusGoal.x;
        this.y = this.focusGoal.y;
        this.focusGoal = null;
      } else {
        this.x += dx * a;
        this.y += dy * a;
      }
      this.clampPos();
    }
  }

  /**
   * Ground (x,z) at which the view ray through a screen offset (art px from the screen centre, y up)
   * crosses the horizontal plane at `planeY`.
   */
  groundFromScreen(ax: number, ay: number, planeY: number, out: GroundPt): GroundPt {
    this.basis();
    const ppu = this.ppu;
    const sr = ax / ppu;
    const su = ay / ppu - (planeY - REF_Y) * CP;
    const f = su / (SP * SP);
    out.x = this.x + this.c * sr + -this.s * SP * f;
    out.z = this.y + -this.s * sr + -this.c * SP * f;
    return out;
  }

  /** Screen offset (art px from centre, y up) of a render-space point. */
  screenOffset(wx: number, wy: number, wz: number, out: { x: number; y: number }): void {
    this.basis();
    const dx = wx - this.x;
    const dz = wz - this.y;
    const sr = dx * this.c - dz * this.s;
    const su = -(dx * this.s + dz * this.c) * SP + (wy - REF_Y) * CP;
    out.x = sr * this.ppu;
    out.y = su * this.ppu;
  }

  /** Snap to the pixel grid, place the three.js camera, compute the blit remainder. */
  prepare(shakeX: number, shakeZ: number): void {
    this.basis();
    const ppu = this.ppu;
    const c = this.c;
    const s = this.s;
    const cx = this.x + shakeX;
    const cz = this.y + shakeZ;
    const rx = c;
    const rz = -s;
    const ux = -s * SP;
    const uz = -c * SP;
    const sr = cx * rx + cz * rz;
    const su = cx * ux + cz * uz + REF_Y * CP;
    const sr2 = Math.round(sr * ppu) / ppu;
    const su2 = Math.round(su * ppu) / ppu;
    const kk = (su2 - REF_Y * CP) / (SP * SP);
    this.snapX = rx * sr2 + ux * kk;
    this.snapZ = rz * sr2 + uz * kk;
    this.shiftX = Math.round((sr - sr2) * ppu * this.ps);
    this.shiftY = Math.round((su - su2) * ppu * this.ps);

    const cam = this.camera;
    cam.position.set(this.snapX + s * CP * CAM_DIST, REF_Y + SP * CAM_DIST, this.snapZ + c * CP * CAM_DIST);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.snapX, REF_Y, this.snapZ);
    const key = `${this.wa},${this.ha},${ppu}`;
    if (key !== this.frustumKey) {
      this.frustumKey = key;
      cam.left = -this.wa / (2 * ppu);
      cam.right = this.wa / (2 * ppu);
      cam.top = this.ha / (2 * ppu);
      cam.bottom = -this.ha / (2 * ppu);
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- input
  private on(target: EventTarget, type: string, fn: (e: any) => void, opts?: any): void {
    target.addEventListener(type, fn, opts);
    this.listeners.push([target, type, fn, opts]);
  }

  attach(canvas: HTMLCanvasElement): void {
    this.canvasEl = canvas;
    this.on(canvas, 'contextmenu', (e: Event) => e.preventDefault());
    this.on(canvas, 'pointerdown', (e: PointerEvent) => {
      if (e.button === 1 || e.button === 2) {
        e.preventDefault();
        this.dragId = e.pointerId;
        this.lastDX = e.clientX;
        this.lastDY = e.clientY;
        this.focusGoal = null;
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
    });
    this.on(canvas, 'pointermove', (e: PointerEvent) => {
      if (e.pointerId !== this.dragId) return;
      const r = canvas.getBoundingClientRect();
      const k = canvas.width / Math.max(1, r.width) / this.ps;
      const dx = (e.clientX - this.lastDX) * k;
      const dy = (e.clientY - this.lastDY) * k;
      this.lastDX = e.clientX;
      this.lastDY = e.clientY;
      this.panScreen(-dx, dy);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.dragId) {
        this.dragId = -1;
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
    };
    this.on(canvas, 'pointerup', end);
    this.on(canvas, 'pointercancel', end);
    this.on(
      canvas,
      'wheel',
      (e: WheelEvent) => {
        e.preventDefault();
        const now = performance.now();
        let dy = e.deltaY;
        if (e.deltaMode === 1) dy *= 33;
        else if (e.deltaMode === 2) dy *= 400;
        this.wheelAcc += dy;
        // one level per notch; trackpads accumulate
        if (Math.abs(this.wheelAcc) >= 50 && now - this.lastWheel > 70) {
          const dir = this.wheelAcc < 0 ? 1 : -1;
          this.wheelAcc = 0;
          this.lastWheel = now;
          this.zoomAt(dir, e.clientX, e.clientY);
        }
      },
      { passive: false },
    );
    this.on(window, 'keydown', (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.code === 'KeyQ' && !e.repeat) this.rotate(-1);
      else if (e.code === 'KeyE' && !e.repeat) this.rotate(1);
      else if (
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)
      ) {
        this.keys.add(e.code);
        if (e.code.startsWith('Arrow')) e.preventDefault();
      }
    });
    this.on(window, 'keyup', (e: KeyboardEvent) => this.keys.delete(e.code));
    this.on(window, 'blur', () => this.keys.clear());
  }

  detach(): void {
    for (const [t, type, fn, o] of this.listeners) t.removeEventListener(type, fn, o);
    this.listeners.length = 0;
    this.canvasEl = null;
  }

  private tmpA: GroundPt = { x: 0, z: 0 };
  private tmpB: GroundPt = { x: 0, z: 0 };

  /** Zoom one level in (+1) / out (-1), keeping the point under the cursor fixed. */
  zoomAt(dir: number, clientX?: number, clientY?: number): void {
    const next = Math.max(0, Math.min(this.levels.length - 1, this.zoomIdx + dir));
    if (next === this.zoomIdx) return;
    const cv = this.canvasEl;
    if (cv && clientX !== undefined && clientY !== undefined) {
      const r = cv.getBoundingClientRect();
      const k = cv.width / Math.max(1, r.width) / this.ps;
      const ax = (clientX - r.left - r.width / 2) * k;
      const ay = -(clientY - r.top - r.height / 2) * k;
      const planeY = this.planeYAt(clientX, clientY);
      const g0 = this.groundFromScreen(ax, ay, planeY, this.tmpA);
      const px = g0.x;
      const pz = g0.z;
      this.zoomIdx = next;
      const g1 = this.groundFromScreen(ax, ay, planeY, this.tmpB);
      this.x += px - g1.x;
      this.y += pz - g1.z;
      this.clampPos();
    } else this.zoomIdx = next;
    this.focusGoal = null;
  }
}
