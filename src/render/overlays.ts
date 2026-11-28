// Cursor highlight, selection outline and the follow-ring, draped over the terrain height field.

import * as THREE from 'three';
import { forEachInRadius } from '../core/grid';
import type { World } from '../core/types';
import { topY } from './terrain';

const DX = [1, -1, 0, 0];
const DZ = [0, 0, 1, -1];

function makeMat(color: number, opacity: number, order: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  m.userData.base = opacity;
  m.userData.order = order;
  return m;
}

class TileSetOverlay {
  readonly fill: THREE.Mesh;
  readonly line: THREE.Mesh;
  private tiles: number[] = [];
  private set = new Set<number>();
  lw: number;
  constructor(
    private world: World,
    color: number,
    fillOpacity: number,
    lineOpacity: number,
    lw: number,
    order: number,
  ) {
    this.lw = lw;
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), makeMat(color, fillOpacity, order));
    this.line = new THREE.Mesh(new THREE.BufferGeometry(), makeMat(color, lineOpacity, order + 1));
    for (const m of [this.fill, this.line]) {
      m.frustumCulled = false;
      m.renderOrder = (m.material as THREE.Material).userData.order;
      m.visible = false;
    }
  }
  setColor(c: number): void {
    (this.fill.material as THREE.MeshBasicMaterial).color.setHex(c);
    (this.line.material as THREE.MeshBasicMaterial).color.setHex(c);
  }
  setTiles(tiles: number[] | null): void {
    this.tiles = tiles ?? [];
    this.set = new Set(this.tiles);
    this.rebuild();
  }
  clear(): void {
    this.setTiles(null);
  }
  pulse(t: number, amount: number): void {
    const f = this.fill.material as THREE.MeshBasicMaterial;
    const l = this.line.material as THREE.MeshBasicMaterial;
    f.opacity = f.userData.base * (1 + amount * Math.sin(t * 4.2));
    l.opacity = Math.min(1, l.userData.base * (1 + amount * 0.5 * Math.sin(t * 4.2 + 0.6)));
  }
  rebuild(): void {
    const w = this.world;
    const W = w.width;
    const H = w.height_;
    const fp: number[] = [];
    const lp: number[] = [];
    const lw = this.lw;
    for (const i of this.tiles) {
      const x = i % W;
      const z = (i / W) | 0;
      const yf = topY(w, i) + 0.035;
      const yl = yf + 0.012;
      fp.push(x - 0.5, yf, z - 0.5, x - 0.5, yf, z + 0.5, x + 0.5, yf, z + 0.5, x - 0.5, yf, z - 0.5, x + 0.5, yf, z + 0.5, x + 0.5, yf, z - 0.5);
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d];
        const nz = z + DZ[d];
        if (nx >= 0 && nz >= 0 && nx < W && nz < H && this.set.has(nz * W + nx)) continue;
        const cx = x + DX[d] * (0.5 - lw / 2);
        const cz = z + DZ[d] * (0.5 - lw / 2);
        const px = DZ[d] !== 0 ? 0.5 : 0;
        const pz = DX[d] !== 0 ? 0.5 : 0;
        const hx = DX[d] !== 0 ? lw / 2 : 0;
        const hz = DZ[d] !== 0 ? lw / 2 : 0;
        lp.push(
          cx - px - hx, yl, cz - pz - hz, cx - px + hx, yl, cz - pz + hz, cx + px + hx, yl, cz + pz + hz,
          cx - px - hx, yl, cz - pz - hz, cx + px + hx, yl, cz + pz + hz, cx + px - hx, yl, cz + pz - hz,
        );
      }
    }
    this.assign(this.fill, fp);
    this.assign(this.line, lp);
    this.fill.visible = fp.length > 0;
    this.line.visible = lp.length > 0;
  }
  private assign(mesh: THREE.Mesh, arr: number[]): void {
    mesh.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
    mesh.geometry = g;
  }
  dispose(): void {
    this.fill.geometry.dispose();
    this.line.geometry.dispose();
    (this.fill.material as THREE.Material).dispose();
    (this.line.material as THREE.Material).dispose();
  }
}

export class Overlays {
  readonly group = new THREE.Group();
  private cursor: TileSetOverlay;
  private sel: TileSetOverlay;
  private ring: THREE.Mesh;
  private cursorTile: { x: number; y: number } | null = null;
  private cursorRadius = 0;
  private cursorColor = 0xffffff;
  private hasSel = false;
  ringOn = false;

  constructor(private world: World) {
    this.cursor = new TileSetOverlay(world, 0xffffff, 0.2, 0.9, 0.09, 20);
    this.sel = new TileSetOverlay(world, 0xffd85a, 0.14, 0.95, 0.12, 24);
    const rg = new THREE.RingGeometry(0.34, 0.46, 24).rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(rg, makeMat(0xffffff, 0.95, 30));
    (this.ring.material as THREE.MeshBasicMaterial).depthTest = false;
    this.ring.renderOrder = 30;
    this.ring.visible = false;
    this.ring.frustumCulled = false;
    this.group.add(this.cursor.fill, this.cursor.line, this.sel.fill, this.sel.line, this.ring);
  }

  setCursor(tile: { x: number; y: number } | null, radius = 0, color = 0xffffff): void {
    this.cursorTile = tile ? { x: tile.x, y: tile.y } : null;
    this.cursorRadius = radius;
    this.cursorColor = color;
    this.rebuildCursor();
  }

  private rebuildCursor(): void {
    const w = this.world;
    const t = this.cursorTile;
    if (!t || t.x < 0 || t.y < 0 || t.x >= w.width || t.y >= w.height_) {
      this.cursor.clear();
      return;
    }
    this.cursor.setColor(this.cursorColor);
    const tiles: number[] = [];
    if (this.cursorRadius <= 0) tiles.push(t.y * w.width + t.x);
    else forEachInRadius(w, Math.round(t.x), Math.round(t.y), this.cursorRadius, (_x, _y, i) => tiles.push(i));
    this.cursor.setTiles(tiles);
  }

  setSelectionTiles(tiles: number[] | null): void {
    this.hasSel = !!tiles && tiles.length > 0;
    this.sel.setTiles(tiles);
  }

  /** Keep outlines about two art pixels wide at every zoom level. */
  setPpu(ppu: number): void {
    const a = Math.max(0.09, Math.min(0.42, 1.9 / ppu));
    const b = Math.max(0.08, Math.min(0.3, 1.5 / ppu));
    if (Math.abs(a - this.sel.lw) > 0.004) {
      this.sel.lw = a;
      if (this.hasSel) this.sel.rebuild();
    }
    if (Math.abs(b - this.cursor.lw) > 0.004) {
      this.cursor.lw = b;
      if (this.cursorTile) this.cursor.rebuild();
    }
  }

  /** Called after terrain chunks were rebuilt: tile heights may have changed. */
  heightsChanged(): void {
    if (this.cursorTile) this.cursor.rebuild();
    if (this.hasSel) this.sel.rebuild();
  }

  update(time: number, pose: { x: number; y: number; z: number } | null): void {
    this.cursor.pulse(time, 0.35);
    this.sel.pulse(time, 0.25);
    this.ring.visible = this.ringOn && !!pose;
    if (pose && this.ringOn) {
      const s = 1 + 0.08 * Math.sin(time * 5);
      this.ring.position.set(pose.x, pose.y + 0.05, pose.z);
      this.ring.scale.set(s, 1, s);
    }
  }

  dispose(): void {
    this.cursor.dispose();
    this.sel.dispose();
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
  }
}
