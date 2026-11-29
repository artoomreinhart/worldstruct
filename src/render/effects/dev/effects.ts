// Dev preview for the effects layer: dev/effects.html
//   ?kind=meteor        loop a single effect (default: cycle through all kinds)
//   ?t=1.5              freeze at t seconds after spawn (deterministic: fixed 1/60 steps + seeded Math.random)
//   ?sheet=1            contact sheet: every kind (or ?kinds=a,b,c) in its own cell, frozen at ?t (default 1.0)
//   ?zoom=40 ?rot=0..3 ?scale=3 ?radius=2 ?color=ff0000 ?seed=1
import * as THREE from 'three';
import type { EffectKind } from '../../../core/types';
import { HEIGHT_STEP } from '../../../core/constants';
import { VoxelBuilder } from '../../models/builder';
import { FX_DEFS } from '../fx';
import { createEffectsLayer } from '../index';

window.addEventListener('error', (e) => showError(String(e.error?.stack || e.message)));
window.addEventListener('unhandledrejection', (e) => showError(String((e as PromiseRejectionEvent).reason?.stack || (e as PromiseRejectionEvent).reason)));
function showError(msg: string): void {
  let d = document.getElementById('err');
  if (!d) {
    d = document.createElement('pre');
    d.id = 'err';
    d.style.cssText = 'position:fixed;inset:0;background:#c00d;color:#fff;font:20px monospace;padding:20px;z-index:99;white-space:pre-wrap;overflow:auto';
    document.body.appendChild(d);
  }
  d.textContent += msg + '\n';
}

const q = new URLSearchParams(location.search);
const sheet = q.get('sheet') === '1';
const ALL = Object.keys(FX_DEFS) as EffectKind[];
const kinds: EffectKind[] = q.get('kinds') ? (q.get('kinds')!.split(',') as EffectKind[]) : q.get('kind') && !sheet ? [q.get('kind') as EffectKind] : ALL;
const zoom = Number(q.get('zoom') ?? (sheet ? 24 : 34));
const rot = Number(q.get('rot') ?? 0);
const scale = Number(q.get('scale') ?? (sheet ? 2 : 3));
const PEEK: Record<string, number> = { meteor: 1.05, lightning: 0.05, fire: 2, smoke: 2, explosion: 0.3, blessing: 1.5, curse: 1.5, plague: 2.5, rain: 1.5, earthquake: 1.5, eruption: 2.5, nuke: 3.2, flood: 1.6, tornado: 3, battle: 1.5, conversion: 0.9, founding: 0.4, levelup: 1.0, death: 1.2, terraform: 0.45 };
const tParam = q.get('t') !== null ? Number(q.get('t')) : null;
const tFreeze = tParam !== null ? tParam : sheet ? -1 : null; // -1 = per-kind peek time in sheet mode
const radiusParam = q.get('radius') ? Number(q.get('radius')) : undefined;
const colorParam = q.get('color') ? parseInt(q.get('color')!, 16) : undefined;

// seeded randomness so frozen screenshots repeat
let seed = Number(q.get('seed') ?? 1) >>> 0;
Math.random = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---- terrain patch --------------------------------------------------------------------------------
const N = 10; // tiles each side of the centre
const level = (x: number, y: number): number => {
  if (Math.abs(x - 3) <= 1 && Math.abs(y + 3) <= 1) return 3;
  if (Math.abs(x + 3) <= 1 && Math.abs(y - 2) <= 1) return 1;
  if (x === 0 && y === 0) return 2;
  return 2;
};
const groundY = (x: number, y: number): number => (Math.abs(x) > N || Math.abs(y) > N ? 0 : level(x, y) * HEIGHT_STEP);

function terrainGeometry(): THREE.BufferGeometry {
  const b = new VoxelBuilder(16, 11);
  const stepU = Math.round(HEIGHT_STEP * 16);
  for (let y = -N; y <= N; y++) {
    for (let x = -N; x <= N; x++) {
      const h = level(x, y) * stepU;
      b.box(x * 16 - 8, 0, y * 16 - 8, 16, h - 1, 16, 0x7b5a3a);
      b.box(x * 16 - 8, h - 1, y * 16 - 8, 16, 1, 16, (x + y) & 1 ? 0x6fae4f : 0x68a64a);
    }
  }
  return b.build();
}

const vert = `
  attribute float tint; varying vec3 vCol; varying vec3 vN;
  void main() { vCol = color; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const frag = `
  uniform vec3 uLight; varying vec3 vCol; varying vec3 vN;
  void main() {
    float l = 0.45 + 0.6 * max(dot(normalize(vN), normalize(uLight)), 0.0);
    gl_FragColor = vec4(vCol * l, 1.0);
    #include <colorspace_fragment>
  }
`;
const terrainMat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, vertexColors: true, uniforms: { uLight: { value: new THREE.Vector3(0.33, 0.8, 0.52) } } });
const terrainGeo = terrainGeometry();

// ---- rendering ----------------------------------------------------------------------------------
const cellW = sheet ? Math.round(zoom * 7.5) : Math.round(zoom * 14);
const cellH = sheet ? Math.round(zoom * 6.5) : Math.round(zoom * 11);
const cols = sheet ? Math.max(1, Math.min(Number(q.get('cols') ?? 4), kinds.length)) : 1;
const rows = sheet ? Math.ceil(kinds.length / cols) : 1;
const W = cols * cellW, H = rows * cellH;

const wrap = document.getElementById('wrap')!;
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.domElement.style.width = `${W * scale}px`;
renderer.domElement.style.height = `${H * scale}px`;
renderer.setClearColor(0x1c2230, 1);
renderer.autoClear = false;
renderer.setScissorTest(true);
wrap.appendChild(renderer.domElement);

const flashDiv = document.createElement('div');
flashDiv.style.cssText = `position:absolute;left:0;top:0;width:${W * scale}px;height:${H * scale}px;background:#fff;opacity:0;pointer-events:none`;
wrap.appendChild(flashDiv);
const info = document.getElementById('info')!;

const pitch = (32 * Math.PI) / 180;
const yaw = Math.PI / 4 + (rot * Math.PI) / 2;
const camera = new THREE.OrthographicCamera(-cellW / 2 / zoom, cellW / 2 / zoom, (cellH * (sheet ? 0.62 : 0.74)) / zoom, -(cellH * (sheet ? 0.38 : 0.26)) / zoom, 0.1, 200);
const target = new THREE.Vector3(0, 0.6, 0);
function placeCamera(shake: number): void {
  const sx = (Math.random() - 0.5) * 2 * shake, sz = (Math.random() - 0.5) * 2 * shake;
  camera.position.set(target.x + sx + Math.sin(yaw) * Math.cos(pitch) * 30, target.y + Math.sin(pitch) * 30, target.z + sz + Math.cos(yaw) * Math.cos(pitch) * 30);
  camera.lookAt(target.x + sx, target.y, target.z + sz);
  camera.updateMatrixWorld(true);
}

interface Cell { kind: EffectKind; layer: ReturnType<typeof createEffectsLayer>; scene: THREE.Scene; t: number; col: number; row: number; label: HTMLDivElement }
const cells: Cell[] = [];

function makeCell(kind: EffectKind, i: number): Cell {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(terrainGeo, terrainMat));
  const layer = createEffectsLayer();
  scene.add(layer.group);
  layer.spawn({ kind, x: 0, y: 0, radius: radiusParam, color: colorParam });
  const label = document.createElement('div');
  label.className = 'lbl';
  const col = i % cols, row = Math.floor(i / cols);
  label.style.cssText = `left:${col * cellW * scale + 4}px;top:${row * cellH * scale + 3}px;font-size:${sheet ? 11 : 14}px`;
  wrap.appendChild(label);
  return { kind, layer, scene, t: 0, col, row, label };
}

function respawn(c: Cell): void {
  c.layer.dispose();
  c.scene.remove(c.scene.children[1]);
  const layer = createEffectsLayer();
  c.scene.add(layer.group);
  layer.spawn({ kind: c.kind, x: 0, y: 0, radius: radiusParam, color: colorParam });
  c.layer = layer;
  c.t = 0;
}

const frame = { dt: 1 / 60, camera, groundY };
function stepCell(c: Cell, dt: number): void {
  frame.dt = dt;
  c.layer.update(frame);
  c.t += dt;
}

function drawCell(c: Cell): void {
  const px = c.col * cellW, py = H - (c.row + 1) * cellH;
  renderer.setViewport(px, py, cellW, cellH);
  renderer.setScissor(px, py, cellW, cellH);
  renderer.clear();
  placeCamera(c.layer.shake());
  renderer.render(c.scene, camera);
  const st = (c.layer.group.userData.stats as () => { fx: number; particles: number; instances: number })();
  c.label.textContent = `${c.kind} t=${c.t.toFixed(2)} p=${st.particles}+${st.instances - st.particles} shake=${c.layer.shake().toFixed(2)} flash=${c.layer.flash().toFixed(2)}`;
}

kinds.forEach((k, i) => {
  if (!FX_DEFS[k]) { showError(`unknown effect kind: ${k}`); return; }
  cells.push(makeCell(k, i));
});

if (tFreeze !== null) {
  // deterministic: fixed timestep up to tFreeze, then hold
  for (const c of cells) {
    const steps = Math.round((tFreeze < 0 ? PEEK[c.kind] ?? 1 : tFreeze) * 60);
    for (let i = 0; i < steps; i++) stepCell(c, 1 / 60);
  }
  renderer.clear();
  for (const c of cells) drawCell(c);
  flashDiv.style.opacity = String(cells.length === 1 ? cells[0].layer.flash() : 0);
  info.textContent = `frozen at t=${tFreeze}`;
  (window as any).__done = true;
} else {
  // live loop: single cell cycling through kinds
  let idx = 0;
  const cell = cells[0];
  let last = performance.now();
  let hold = 0;
  const loop = (now: number): void => {
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    stepCell(cell, dt);
    const dur = FX_DEFS[cell.kind].dur + 0.8;
    if (cell.t > (cell.layer.group.userData.stats().fx === 0 ? 1.0 : dur)) {
      hold += dt;
      if (hold > 0.6) {
        hold = 0;
        if (kinds.length > 1) { idx = (idx + 1) % kinds.length; cell.kind = kinds[idx]; }
        respawn(cell);
      }
    }
    renderer.clear();
    drawCell(cell);
    flashDiv.style.opacity = String(cell.layer.flash());
    info.textContent = `${idx + 1}/${kinds.length}`;
    requestAnimationFrame(loop);
    void dt;
  };
  requestAnimationFrame(loop);
  (window as any).__done = true;
}
