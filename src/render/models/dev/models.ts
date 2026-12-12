// Dev contact sheet for the model library: dev/models.html
// ?group=structures|flora|movers|misc|all  ?kinds=house,temple  ?style=pagoda|all  ?level=2  ?variant=1
// ?zoom=32 (art-pixels per tile)  ?rot=0..3  ?scale=3 (CSS upscale)  ?cols=N  ?tint=0|1 (show tinted parts)
// ?age=1..5 shows that tech age (?group=civil for its civilian movers and the capital banner);
// ?age=all puts ages 0..5 side by side, one row per kind.  ?variant=all shows every structure variant.
import * as THREE from 'three';
import type { ArchStyle } from '../../../core/types';
import type { ModelKind } from '../../contract';
import { ARCH_STYLES, createModelLibrary } from '../index';
import { VoxelBuilder } from '../builder';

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

const GROUPS: Record<string, ModelKind[]> = {
  structures: ['house', 'farm', 'pasture', 'lumber_camp', 'mine', 'dock', 'market', 'workshop', 'granary', 'shrine', 'temple', 'palace', 'fort', 'barracks', 'library', 'monument', 'tomb', 'tower', 'holy_site', 'ruin'],
  flora: ['tree_oak', 'tree_pine', 'tree_palm', 'tree_jungle', 'tree_savanna', 'tree_dead', 'cactus', 'bush', 'reeds', 'rock', 'boulder_snow', 'resource_marker'],
  movers: ['army', 'army_rebel', 'settler', 'caravan', 'missionary', 'refugee', 'pilgrim', 'ship', 'herd', 'predator', 'monster'],
  battle: ['soldier_infantry', 'soldier_spear', 'soldier_archer', 'soldier_skirmisher', 'soldier_cavalry', 'soldier_horse_archer', 'soldier_guard', 'soldier_general', 'corpse', 'regiment_banner', 'arrow'],
  misc: ['flame', 'banner', 'siege_camp'],
  civil: ['settler', 'caravan', 'missionary', 'refugee', 'pilgrim', 'ship', 'banner'],
};
// structure kinds whose shape is chosen by variant rather than level
const VARIANT_STRUCTS = new Set<ModelKind>(['monument', 'tomb', 'ruin']);
const NO_LEVEL = new Set<ModelKind>(['monument', 'tomb', 'ruin', 'flame', 'banner', 'siege_camp']);

const q = new URLSearchParams(location.search);
const zoom = Number(q.get('zoom') ?? 32);
const rot = Number(q.get('rot') ?? 0);
const scale = Number(q.get('scale') ?? 3);
const group = q.get('group') ?? 'structures';
const styleParam = q.get('style') ?? 'timber';
const levelParam = q.get('level');
const variantParam = q.get('variant');
const showTint = q.get('tint') !== '0';
const ageParam = q.get('age') ?? '0';
const allAges = ageParam === 'all';
const age = allAges ? 0 : Number(ageParam);

const lib = createModelLibrary();
const TINTS = [0xd94a4a, 0x4a86e0, 0xe6b83a, 0x9a4ad9, 0x3aa86a, 0xe07a2a];

interface Cell { label: string; kind: ModelKind; style: ArchStyle; level: number; variant: number; tint: number; age: number }
const cells: Cell[] = [];

const kinds: ModelKind[] = q.get('kinds') ? (q.get('kinds')!.split(',') as ModelKind[]) : group === 'all' ? Object.values(GROUPS).flat() : GROUPS[group] ?? GROUPS.structures;
const styles: ArchStyle[] = styleParam === 'all' ? ARCH_STYLES : [styleParam as ArchStyle];
const isStruct = (k: ModelKind) => GROUPS.structures.includes(k);

let rowIdx = 0;
for (const kind of kinds) {
  if (allAges) {
    const level = Number(levelParam ?? 2);
    const variant = Number(variantParam ?? 0);
    for (let a = 0; a < 6; a++) cells.push({ label: `${kind} A${a}`, kind, style: styles[0], level, variant, tint: TINTS[rowIdx % TINTS.length], age: a });
    rowIdx++;
  } else if (isStruct(kind) && !NO_LEVEL.has(kind)) {
    for (const style of styles) {
      const nv = lib.variants(kind);
      const vs = variantParam === 'all' ? Array.from({ length: nv }, (_, i) => i) : variantParam !== null ? [Number(variantParam)] : [0];
      for (const v of vs) {
        for (let lv = 0; lv < 4; lv++) {
          if (levelParam !== null && Number(levelParam) !== lv) continue;
          cells.push({ label: `${kind} ${age ? 'A' + age : style} L${lv}${nv > 1 ? ' v' + v : ''}`, kind, style, level: lv, variant: v, tint: TINTS[rowIdx % TINTS.length], age });
        }
        rowIdx++;
      }
    }
  } else {
    const nv = lib.variants(kind);
    const lvl = Number(levelParam ?? 2);
    for (const style of VARIANT_STRUCTS.has(kind) || isStruct(kind) ? styles : [styles[0]]) {
      for (let v = 0; v < nv; v++) {
        if (variantParam !== null && variantParam !== 'all' && Number(variantParam) !== v) continue;
        cells.push({ label: `${kind} v${v}${age ? ' A' + age : isStruct(kind) ? ' ' + style : ''}`, kind, style, level: lvl, variant: v, tint: TINTS[(rowIdx + v) % TINTS.length], age });
      }
    }
    rowIdx++;
  }
}

const cellW = Math.round(zoom * 1.7);
const cellH = Math.round(zoom * Number(q.get('cellh') ?? (age >= 2 || allAges ? 3.1 : age === 1 ? 2.9 : 2.1)));
const maxCols = Math.max(1, Math.floor(window.innerWidth / (cellW * scale)));
const cols = Math.max(1, Math.min(Number(q.get('cols') ?? (allAges ? 6 : maxCols)), cells.length));
const rows = Math.ceil(cells.length / cols);
const W = cols * cellW, H = rows * cellH;

const wrap = document.getElementById('wrap')!;
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.domElement.style.width = `${W * scale}px`;
renderer.domElement.style.height = `${H * scale}px`;
renderer.setClearColor(0x232832, 1);
renderer.autoClear = false;
wrap.appendChild(renderer.domElement);

const vert = /* glsl */ `
  attribute float tint;
  varying vec3 vCol; varying float vTint; varying vec3 vN;
  void main() { vCol = color; vTint = tint; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const frag = /* glsl */ `
  uniform vec3 uTint; uniform vec3 uLight; uniform float uTintAmt;
  varying vec3 vCol; varying float vTint; varying vec3 vN;
  void main() {
    vec3 c = mix(vCol, uTint, vTint * uTintAmt);
    float l = 0.45 + 0.6 * max(dot(normalize(vN), normalize(uLight)), 0.0);
    gl_FragColor = vec4(c * l, 1.0);
    #include <colorspace_fragment>
  }
`;

function makeMat(tint: number): THREE.ShaderMaterial {
  const c = new THREE.Color(tint);
  return new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, vertexColors: true,
    uniforms: { uTint: { value: c }, uLight: { value: new THREE.Vector3(0.33, 0.8, 0.52) }, uTintAmt: { value: showTint ? 1 : 0 } },
  });
}

// terrain block: dirt + grass with pixel speckles
function makeBlock(): THREE.BufferGeometry {
  const b = new VoxelBuilder(16, 3);
  b.box(-8, 0, -8, 16, 4, 16, 0x7b5a3a);
  b.box(-8, 4, -8, 16, 1, 16, 0x6fae4f);
  const rnd = (i: number) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); };
  for (let i = 0; i < 26; i++) {
    const x = Math.floor(rnd(i) * 15) - 8, z = Math.floor(rnd(i + 99) * 15) - 8;
    b.decal('py', 5, x, z, 1, 1, i % 3 === 0 ? 0x86c45f : 0x5b9a40);
  }
  return b.build();
}
const blockGeo = makeBlock();
const blockMat = makeMat(0xffffff);
const GROUND = 5 / 16;

// keep the tile near the bottom of the cell so tall towers fit above it
const below = Math.min(cellH * 0.3, zoom * 0.66);
const camera = new THREE.OrthographicCamera(-cellW / 2 / zoom, cellW / 2 / zoom, (cellH - below) / zoom, -below / zoom, 0.1, 100);
const yaw = Math.PI / 4 + (rot * Math.PI) / 2, pitch = (32 * Math.PI) / 180;
const target = new THREE.Vector3(0, GROUND, 0);
camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * 20, target.y + Math.sin(pitch) * 20, target.z + Math.cos(yaw) * Math.cos(pitch) * 20);
camera.lookAt(target);
camera.updateMatrixWorld();

const scene = new THREE.Scene();
const info = document.getElementById('info')!;
let maxTris = 0, maxName = '';
const mats: THREE.ShaderMaterial[] = [];

renderer.setScissorTest(true);
cells.forEach((cell, i) => {
  const cx = (i % cols) * cellW, cy = Math.floor(i / cols) * cellH;
  const glY = H - cy - cellH;
  renderer.setViewport(cx, glY, cellW, cellH);
  renderer.setScissor(cx, glY, cellW, cellH);
  renderer.clear();
  const geo = lib.get({ kind: cell.kind, style: cell.style, level: cell.level, variant: cell.variant, age: cell.age });
  const tris = (geo.index?.count ?? geo.getAttribute('position').count) / 3;
  if (tris > maxTris) { maxTris = tris; maxName = cell.label; }
  const mat = makeMat(cell.tint);
  mats.push(mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = GROUND;
  const block = new THREE.Mesh(blockGeo, blockMat);
  scene.add(block, mesh);
  renderer.render(scene, camera);
  scene.remove(block, mesh);
  const lbl = document.createElement('div');
  lbl.className = 'lbl';
  lbl.textContent = `${cell.label} ${tris}t`;
  lbl.style.cssText = `left:${cx * scale}px;top:${(cy + cellH) * scale - 11}px;width:${cellW * scale}px`;
  wrap.appendChild(lbl);
});
info.textContent = `${cells.length} models, max ${maxTris} tris (${maxName})`;
(window as any).__done = true;
