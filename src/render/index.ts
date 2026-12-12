// Render core: low-resolution three.js scene upscaled with nearest filtering (the "3D as pixels" look).
// See ./camera.ts (iso camera + input), ./terrain.ts (chunk meshes), ./movers.ts, ./overlays.ts, ./labels.ts.

import * as THREE from 'three';
import type { Ctx, MapMode, RendererApi, CameraState, RenderSettings } from '../core/api';
import { CHUNK, techAgeOfEra, WATCH_TPS } from '../core/constants';
import { forEachInRadius, markAllDirty, markDirtyIndex, markDirtyRect } from '../core/grid';
import type { EntityRef, Settlement, TilePos } from '../core/types';
import { dominant, realmTree, topLiege } from '../core/util';
import { CameraRig, DEFAULT_ZOOM, REF_Y, ZOOM_LEVELS, CAM_FAR, CAM_NEAR } from './camera';
import { battleCamera } from './battle-camera';
import { BattlePlayback } from './playback';
import { Battlefield, CARD_ZOOM_MAX } from './battles';
import { ChunkStream } from './chunks';
import { Scenery, type SceneryProp } from './scenery';
import { ViewBounds } from './view';
import { createEffectsLayer } from './effects';
import { Labels } from './labels';
import { seasonWeights } from './seasons';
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
import { TownLife } from './townlife';
import { openingView } from './opening';
import { hexRGB, type RGB } from './palette';
import { createRealPlace } from './realplace';
import { createVoxelPlace } from './voxels';
import { TerrainPicker } from './pick';
import { buildChunk, floorY, topY, type ChunkGeo, type TileInfo } from './terrain';

interface ChunkRec {
  terrain: THREE.Mesh | null;
  decor: THREE.Mesh | null;
  water: THREE.Mesh | null;
  blocks: THREE.Mesh | null;
  fires: number[];
  props: SceneryProp[];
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
  let settings: RenderSettings = { quality: 'balanced', motion: true, labels: true, shadows: true };
  let home = { x: 0, y: 0 };
  let homeZoom = DEFAULT_ZOOM;
  let container: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let glr: THREE.WebGLRenderer | null = null;
  let rt: THREE.WebGLRenderTarget | null = null;
  let labels: Labels | null = null;
  let time = 0;
  let battleTime = 0;
  let mounted = false;
  let covered = false;
  let backdropReady = false;
  const view = new ViewBounds();
  let popTimer = 0;
  let popCycle = 0;
  let selTimer = 0;
  const unsubs: Array<() => void> = [];

  // ---------------------------------------------------------------- scene
  const scene = new THREE.Scene();
  const shared = createSharedUniforms();
  const terrainMat = createSolidMaterial(shared, { terrain: true });
  const decorMat = createSolidMaterial(shared, {});
  const sceneryMat = createSolidMaterial(shared, { scenery: true });
  const scenery = new Scenery(lib, sceneryMat);
  scene.add(scenery.group);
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
  const playback = new BattlePlayback(world);
  const battlefield = new Battlefield({ world, fx: effects }, lib, objMat);
  const movers = new Movers({ world, view, realmColor: realmRGB, faithColor: faithRGB, hideArmy: (id) => battlefield.activeArmies.has(id) }, lib, objMat);
  const flames = new Flames(lib, objMat);
  const life = new TownLife(world, objMat);
  const overlays = new Overlays(world);
  scene.add(life.group, movers.group, battlefield.group, flames.group, overlays.group, effects.group);

  // a real place's standing town is the present day's: draw it in the Information Age look
  const sceneryAge = world.geo?.kind === 'local' ? 2 : 0;
  const real = createRealPlace(world, floorY);
  const voxels = createVoxelPlace(world);
  // one tile is one metre in a block world: it needs to be seen from much further out
  if (voxels) rig.levels = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32];
  rig.groundHeight = groundY;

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
        x: s.x, y: s.y, era: culture?.era ?? 0,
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
  const fireLists: number[][] = [];
  const placements: SceneryProp[][] = [];
  const stream = new ChunkStream(world, view, real, voxels);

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
    const rec = (chunks[ci] ??= { terrain: null, decor: null, water: null, blocks: null, fires: [], props: [] });
    setMesh(rec, 'terrain', g.terrain);
    setMesh(rec, 'decor', g.decor);
    setMesh(rec, 'blocks', g.blocks);
    setMesh(rec, 'water', g.water);
    rec.fires = g.fires;
    rec.props = g.props;
  }

  // Keep nearby buildings available for per-instance cutaways. Only the baked
  // geometry of imported landmarks and block worlds needs a chunk rebuild.
  let fieldChanged = false;
  let fields: { id: number; x: number; y: number; r: number }[] = [];
  const onBattlefield = (x: number, y: number): boolean => fields.some((f) => (f.x - x) ** 2 + (f.y - y) ** 2 <= f.r * f.r);
  const nearField = (x: number, z: number): boolean => fields.some(f => (f.x - x) ** 2 + (f.y - z) ** 2 <= (f.r + 5.5) ** 2);
  function syncBattlefields(): void {
    const shown = playback.fields;
    if (shown.length === fields.length && shown.every((b, i) => fields[i].id === b.id)) return;
    const next = shown.map(b => ({ id: b.id, x: b.x, y: b.y, r: b.radius }));
    fieldChanged = true;
    if (real || voxels) for (const f of [...fields, ...next]) {
      if (fields.some((o) => o.id === f.id) && next.some((o) => o.id === f.id)) continue;
      markDirtyRect(world, Math.max(0, Math.floor(f.x - f.r)), Math.max(0, Math.floor(f.y - f.r)), Math.min(W - 1, Math.ceil(f.x + f.r)), Math.min(world.height_ - 1, Math.ceil(f.y + f.r)));
    }
    fields = next;
  }

  function freeChunk(i: number): void {
    const rec = chunks[i];
    if (!rec) return;
    setMesh(rec, 'terrain', null);
    setMesh(rec, 'decor', null);
    setMesh(rec, 'blocks', null);
    setMesh(rec, 'water', null);
    chunks[i] = undefined;
  }

  function rebuildChunk(i: number): void {
    applyChunk(i, buildChunk({ world, mode, info: infoOf, cleared: onBattlefield, sceneryAge, real, voxels }, i % chunksX, (i / chunksX) | 0));
  }

  function processDirty(): void {
    view.set(rig);
    infoCache.clear();
    if (!stream.process(rig, rebuildChunk, freeChunk) && !fieldChanged) return;
    fieldChanged = false;
    fireLists.length = 0;
    placements.length = 0;
    for (const i of stream.visible) {
      const rec = chunks[i];
      if (!rec) continue;
      if (rec.fires.length) fireLists.push(rec.fires);
      if (rec.props.length) placements.push(rec.props);
    }
    scenery.update(view, rig.zoom, placements, life, fields.length ? nearField : undefined);
    if (stream.terrainChanged) overlays.heightsChanged();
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
    unsubs.push(ev.on('battleStep', (b) => playback.record(b)));
    unsubs.push(ev.on('effect', (spec) => {
      // The strategic battle signal invents a dust cloud and arrows at the
      // field centre. Close up, only show effects from the actual formations.
      if (spec.kind !== 'battle' || rig.zoom <= CARD_ZOOM_MAX) effects.spawn(spec);
    }));
    unsubs.push(ev.on('settlementTransferred', (e) => {
      dirtySettlement(world.settlements.get(e.settlementId));
      dirtyRealm(e.toRealmId);
      dirtyRealm(e.fromRealmId);
    }));
    unsubs.push(ev.on('settlementCultureChanged', (e) => dirtySettlement(world.settlements.get(e.settlementId))));
    unsubs.push(ev.on('cultureEraAdvanced', (e) => {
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

  // Keep the colour, depth and outline work at art resolution. The compositor scales the final
  // pixels once, instead of running the same fragment shader up to sixteen times per art pixel.
  function pickPixelScale(wd: number): number {
    if (settings.quality === 'fast') return Math.max(3, Math.ceil(wd / 640), Math.round(lastDpr * 2.4));
    if (settings.quality === 'fine') return Math.max(1, Math.ceil(wd / 1600), Math.round(lastDpr));
    return Math.max(2, Math.ceil(wd / 960), Math.round(lastDpr * 1.5));
  }

  let lastCw = -1;
  let lastCh = -1;
  let lastDpr = -1;

  function resize(): void {
    backdropReady = false;
    if (!container || !canvas || !glr) return;
    const dpr = window.devicePixelRatio || 1;
    lastCw = container.clientWidth;
    lastCh = container.clientHeight;
    lastDpr = dpr;
    const wd = Math.max(1, Math.floor(container.clientWidth * dpr));
    const hd = Math.max(1, Math.floor(container.clientHeight * dpr));
    const ps = pickPixelScale(wd);
    rig.density = lastDpr * (lastCw < 900 ? 2 : 3) / ps;
    rig.setViewport(wd, hd, ps);
    glr.setSize(rig.wa, rig.ha, false);
    canvas.style.width = (rig.wa * ps / dpr) + 'px';
    canvas.style.height = (rig.ha * ps / dpr) + 'px';
    canvas.style.left = (Math.round((wd - rig.wa * ps) / 2) / dpr) + 'px';
    canvas.style.top = (Math.round((hd - rig.ha * ps) / 2) / dpr) + 'px';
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

  const cssPerArt = (): number => rig.ps / lastDpr;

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
          if (playback.watching?.id === ref.id) break;
          // A ring of tiles at the battlefield radius in the strategic view.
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
  const picker = new TerrainPicker(world, rig);
  const so = { x: 0, y: 0 };

  function clientToArt(clientX: number, clientY: number, out: { x: number; y: number }): boolean {
    if (!container) return false;
    const r = container.getBoundingClientRect();
    if (r.width < 1) return false;
    const k = 1 / cssPerArt();
    out.x = (clientX - r.left - r.width / 2) * k;
    out.y = -(clientY - r.top - r.height / 2) * k;
    return true;
  }

  function pickTile(clientX: number, clientY: number, buildings = false): TilePos | null {
    if (!clientToArt(clientX, clientY, so)) return null;
    return picker.pick(so.x, so.y, buildings ? scenery : undefined);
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
    configure(next) {
      backdropReady = false;
      const qualityChanged = settings.quality !== next.quality;
      settings = { ...next };
      rig.reducedMotion = !settings.motion;
      blitMat.uniforms.uShade.value = settings.shadows && settings.quality !== 'fast' ? 1 : 0;
      if (labels) labels.root.hidden = !settings.labels;
      if (qualityChanged) resize();
    },
    setLabelObstacles(bounds) {
      backdropReady = false;
      if (labels) labels.obstacles = bounds;
    },
    setInput({ blocked, painting }) {
      if (blocked !== undefined) {
        covered = blocked;
        backdropReady = false;
        rig.setBlocked(blocked);
      }
      if (painting !== undefined) rig.painting = painting;
    },
    navigate(action) {
      if (action === 'home') {
        rig.setRotation(0);
        rig.setZoom(homeZoom);
        rig.focus(home.x, home.y, true);
      } else if (action === 'left' || action === 'right') rig.rotate(action === 'left' ? -1 : 1);
      else rig.zoomAt(action === 'in' ? 1 : -1);
    },
    viewCorners() {
      const hw = rig.wd / (2 * rig.ps), hh = rig.hd / (2 * rig.ps);
      return [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]].map(([u, v]) => {
        const p = rig.groundFromScreen(u, v, rig.lookY, { x: 0, z: 0 });
        return { x: p.x, y: p.z };
      });
    },
    mount(el) {
      container = el;
      canvas = document.createElement('canvas');
      canvas.style.cssText = 'position:absolute;display:block;image-rendering:pixelated;touch-action:none;outline:none';
      el.style.overflow = 'hidden';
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
      home = openingView(world);
      rig.focus(home.x, home.y, true);
      rig.zoomIdx = voxels ? 3 : world.geo?.kind === 'local' ? 5 : world.settlements.size
        ? (el.clientWidth < 600 ? DEFAULT_ZOOM - 1 : DEFAULT_ZOOM) : 4;
      homeZoom = rig.zoomIdx;
      mounted = true;
      resize();
    },

    watchBattle(id) {
      playback.watch(id);
      battlefield.highlight = null;
      if (labels) labels.highlight = null;
    },
    highlightRegiment(id) {
      const b = playback.watching;
      battlefield.highlight = b && id !== null ? { field: b.id, regiment: id } : null;
      if (labels) labels.highlight = id;
    },
    pickRegiment(x, y, battleId) {
      const b = battleId === undefined ? playback.watching : playback.view(battleId);
      if (!b || b.endTick !== null || !clientToArt(x, y, so)) return null;
      return labels?.pick(x, y, b.id) ?? battlefield.pick(b, rig, so.x, so.y, 12 / cssPerArt());
    },
    battleView: (id) => playback.view(id),
    battleTimeline: () => playback.timeline(),
    battleReview: () => playback.review(),
    seekBattle(position) {
      backdropReady = false;
      const b = playback.watching;
      if (!b || !playback.timeline()) return;
      playback.seek(position);
      battlefield.rewind(b.id);
      effects.clearTransient();
    },
    focusBattle(b, bounds, fit, regiment = null) {
      const target = battleCamera(rig, b, bounds, cssPerArt(), fit, regiment);
      if (!fit && Math.hypot(target.x - rig.x, target.y - rig.y) < (regiment === null ? 0.52 : 0.015)) return false;
      if (fit) rig.setZoom(target.zoom);
      rig.focus(target.x, target.y, false, target.elevation);
      return true;
    },

    render(dtIn, daysPerSecond = 3) {
      if (!mounted || !glr || !canvas || !rt) return;
      if (container && (container.clientWidth !== lastCw || container.clientHeight !== lastCh || (window.devicePixelRatio || 1) !== lastDpr)) resize();
      // A paused menu needs only the last complete map image. Keep draining
      // the chunk queue on startup and redraw after edits, resize or settings changes.
      const backdrop = covered && daysPerSecond === 0;
      if (backdrop && backdropReady && !stream.busy && !world.dirtyChunks.size) return;
      backdropReady = backdrop;
      const dt = Math.max(0, Math.min(0.1, dtIn));
      time += dt;
      rig.tick(dt);
      setLightFromYaw(shared, rig.yaw);
      if (settings.motion) shared.uTime.value = time;
      if (mode === 'terrain' && settings.motion && !real && !voxels) {
        seasonWeights(shared.uSeason.value, world.tick, daysPerSecond);
      } else shared.uSeason.value.set(0, 0);

      // periodic refresh of data-driven map modes
      if (mode === 'population' || mode === 'unrest') {
        popTimer += dt;
        if (popTimer > 1) {
          popTimer = 0;
          popCycle = (popCycle + 1) % 6;
          for (let ci = popCycle; ci < chunksX * chunksY; ci += 6) world.dirtyChunks.add(ci);
        }
      }
      // Map fights, Watch and replay share a clock. Limit visual time at
      // fast-forward speeds so short-lived poses and effects stay legible.
      const battleDt = dt * Math.min(4, daysPerSecond / WATCH_TPS);
      battleTime += battleDt;
      playback.advance(dt, daysPerSecond);
      syncBattlefields();
      processDirty();
      const detailed = rig.zoom > CARD_ZOOM_MAX;
      scenery.cutAway(world, rig.yaw, playback.fields);
      battlefield.update(battleDt, battleTime, rig, playback.fields, playback.usesSteps);
      playback.visible(battlefield.labels, detailed);
      if (labels) labels.battles = battlefield.labels;
      movers.update(dt, time, rig.zoom, settings.motion);
      flames.update(world, fireLists, time, playback.finishing);
      life.update(time, settings.motion && settings.quality !== 'fast' && mode === 'terrain' && !voxels && !real && rig.zoom >= 24);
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
      const sh = settings.motion ? effects.shake() : 0;
      rig.prepare(sh ? (Math.random() - 0.5) * 2 * sh : 0, sh ? (Math.random() - 0.5) * 2 * sh : 0);

      glr.setRenderTarget(rt);
      glr.render(scene, rig.camera);
      glr.setRenderTarget(null);
      const u = blitMat.uniforms;
      u.uArt.value.set(rt.width, rt.height);
      const shift = 'translate(' + (-rig.shiftX / lastDpr) + 'px,' + (rig.shiftY / lastDpr) + 'px)';
      if (canvas.style.transform !== shift) canvas.style.transform = shift;
      u.uFlash.value = settings.motion ? effects.flash() : 0;
      u.uGrad.value = 1.732 / rig.ppu;
      glr.render(blitScene, blitCam);
      if (settings.labels) labels?.update(mode, detailed, playback.watching);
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
      backdropReady = false;
      selRef = ref;
      selTimer = 0;
      refreshSelection();
    },

    focus(x, y, instant) {
      backdropReady = false;
      rig.focus(x, y, !!instant);
    },

    getCamera(): CameraState {
      return { x: rig.x, y: rig.y, zoom: rig.zoomIdx, rotation: rig.rotation, elevation: rig.lookY };
    },

    setCamera(s) {
      backdropReady = false;
      if (s.zoom !== undefined) rig.setZoom(s.zoom);
      if (s.rotation !== undefined) {
        rig.setRotation(s.rotation);
        rig.rotAnim = rig.rotTarget;
      }
      if (s.x !== undefined || s.y !== undefined) rig.focus(s.x ?? rig.x, s.y ?? rig.y, true);
      if (s.elevation !== undefined && Number.isFinite(s.elevation)) rig.lookY = s.elevation;
    },

    tileToScreen(x, y) {
      if (!container) return null;
      const tx = Math.max(0, Math.min(W - 1, Math.round(x)));
      const ty = Math.max(0, Math.min(H - 1, Math.round(y)));
      rig.screenOffset(x, topY(world, ty * W + tx), y, so);
      const r = container.getBoundingClientRect();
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
      scenery.dispose();
      lib.dispose();
      battlefield.dispose();
      flames.dispose();
      life.dispose();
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
      sceneryMat.dispose();
      objMat.dispose();
      waterMat.dispose();
      (blitScene.children[0] as THREE.Mesh).geometry.dispose();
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
