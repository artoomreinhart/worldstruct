// Render core: low-resolution three.js scene upscaled with nearest filtering (the "3D as pixels" look).
// See ./camera.ts (iso camera + input), ./terrain.ts (chunk meshes), ./movers.ts, ./overlays.ts, ./labels.ts.

import * as THREE from 'three';
import type { Ctx, MapMode, RendererApi, CameraState } from '../core/api';
import { CHUNK, HEIGHT_STEP, MAX_HEIGHT, techAgeOfEra } from '../core/constants';
import { forEachInRadius, markAllDirty, markDirtyIndex, markDirtyRect } from '../core/grid';
import type { EntityRef, Settlement, TilePos } from '../core/types';
import { dominant, realmTree, topLiege } from '../core/util';
import { CameraRig, DEFAULT_ZOOM, REF_Y, ZOOM_LEVELS, CAM_FAR, CAM_NEAR } from './camera';
import { Battlefield } from './battles';
import { createEffectsLayer } from './effects';
import { Labels } from './labels';
import {
  createBlitMaterial,
  createSharedUniforms,
  createSolidMaterial,
  createWaterMaterial,
  setLightFromYaw,
} from './materials';
import { createModelLibrary } from './models';
import { Movers, Flames } from './movers';
import { Overlays } from './overlays';
import { hexRGB, type RGB } from './palette';
import { createRealPlace } from './realplace';
import { createVoxelPlace } from './voxels';
import { BASE_Y, buildChunk, floorY, topY, type ChunkGeo, type TileInfo } from './terrain';

interface ChunkRec {
  terrain: THREE.Mesh | null;
  decor: THREE.Mesh | null;
  water: THREE.Mesh | null;
  blocks: THREE.Mesh | null;
  fires: number[];
}

const GREY: RGB = [0.6, 0.6, 0.6];
export { ZOOM_LEVELS };

export function createRenderer(ctx: Ctx): RendererApi {
  const world = ctx.world;
  const W = world.width;
  const H = world.height_;
  const chunksX = Math.ceil(W / CHUNK);
  const chunksY = Math.ceil(H / CHUNK);
  const lib = createModelLibrary();
  const effects = createEffectsLayer();
  const rig = new CameraRig();
  rig.mapW = W;
  rig.mapH = H;

  let mode: MapMode = 'terrain';
  let container: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let glr: THREE.WebGLRenderer | null = null;
  let rt: THREE.WebGLRenderTarget | null = null;
  let labels: Labels | null = null;
  let time = 0;
  let mounted = false;
  let builtChunks = 0;
  let popTimer = 0;
  let popCycle = 0;
  let selTimer = 0;
  const unsubs: Array<() => void> = [];

  // ---------------------------------------------------------------- scene
  const scene = new THREE.Scene();
  const shared = createSharedUniforms();
  const terrainMat = createSolidMaterial(shared, { terrain: true });
  const decorMat = createSolidMaterial(shared, {});
  const objMat = createSolidMaterial(shared, { tint: true });
  const waterMat = createWaterMaterial(shared);
  const chunkGroup = new THREE.Group();
  scene.add(chunkGroup);

  const infoCache = new Map<number, TileInfo | null>();
  const realmRGB = (id: number | null): RGB => {
    const r = id === null ? undefined : world.realms.get(id);
    return r ? hexRGB(r.color) : GREY;
  };
  const faithRGB = (id: number | null): RGB => {
    const r = id === null ? undefined : world.religions.get(id);
    return r ? hexRGB(r.color) : GREY;
  };
  const battlefield = new Battlefield({ world, fx: effects }, lib, objMat);
  const movers = new Movers({ world, realmColor: realmRGB, faithColor: faithRGB, hideArmy: (id) => battlefield.activeArmies.has(id) }, lib, objMat);
  const flames = new Flames(lib, objMat);
  const overlays = new Overlays(world);
  scene.add(movers.group, battlefield.group, flames.group, overlays.group, effects.group);

  // a real place's standing town is the present day's: draw it in the Information Age look
  const sceneryAge = world.geo?.kind === 'local' ? 2 : 0;
  const real = createRealPlace(world, floorY);
  const voxels = createVoxelPlace(world);
  // one tile is one metre in a block world: it needs to be seen from much further out
  if (voxels) rig.levels = [1, 2, 3, 4, 6, 8, 12, 16];

  function infoOf(sid: number): TileInfo | null {
    const hit = infoCache.get(sid);
    if (hit !== undefined) return hit;
    const s = world.settlements.get(sid);
    let out: TileInfo | null = null;
    if (s) {
      const realm = world.realms.get(s.realmId);
      const topId = topLiege(world, s.realmId);
      const top = world.realms.get(topId);
      const cid = dominant(s.cultures);
      const rid = dominant(s.religions);
      const culture = world.cultures.get(cid);
      const religion = world.religions.get(rid);
      out = {
        sid,
        realmId: s.realmId,
        topId,
        realm: realm ? hexRGB(realm.color) : GREY,
        top: top ? hexRGB(top.color) : realm ? hexRGB(realm.color) : GREY,
        culture: culture ? hexRGB(culture.color) : GREY,
        faith: religion ? hexRGB(religion.color) : GREY,
        pop: s.pop,
        unrest: s.unrest,
        style: culture?.archStyle ?? 'timber',
        age: techAgeOfEra(culture?.era ?? 0),
        capital: !!realm && realm.capitalId === s.id,
      };
    }
    infoCache.set(sid, out);
    return out;
  }

  // ---------------------------------------------------------------- chunks
  const chunks: (ChunkRec | undefined)[] = new Array(chunksX * chunksY);
  let fireLists: number[][] = [];

  function setMesh(rec: ChunkRec, key: 'terrain' | 'decor' | 'water' | 'blocks', geo: THREE.BufferGeometry | null): void {
    const old = rec[key];
    if (!geo) {
      if (old) {
        chunkGroup.remove(old);
        old.geometry.dispose();
        rec[key] = null;
      }
      return;
    }
    if (old) {
      old.geometry.dispose();
      old.geometry = geo;
    } else {
      const m = new THREE.Mesh(geo, key === 'terrain' ? terrainMat : key === 'water' ? waterMat : decorMat);
      if (key === 'water') m.renderOrder = 1;
      chunkGroup.add(m);
      rec[key] = m;
    }
  }

  function applyChunk(ci: number, g: ChunkGeo): void {
    const rec = (chunks[ci] ??= { terrain: null, decor: null, water: null, blocks: null, fires: [] });
    setMesh(rec, 'terrain', g.terrain);
    setMesh(rec, 'decor', g.decor);
    setMesh(rec, 'blocks', g.blocks);
    setMesh(rec, 'water', g.water);
    rec.fires = g.fires;
  }

  // Active battlefields: their scenery is cleared while the fighting lasts. Polled every frame (rather than
  // driven by events) so aborted battles and freshly loaded saves are handled too.
  let fields: { id: number; x: number; y: number; r: number }[] = [];
  const onBattlefield = (x: number, y: number): boolean => fields.some((f) => (f.x - x) ** 2 + (f.y - y) ** 2 <= f.r * f.r);
  function syncBattlefields(): void {
    let count = 0;
    let changed = false;
    for (const b of world.battles.values()) {
      if (b.endTick !== null) continue;
      count++;
      if (!fields.some((f) => f.id === b.id)) changed = true;
    }
    if (!changed && count === fields.length) return;
    const next: typeof fields = [];
    for (const b of world.battles.values()) if (b.endTick === null) next.push({ id: b.id, x: b.x, y: b.y, r: b.radius });
    for (const f of [...fields, ...next]) {
      if (fields.some((o) => o.id === f.id) && next.some((o) => o.id === f.id)) continue;
      markDirtyRect(world, Math.max(0, Math.floor(f.x - f.r)), Math.max(0, Math.floor(f.y - f.r)), Math.min(W - 1, Math.ceil(f.x + f.r)), Math.min(world.height_ - 1, Math.ceil(f.y + f.r)));
    }
    fields = next;
  }

  // Maps larger than the biggest preset would need gigabytes of meshes if every chunk were kept, so they
  // are streamed: only chunks around the camera are built, and those left far behind are freed.
  const totalChunks = chunksX * chunksY;
  const stale = totalChunks > 420 ? new Uint8Array(totalChunks).fill(1) : null;
  const live = new Set<number>();
  let streamFrame = 0;
  function processStream(need: Uint8Array): void {
    for (const ci of world.dirtyChunks) if (ci >= 0 && ci < totalChunks) need[ci] = 1;
    world.dirtyChunks.clear();
    const fx = rig.x / CHUNK - 0.5;
    const fy = rig.y / CHUNK - 0.5;
    // ground the screen can reach from its centre (the 30-degree pitch doubles the vertical reach), plus
    // a margin for mountains leaning into view
    const reach = Math.ceil((Math.max(rig.wa / 2, rig.ha) / rig.ppu + Math.max(44, voxels?.tallest ?? 0)) / CHUNK);
    const todo: number[] = [];
    let fresh = false;
    for (let cy = Math.max(0, Math.floor(fy - reach)); cy <= Math.min(chunksY - 1, Math.ceil(fy + reach)); cy++) {
      for (let cx = Math.max(0, Math.floor(fx - reach)); cx <= Math.min(chunksX - 1, Math.ceil(fx + reach)); cx++) {
        const ci = cy * chunksX + cx;
        if (!need[ci] || (cx - fx) ** 2 + (cy - fy) ** 2 > reach * reach) continue;
        todo.push(ci);
        if (!live.has(ci)) fresh = true;
      }
    }
    const dist2 = (ci: number): number => ((ci % chunksX) - fx) ** 2 + (((ci / chunksX) | 0) - fy) ** 2;
    let done = 0;
    if (todo.length) {
      infoCache.clear();
      todo.sort((a, b) => dist2(a) - dist2(b));
      const budget = fresh ? 30 : 7;
      const t0 = performance.now();
      for (const ci of todo) {
        applyChunk(ci, buildChunk({ world, lib, mode, info: infoOf, cleared: onBattlefield, sceneryAge, real, voxels }, ci % chunksX, (ci / chunksX) | 0));
        need[ci] = 0;
        live.add(ci);
        builtChunks++;
        done++;
        if (performance.now() - t0 > budget) break;
      }
    }
    // now and then, free what has been left well behind
    if (++streamFrame % 30 === 0) {
      const keep = (reach + 3) ** 2;
      for (const ci of live) {
        if (dist2(ci) <= keep) continue;
        const rec = chunks[ci];
        if (rec) {
          setMesh(rec, 'terrain', null);
          setMesh(rec, 'decor', null);
          setMesh(rec, 'blocks', null);
          setMesh(rec, 'water', null);
        }
        chunks[ci] = undefined;
        live.delete(ci);
        need[ci] = 1;
        done++;
      }
    }
    if (done) {
      fireLists = [];
      for (const ci of live) {
        const r = chunks[ci];
        if (r && r.fires.length) fireLists.push(r.fires);
      }
      overlays.heightsChanged();
    }
  }

  function processDirty(): void {
    if (stale) return processStream(stale);
    const dirty = world.dirtyChunks;
    if (dirty.size === 0) return;
    infoCache.clear();
    const budget = builtChunks < chunksX * chunksY ? 38 : 7;
    const t0 = performance.now();
    const tx = rig.x / CHUNK - 0.5;
    const ty = rig.y / CHUNK - 0.5;
    let done = 0;
    while (dirty.size > 0) {
      let best = -1;
      let bd = Infinity;
      for (const ci of dirty) {
        if (ci < 0 || ci >= chunksX * chunksY) {
          dirty.delete(ci);
          continue;
        }
        const dx = (ci % chunksX) - tx;
        const dy = ((ci / chunksX) | 0) - ty;
        const d = dx * dx + dy * dy;
        if (d < bd) {
          bd = d;
          best = ci;
        }
      }
      if (best < 0) break;
      dirty.delete(best);
      const g = buildChunk({ world, lib, mode, info: infoOf, cleared: onBattlefield, sceneryAge, real, voxels }, best % chunksX, (best / chunksX) | 0);
      applyChunk(best, g);
      builtChunks++;
      done++;
      if (performance.now() - t0 > budget) break;
    }
    if (done) {
      fireLists = [];
      for (const r of chunks) if (r && r.fires.length) fireLists.push(r.fires);
      overlays.heightsChanged();
    }
  }

  // ---------------------------------------------------------------- dirtying from sim events
  function dirtySettlement(s: Settlement | undefined): void {
    if (!s) return;
    for (const i of s.tiles) markDirtyIndex(world, i);
    markDirtyIndex(world, s.y * W + s.x);
  }
  function dirtyRealm(realmId: number | null | undefined): void {
    if (realmId === null || realmId === undefined) return;
    for (const r of realmTree(world, topLiege(world, realmId))) {
      for (const sid of r.settlementIds) dirtySettlement(world.settlements.get(sid));
    }
  }
  function subscribe(): void {
    const ev = ctx.events;
    unsubs.push(ev.on('effect', (spec) => effects.spawn(spec)));
    unsubs.push(ev.on('settlementTransferred', (e) => {
      dirtySettlement(world.settlements.get(e.settlementId));
      dirtyRealm(e.toRealmId);
      dirtyRealm(e.fromRealmId);
    }));
    unsubs.push(ev.on('settlementCultureChanged', (e) => dirtySettlement(world.settlements.get(e.settlementId))));
    unsubs.push(ev.on('cultureEraAdvanced', (e) => {
      if (techAgeOfEra(e.era) === 0) return; // pre-industrial eras look alike
      for (const s of world.settlements.values()) if (dominant(s.cultures) === e.cultureId) dirtySettlement(s);
    }));
    unsubs.push(ev.on('settlementReligionChanged', (e) => dirtySettlement(world.settlements.get(e.settlementId))));
    unsubs.push(ev.on('vassalageChanged', (e) => {
      dirtyRealm(e.realmId);
      dirtyRealm(e.oldLiegeId);
      dirtyRealm(e.newLiegeId);
    }));
    unsubs.push(ev.on('realmDestroyed', (e) => {
      dirtyRealm(e.absorbedById);
      // settlements of a destroyed realm may still carry its id for a moment
      for (const s of world.settlements.values()) {
        const r = world.realms.get(s.realmId);
        if (!r || r.destroyedTick !== null) dirtySettlement(s);
      }
    }));
    unsubs.push(ev.on('rulerChanged', (e) => dirtyRealm(e.realmId)));
  }

  // ---------------------------------------------------------------- blit pass
  const blitMat = createBlitMaterial();
  const blitScene = new THREE.Scene();
  const blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const m = new THREE.Mesh(g, blitMat);
    m.frustumCulled = false;
    blitScene.add(m);
  }
  blitMat.uniforms.uNear.value = CAM_NEAR;
  blitMat.uniforms.uFar.value = CAM_FAR;

  function pickPixelScale(wd: number): number {
    return wd < 1000 ? 2 : wd > 2900 ? 4 : 3;
  }

  let lastCw = -1;
  let lastCh = -1;
  let lastDpr = -1;

  function resize(): void {
    if (!container || !canvas || !glr) return;
    const dpr = window.devicePixelRatio || 1;
    lastCw = container.clientWidth;
    lastCh = container.clientHeight;
    lastDpr = dpr;
    const wd = Math.max(1, Math.floor(container.clientWidth * dpr));
    const hd = Math.max(1, Math.floor(container.clientHeight * dpr));
    const ps = pickPixelScale(wd);
    glr.setPixelRatio(1);
    glr.setSize(wd, hd, false);
    rig.setViewport(wd, hd, ps);
    if (!rt || rt.width !== rig.wa || rt.height !== rig.ha) {
      if (rt) rt.dispose();
      const half = glr.extensions.has('EXT_color_buffer_float') || glr.extensions.has('EXT_color_buffer_half_float');
      rt = new THREE.WebGLRenderTarget(rig.wa, rig.ha, {
        type: half ? THREE.HalfFloatType : THREE.UnsignedByteType,
        format: THREE.RGBAFormat,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthBuffer: true,
        depthTexture: new THREE.DepthTexture(rig.wa, rig.ha),
        generateMipmaps: false,
      });
      blitMat.uniforms.tColor.value = rt.texture;
      blitMat.uniforms.tDepth.value = rt.depthTexture;
    }
  }

  const cssPerArt = (): number => (canvas && container ? (rig.ps * container.clientWidth) / Math.max(1, canvas.width) : 1);

  // ---------------------------------------------------------------- selection
  let selRef: EntityRef | null = null;
  let ringTarget: { type: 'army' | 'unit'; id: number } | null = null;
  const ringPose = { x: 0, y: 0, z: 0 };

  function refreshSelection(): void {
    ringTarget = null;
    overlays.ringOn = false;
    let tiles: number[] | null = null;
    const ref = selRef;
    if (ref) {
      switch (ref.type) {
        case 'settlement':
          tiles = world.settlements.get(ref.id)?.tiles.slice() ?? null;
          break;
        case 'realm': {
          tiles = [];
          for (const r of realmTree(world, ref.id)) {
            for (const sid of r.settlementIds) {
              const s = world.settlements.get(sid);
              if (s) for (const i of s.tiles) tiles.push(i);
            }
          }
          break;
        }
        case 'character': {
          const c = world.characters.get(ref.id);
          const realm = c ? world.realms.get((c.rulerOf ?? c.realmId) as number) : undefined;
          const cap = realm ? world.settlements.get(realm.capitalId) : undefined;
          tiles = cap ? cap.tiles.slice() : null;
          break;
        }
        case 'battle': {
          // a ring of tiles at the battlefield radius
          const b = world.battles.get(ref.id);
          if (b) {
            tiles = [];
            const r0 = Math.max(1, b.radius - 1.1);
            const r1 = b.radius + 0.4;
            forEachInRadius(world, Math.round(b.x), Math.round(b.y), r1, (x, y, i) => {
              const d = Math.hypot(x - b.x, y - b.y);
              if (d >= r0 && d <= r1) tiles!.push(i);
            });
          }
          break;
        }
        case 'army':
        case 'unit':
          ringTarget = { type: ref.type, id: ref.id };
          overlays.ringOn = true;
          break;
      }
    }
    overlays.setSelectionTiles(tiles);
  }

  // ---------------------------------------------------------------- picking & projection
  const gp = { x: 0, z: 0 };
  const so = { x: 0, y: 0 };

  function clientToArt(clientX: number, clientY: number, out: { x: number; y: number }): boolean {
    if (!canvas) return false;
    const r = canvas.getBoundingClientRect();
    if (r.width < 1) return false;
    const k = canvas.width / r.width / rig.ps;
    out.x = (clientX - r.left - r.width / 2) * k;
    out.y = -(clientY - r.top - r.height / 2) * k;
    return true;
  }

  function pickTile(clientX: number, clientY: number): TilePos | null {
    if (!clientToArt(clientX, clientY, so)) return null;
    const top = MAX_HEIGHT * HEIGHT_STEP + 0.3;
    for (let y = top; y >= BASE_Y; y -= 0.13) {
      rig.groundFromScreen(so.x, so.y, y, gp);
      const tx = Math.round(gp.x);
      const tz = Math.round(gp.z);
      if (tx < 0 || tz < 0 || tx >= W || tz >= H) continue;
      if (y <= topY(world, tz * W + tx)) return { x: tx, y: tz };
    }
    return null;
  }
  rig.planeYAt = (cx, cy) => {
    const t = pickTile(cx, cy);
    return t ? topY(world, t.y * W + t.x) : REF_Y;
  };

  function groundY(x: number, y: number): number {
    const tx = Math.max(0, Math.min(W - 1, Math.round(x)));
    const ty = Math.max(0, Math.min(H - 1, Math.round(y)));
    return topY(world, ty * W + tx);
  }

  // ---------------------------------------------------------------- API
  const api: RendererApi = {
    mount(el) {
      container = el;
      canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;image-rendering:pixelated;touch-action:none;outline:none';
      el.appendChild(canvas);
      glr = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
      glr.outputColorSpace = THREE.SRGBColorSpace;
      glr.setClearColor(0x000000, 0);
      glr.autoClear = true;
      labels = new Labels(world, rig, cssPerArt);
      el.appendChild(labels.root);
      rig.attach(canvas);
      subscribe();
      markAllDirty(world);
      // initial view
      let fx = (W - 1) / 2;
      let fy = (H - 1) / 2;
      for (const s of world.settlements.values()) {
        fx = s.x;
        fy = s.y;
        break;
      }
      rig.x = fx;
      rig.y = fy;
      rig.zoomIdx = DEFAULT_ZOOM;
      mounted = true;
      resize();
    },

    render(dtIn) {
      if (!mounted || !glr || !canvas || !rt) return;
      if (container && (container.clientWidth !== lastCw || container.clientHeight !== lastCh || (window.devicePixelRatio || 1) !== lastDpr)) resize();
      const dt = Math.max(0, Math.min(0.1, dtIn));
      time += dt;
      rig.tick(dt);
      setLightFromYaw(shared, rig.yaw);
      shared.uTime.value = time;

      // periodic refresh of data-driven map modes
      if (mode === 'population' || mode === 'unrest') {
        popTimer += dt;
        if (popTimer > 1) {
          popTimer = 0;
          popCycle = (popCycle + 1) % 6;
          for (let ci = popCycle; ci < chunksX * chunksY; ci += 6) world.dirtyChunks.add(ci);
        }
      }
      syncBattlefields();
      processDirty();
      battlefield.update(dt, time, rig);
      if (labels) labels.battles = battlefield.labels;
      movers.update(dt, time);
      flames.update(world, fireLists, time);
      if (selRef) {
        selTimer += dt;
        if (selTimer > 1.2) {
          selTimer = 0;
          refreshSelection();
        }
      }
      overlays.setPpu(rig.ppu);
      overlays.update(time, ringTarget && movers.pose(ringTarget.type, ringTarget.id, ringPose) ? ringPose : null);
      effects.update({ dt, camera: rig.camera, groundY });
      const sh = effects.shake();
      rig.prepare(sh ? (Math.random() - 0.5) * 2 * sh : 0, sh ? (Math.random() - 0.5) * 2 * sh : 0);

      glr.setRenderTarget(rt);
      glr.clear();
      glr.render(scene, rig.camera);
      glr.setRenderTarget(null);
      const u = blitMat.uniforms;
      u.uArt.value.set(rt.width, rt.height);
      u.uDev.value.set(rig.wd, rig.hd);
      u.uShift.value.set(rig.shiftX, rig.shiftY);
      u.uPS.value = rig.ps;
      u.uFlash.value = effects.flash();
      u.uGrad.value = 1.732 / rig.ppu;
      glr.render(blitScene, blitCam);
      labels?.update(mode);
    },

    resize,
    pickTile,

    setMapMode(m) {
      if (m === mode) return;
      mode = m;
      markAllDirty(world);
    },
    getMapMode: () => mode,

    setCursor(tile, radius = 0, color = 0xffffff) {
      overlays.setCursor(tile, radius, color);
    },

    setSelection(ref) {
      selRef = ref;
      selTimer = 0;
      refreshSelection();
    },

    focus(x, y, instant) {
      rig.focus(x, y, !!instant);
    },

    getCamera(): CameraState {
      return { x: rig.x, y: rig.y, zoom: rig.zoomIdx, rotation: rig.rotation };
    },

    setCamera(s) {
      if (s.zoom !== undefined) rig.setZoom(s.zoom);
      if (s.rotation !== undefined) {
        rig.setRotation(s.rotation);
        rig.rotAnim = rig.rotTarget;
      }
      if (s.x !== undefined) rig.x = s.x;
      if (s.y !== undefined) rig.y = s.y;
      rig.focus(rig.x, rig.y, true);
    },

    tileToScreen(x, y) {
      if (!canvas) return null;
      const tx = Math.max(0, Math.min(W - 1, Math.round(x)));
      const ty = Math.max(0, Math.min(H - 1, Math.round(y)));
      rig.screenOffset(x, topY(world, ty * W + tx), y, so);
      const r = canvas.getBoundingClientRect();
      const k = cssPerArt();
      const px = r.left + r.width / 2 + so.x * k;
      const py = r.top + r.height / 2 - so.y * k;
      if (px < r.left || py < r.top || px > r.right || py > r.bottom) return null;
      return { x: px, y: py };
    },

    canvas: () => canvas!,

    dispose() {
      mounted = false;
      for (const u of unsubs) u();
      unsubs.length = 0;
      rig.detach();
      labels?.dispose();
      movers.dispose();
      battlefield.dispose();
      flames.dispose();
      overlays.dispose();
      effects.dispose();
      for (const rec of chunks) {
        if (!rec) continue;
        rec.terrain?.geometry.dispose();
        rec.decor?.geometry.dispose();
        rec.blocks?.geometry.dispose();
        rec.water?.geometry.dispose();
      }
      chunkGroup.clear();
      terrainMat.dispose();
      decorMat.dispose();
      objMat.dispose();
      waterMat.dispose();
      blitMat.dispose();
      rt?.dispose();
      rt = null;
      glr?.dispose();
      glr?.forceContextLoss();
      canvas?.remove();
      canvas = null;
      glr = null;
    },
  };
  return api;
}
