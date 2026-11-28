// Battlefield layer: draws every Regiment of every Battle in world.battles as a formation of individual
// soldier figures (instanced voxel models), plus arrow volleys, the fallen and clash feedback.
// At far zoom the figures become sub-pixel noise, so each regiment is drawn as a flat unit card instead.
//
// Nothing here runs when world.battles is empty. All hot loops reuse pre-allocated pools.

import * as THREE from 'three';
import type { Battle, Regiment, RegimentKind, World } from '../core/types';
import type { CameraRig } from './camera';
import type { ModelKind, ModelLibrary } from './contract';
import type { BattleFx } from './effects';
import type { BattleLabel } from './labels';
import { BucketSet, type Bucket } from './movers';
import { hexRGB, s2l, type RGB } from './palette';
import { topY } from './terrain';

// ---------------------------------------------------------------- tuning
/** Largest regiment shows at most this many figures. */
const FIGS_PER_BIG_REGIMENT = 36;
/** One battle shows at most this many figures. */
const MAX_BATTLE_FIGS = 900;
/** All battles together. */
const MAX_TOTAL_FIGS = 2500;
const MAX_CORPSES = 700;
const MAX_ARROWS = 600;
/** At this many art-pixels per tile or fewer, regiments are drawn as flat unit cards. */
export const CARD_ZOOM_MAX = 8;
const CORPSE_FADE = 2.2;

interface KindInfo {
  model: ModelKind;
  /** spacing between figures across the front / between ranks (tiles) */
  fs: number;
  rs: number;
  mounted: boolean;
  /** ranks that fight in melee */
  reach: number;
  /** extra looseness (0..1) */
  loose: number;
}
const KINDS: Record<RegimentKind, KindInfo> = {
  infantry: { model: 'soldier_infantry', fs: 0.14, rs: 0.15, mounted: false, reach: 2, loose: 0 },
  spearmen: { model: 'soldier_spear', fs: 0.14, rs: 0.15, mounted: false, reach: 3, loose: 0 },
  archers: { model: 'soldier_archer', fs: 0.16, rs: 0.17, mounted: false, reach: 1, loose: 0.05 },
  skirmishers: { model: 'soldier_skirmisher', fs: 0.17, rs: 0.18, mounted: false, reach: 1, loose: 0.18 },
  cavalry: { model: 'soldier_cavalry', fs: 0.22, rs: 0.3, mounted: true, reach: 1, loose: 0.02 },
  horse_archers: { model: 'soldier_horse_archer', fs: 0.23, rs: 0.3, mounted: true, reach: 1, loose: 0.1 },
  guard: { model: 'soldier_guard', fs: 0.15, rs: 0.16, mounted: false, reach: 2, loose: 0 },
};
const KIND_LIST: RegimentKind[] = ['infantry', 'spearmen', 'archers', 'skirmishers', 'cavalry', 'horse_archers', 'guard'];

export interface BattleEnv {
  world: World;
  fx: BattleFx;
}

// ---------------------------------------------------------------- records
interface Fig {
  x: number;
  y: number;
  h: number;
  ang: number;
  seed: number;
  /** scatter vector used when the formation dissolves */
  sx: number;
  sy: number;
  run: number;
}

interface Reg {
  id: number;
  stamp: number;
  info: KindInfo;
  cx: number;
  cy: number;
  face: number;
  cf: number;
  sf: number;
  cvx: number;
  cvy: number;
  sp: number;
  figs: Fig[];
  alive: number;
  cap: number;
  files: number;
  ranks: number;
  walkPh: number;
  shotAt: number;
  puffT: number;
  dis: number;
  hex: number;
  rgb: RGB;
  stale: boolean;
  first: boolean;
  bx: number;
  by: number;
  gx: number;
  gy: number;
  gAng: number;
  cardW: number;
  cardD: number;
}

interface Bat {
  id: number;
  stamp: number;
  regs: Map<number, Reg>;
  mpf: number;
  seen: Int32Array;
  seenN: number;
  seenPtr: number;
  /** 0 offscreen, 1 cards, 2 figures */
  view: number;
}

interface Corpse {
  on: boolean;
  bid: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  v: number;
  rgb: RGB;
  fade: number;
}

interface Arrow {
  on: boolean;
  t: number;
  T: number;
  sx: number;
  sz: number;
  ex: number;
  ez: number;
  sy: number;
  ey: number;
  apex: number;
  yaw: number;
  dist: number;
}

const TAU = Math.PI * 2;
const wrapPi = (a: number): number => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
};
const frac = (v: number): number => v - Math.floor(v);
const lin3 = (c: RGB): RGB => [s2l(c[0]), s2l(c[1]), s2l(c[2])];
const GREY_HEX = 0x9a9a9a;

/** Flat unit cards for far zoom: outline, fill, facing marker. Three instanced boxes. */
class CardSet {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private n = [0, 0, 0];
  private cap = 256;
  constructor() {
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.InstancedMesh(geo, mat, this.cap);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      this.meshes.push(m);
      this.group.add(m);
    }
  }
  begin(): void {
    this.n[0] = this.n[1] = this.n[2] = 0;
  }
  add(layer: number, x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, rgb: RGB, k = 1): void {
    const i = this.n[layer];
    if (i >= this.cap) return;
    this.n[layer]++;
    const m = this.meshes[layer].instanceMatrix.array as Float32Array;
    const o = i * 16;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    m[o] = c * sx; m[o + 1] = 0; m[o + 2] = -s * sx; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s * sz; m[o + 9] = 0; m[o + 10] = c * sz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const ca = this.meshes[layer].instanceColor!.array as Float32Array;
    ca[i * 3] = rgb[0] * k; ca[i * 3 + 1] = rgb[1] * k; ca[i * 3 + 2] = rgb[2] * k;
  }
  end(): void {
    for (let l = 0; l < 3; l++) {
      const m = this.meshes[l];
      m.count = this.n[l];
      m.visible = this.n[l] > 0;
      if (this.n[l] > 0) {
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.needsUpdate = true;
      }
    }
  }
  dispose(): void {
    this.meshes[0].geometry.dispose();
    (this.meshes[0].material as THREE.Material).dispose();
    for (const m of this.meshes) m.dispose();
    this.group.clear();
  }
}

const tmp = { x: 0, y: 0 };
const tmp2 = { x: 0, y: 0 };

export class Battlefield {
  readonly group = new THREE.Group();
  /** Captions for the label overlay (reused every frame). */
  readonly labels: BattleLabel[] = [];
  /** Armies currently inside an active battle: the strategic army model is hidden for them. */
  readonly activeArmies = new Set<number>();

  private buckets: BucketSet;
  private cards = new CardSet();
  private states = new Map<number, Bat>();
  private stamp = 0;
  private foot: Bucket[][] = [];
  private general: Bucket[] = [];
  private corpseB: Bucket[] = [];
  private bannerB: Bucket;
  private arrowB: Bucket;
  private corpses: Corpse[] = [];
  private corpsePtr = 0;
  private corpseUsed = 0;
  private arrows: Arrow[] = [];
  private arrowUsed = 0;
  private puffBudget = 0;
  private hadAny = false;
  private white: RGB = [1, 1, 1];
  private dark: RGB = [0.16, 0.12, 0.1];

  constructor(private env: BattleEnv, lib: ModelLibrary, mat: THREE.Material) {
    this.buckets = new BucketSet(this.group, lib, mat);
    const bs = this.buckets;
    for (const k of KIND_LIST) this.foot.push([0, 1, 2].map((p) => bs.get(KINDS[k].model, p)));
    this.general = [0, 1, 2].map((p) => bs.get('soldier_general', p));
    this.corpseB = [0, 1, 2].map((p) => bs.get('corpse', p));
    this.bannerB = bs.get('regiment_banner', 0);
    this.arrowB = bs.get('arrow', 0);
    this.group.add(this.cards.group);
    for (let i = 0; i < MAX_CORPSES; i++) this.corpses.push({ on: false, bid: 0, x: 0, y: 0, z: 0, yaw: 0, v: 0, rgb: [1, 1, 1], fade: -1 });
    for (let i = 0; i < MAX_ARROWS; i++) this.arrows.push({ on: false, t: 0, T: 1, sx: 0, sz: 0, ex: 0, ez: 0, sy: 0, ey: 0, apex: 0, yaw: 0, dist: 1 });
  }

  // ---------------------------------------------------------------- helpers
  private hAt(x: number, y: number): number {
    const w = this.env.world;
    const ix = x < 0 ? 0 : x > w.width - 1 ? w.width - 1 : Math.round(x);
    const iy = y < 0 ? 0 : y > w.height_ - 1 ? w.height_ - 1 : Math.round(y);
    return topY(w, iy * w.width + ix);
  }

  private capFor(b: Bat, startMen: number, men: number): number {
    return Math.max(2, Math.ceil(Math.max(startMen, men, 1) / b.mpf));
  }

  private makeBat(b: Battle): Bat {
    let used = 0;
    for (const s of this.states.values()) for (const r of s.regs.values()) used += r.cap;
    const limit = Math.max(80, Math.min(MAX_BATTLE_FIGS, MAX_TOTAL_FIGS - used));
    let maxStart = 1;
    for (const r of b.regiments) maxStart = Math.max(maxStart, r.startMen, r.men);
    let mpf = Math.max(1, Math.ceil(maxStart / FIGS_PER_BIG_REGIMENT));
    for (let guard = 0; guard < 60; guard++) {
      let total = 0;
      for (const r of b.regiments) total += Math.max(2, Math.ceil(Math.max(r.startMen, r.men, 1) / mpf));
      if (total <= limit) break;
      mpf = Math.ceil(mpf * 1.15) + 1;
    }
    const bat: Bat = { id: b.id, stamp: 0, regs: new Map(), mpf, seen: new Int32Array(64), seenN: 0, seenPtr: 0, view: 0 };
    for (const v of b.volleys) this.markSeen(bat, vkey(v));
    return bat;
  }

  private makeReg(bat: Bat, r: Regiment): Reg {
    const info = KINDS[r.kind] ?? KINDS.infantry;
    const cap = this.capFor(bat, r.startMen, r.men);
    const figs: Fig[] = [];
    for (let i = 0; i < cap; i++) {
      figs.push({
        x: r.x, y: r.y, h: 0, ang: r.facing, seed: Math.random(), run: Math.random() - 0.3,
        sx: (Math.random() - 0.5) * 2, sy: (Math.random() - 0.5) * 2,
      });
    }
    return {
      id: r.id, stamp: 0, info, cx: r.x, cy: r.y, face: r.facing, cf: Math.cos(r.facing), sf: Math.sin(r.facing), cvx: 0, cvy: 0, sp: 0,
      figs, alive: cap, cap, files: 1, ranks: 1, walkPh: Math.random(), shotAt: -9, puffT: Math.random(), dis: 0, hex: -1, rgb: [1, 1, 1],
      stale: true, first: true, bx: r.x, by: r.y, gx: r.x, gy: r.y, gAng: r.facing, cardW: 1, cardD: 1,
    };
  }

  private markSeen(bat: Bat, k: number): void {
    bat.seen[bat.seenPtr] = k;
    bat.seenPtr = (bat.seenPtr + 1) & 63;
    if (bat.seenN < 64) bat.seenN++;
  }
  private isSeen(bat: Bat, k: number): boolean {
    for (let i = 0; i < bat.seenN; i++) if (bat.seen[i] === k) return true;
    return false;
  }

  /** Formation slot `i` of a regiment (world tile coords), front rank first. */
  private slotPos(rs: Reg, i: number, out: { x: number; y: number }): void {
    const files = rs.files;
    const rank = (i / files) | 0;
    const fi = i - rank * files;
    const rowN = Math.min(files, Math.max(1, rs.alive - rank * files));
    const lat = (fi - (rowN - 1) / 2) * rs.info.fs;
    const depth = (rank - (rs.ranks - 1) / 2) * rs.info.rs;
    out.x = rs.cx - rs.cf * depth - rs.sf * lat;
    out.y = rs.cy - rs.sf * depth + rs.cf * lat;
  }

  private addCorpse(bid: number, x: number, y: number, rs: Reg, yaw: number): void {
    const c = this.corpses[this.corpsePtr];
    this.corpsePtr = (this.corpsePtr + 1) % MAX_CORPSES;
    if (!c.on) this.corpseUsed++;
    c.on = true;
    c.bid = bid;
    c.x = x + (Math.random() - 0.5) * 0.04;
    c.y = y + (Math.random() - 0.5) * 0.04;
    c.z = this.hAt(x, y);
    c.yaw = -yaw + (Math.random() - 0.5) * 1.6;
    c.v = rs.info.mounted ? (Math.random() < 0.55 ? 2 : 0) : Math.random() < 0.5 ? 0 : 1;
    c.rgb = rs.rgb;
    c.fade = -1;
  }

  private killOne(bat: Bat, rs: Reg, state: string): void {
    const n = rs.alive;
    if (n <= 0) return;
    let slot: number;
    if (state === 'melee' || state === 'charging') slot = Math.floor(Math.random() * Math.random() * Math.min(n, rs.files * 2));
    else slot = Math.floor(Math.random() * n);
    const f = rs.figs[slot];
    if (rs.stale) {
      this.slotPos(rs, slot, tmp);
      this.addCorpse(bat.id, tmp.x, tmp.y, rs, rs.face);
    } else this.addCorpse(bat.id, f.x, f.y, rs, f.ang);
    const last = rs.figs[n - 1];
    rs.figs[slot] = last;
    rs.figs[n - 1] = f;
    rs.alive = n - 1;
  }

  private spawnVolley(bat: Bat, time: number, v: { fromX: number; fromY: number; toX: number; toY: number; count: number }): void {
    // the nearest regiment to the muzzle point takes the "loosing" pose
    let best: Reg | null = null;
    let bd = 6.25;
    for (const rs of bat.regs.values()) {
      const dx = rs.cx - v.fromX;
      const dy = rs.cy - v.fromY;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = rs;
      }
    }
    if (best) best.shotAt = time;
    if (bat.view !== 2) return;
    const n = Math.max(4, Math.min(36, Math.round(Math.sqrt(Math.max(1, v.count)) * 1.5)));
    const dist = Math.hypot(v.toX - v.fromX, v.toY - v.fromY) || 0.01;
    for (let k = 0; k < n; k++) {
      const a = this.arrows[this.freeArrow()];
      if (!a) return;
      const sx = v.fromX + (Math.random() - 0.5) * 0.8;
      const sz = v.fromY + (Math.random() - 0.5) * 0.8;
      const ex = v.toX + (Math.random() - 0.5) * 1.4;
      const ez = v.toY + (Math.random() - 0.5) * 1.4;
      a.on = true;
      this.arrowUsed++;
      a.t = -Math.random() * 0.3;
      a.T = 0.7 + Math.random() * 0.4;
      a.sx = sx;
      a.sz = sz;
      a.ex = ex;
      a.ez = ez;
      a.sy = this.hAt(sx, sz) + 0.2;
      a.ey = this.hAt(ex, ez) + 0.08;
      a.apex = Math.min(1.4, 0.22 + 0.17 * dist) * (0.85 + Math.random() * 0.3);
      a.dist = Math.max(0.2, Math.hypot(ex - sx, ez - sz));
      a.yaw = -Math.atan2(ez - sz, ex - sx);
    }
  }
  private arrowPtr = 0;
  private freeArrow(): number {
    for (let i = 0; i < MAX_ARROWS; i++) {
      const j = (this.arrowPtr + i) % MAX_ARROWS;
      if (!this.arrows[j].on) {
        this.arrowPtr = (j + 1) % MAX_ARROWS;
        return j;
      }
    }
    return MAX_ARROWS; // out of range -> undefined
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number, time: number, rig: CameraRig): void {
    const world = this.env.world;
    const battles = world.battles;
    if (battles.size === 0 && this.states.size === 0 && this.arrowUsed === 0 && this.corpseUsed === 0) {
      if (this.hadAny) {
        this.hadAny = false;
        this.activeArmies.clear();
        this.labels.length = 0;
        this.buckets.begin();
        this.buckets.end();
        this.cards.begin();
        this.cards.end();
      }
      return;
    }
    this.hadAny = true;
    this.stamp++;
    const stamp = this.stamp;
    this.buckets.begin();
    this.cards.begin();
    this.activeArmies.clear();
    this.puffBudget = 4;
    const cards = rig.zoom <= CARD_ZOOM_MAX;
    this.cardZoom = rig.zoom;
    const halfW = rig.wd / rig.ps / 2;
    const halfH = rig.hd / rig.ps / 2;
    let nl = 0;

    for (const b of battles.values()) {
      let bat = this.states.get(b.id);
      if (!bat) {
        bat = this.makeBat(b);
        this.states.set(b.id, bat);
      }
      bat.stamp = stamp;
      const active = b.endTick === null;
      if (active) {
        for (const s of b.sides) for (const id of s.armyIds) this.activeArmies.add(id);
      }
      // visibility
      const gy = this.hAt(b.x, b.y);
      rig.screenOffset(b.x, gy, b.y, tmp2);
      const margin = (b.radius + 2.5) * rig.ppu;
      const on = Math.abs(tmp2.x) < halfW + margin && Math.abs(tmp2.y) < halfH + margin;
      bat.view = !on ? 0 : cards ? 1 : 2;

      // regiments
      for (const r of b.regiments) {
        let rs = bat.regs.get(r.id);
        if (!rs) {
          rs = this.makeReg(bat, r);
          bat.regs.set(r.id, rs);
        }
        rs.stamp = stamp;
        this.stepReg(b, bat, rs, r, dt, time);
      }
      for (const [id, rs] of bat.regs) if (rs.stamp !== stamp) bat.regs.delete(id);

      // new volleys
      for (const v of b.volleys) {
        const k = vkey(v);
        if (this.isSeen(bat, k)) continue;
        this.markSeen(bat, k);
        this.spawnVolley(bat, time, v);
      }

      // label
      if (active) {
        let lb = this.labels[nl];
        if (!lb) this.labels[nl] = lb = { text: '', x: 0, wy: 0, z: 0 };
        nl++;
        lb.text = '⚔ ' + b.name;
        lb.x = b.x;
        lb.z = b.y;
        lb.wy = gy + (cards ? 0.45 : 1.15);
      }
    }
    this.labels.length = nl;

    // battles that vanished: their dead sink away
    for (const [id, bat] of this.states) {
      if (bat.stamp === stamp) continue;
      this.states.delete(id);
      for (const c of this.corpses) if (c.on && c.bid === id && c.fade < 0) c.fade = 0;
    }

    this.drawCorpses(dt, cards);
    this.drawArrows(dt, cards);
    this.buckets.end();
    this.cards.end();
  }

  private stepReg(b: Battle, bat: Bat, rs: Reg, r: Regiment, dt: number, time: number): void {
    const world = this.env.world;
    // colour
    const realm = world.realms.get(r.realmId);
    const hex = realm ? realm.color : GREY_HEX;
    if (hex !== rs.hex) {
      rs.hex = hex;
      rs.rgb = lin3(hexRGB(hex));
    }
    // smoothed centre & facing
    const dx = r.x - rs.cx;
    const dy = r.y - rs.cy;
    if (rs.first || dx * dx + dy * dy > 4) {
      rs.cx = r.x;
      rs.cy = r.y;
      rs.face = r.facing;
      rs.first = false;
      rs.cvx = rs.cvy = rs.sp = 0;
      rs.stale = true;
      rs.bx = r.x;
      rs.by = r.y;
      rs.gx = r.x;
      rs.gy = r.y;
    } else {
      const k = 1 - Math.exp(-dt * 5.5);
      const ox = rs.cx;
      const oy = rs.cy;
      rs.cx += dx * k;
      rs.cy += dy * k;
      if (dt > 1e-4) {
        const kv = 1 - Math.exp(-dt * 6);
        rs.cvx += ((rs.cx - ox) / dt - rs.cvx) * kv;
        rs.cvy += ((rs.cy - oy) / dt - rs.cvy) * kv;
        rs.sp = Math.hypot(rs.cvx, rs.cvy);
      }
      rs.face += wrapPi(r.facing - rs.face) * (1 - Math.exp(-dt * 4.5));
    }
    rs.cf = Math.cos(rs.face);
    rs.sf = Math.sin(rs.face);

    const st = r.state;
    // geometry
    const info = rs.info;
    let files = Math.max(1, Math.round((r.frontage > 0 ? r.frontage : 1) / info.fs));
    files = Math.min(Math.max(files, Math.ceil(rs.cap / 8)), Math.max(2, Math.ceil(rs.cap / 3)), rs.cap);
    rs.files = files;
    rs.ranks = Math.max(1, Math.ceil(rs.alive / files));
    // casualties: figures fall where they stood
    const target = r.men <= 0 ? 0 : Math.min(rs.cap, Math.max(2, Math.ceil(r.men / bat.mpf)));
    while (rs.alive > target) this.killOne(bat, rs, st);
    rs.ranks = Math.max(1, Math.ceil(rs.alive / files));
    if (st === 'gone' && r.men > 0) return; // left the field alive: not drawn (its dead stay)

    if (rs.alive <= 0) return;
    const view = bat.view;
    if (view === 0) {
      rs.stale = true;
      return;
    }
    if (view === 1) {
      rs.stale = true;
      this.drawCard(rs, r, time, dtZoom(this.cardZoom));
      return;
    }
    this.drawFigures(bat, rs, r, dt, time);
  }

  private cardZoom = 8;

  private tmpRGB: RGB = [1, 1, 1];
  private lighter(c: RGB): RGB {
    this.tmpRGB[0] = c[0] + (1 - c[0]) * 0.38;
    this.tmpRGB[1] = c[1] + (1 - c[1]) * 0.38;
    this.tmpRGB[2] = c[2] + (1 - c[2]) * 0.38;
    return this.tmpRGB;
  }

  private drawCard(rs: Reg, r: Regiment, time: number, minPx: { w: number; d: number }): void {
    const info = rs.info;
    const w0 = Math.max(rs.files * info.fs + 0.06, minPx.w);
    const d0 = Math.max(rs.ranks * info.rs + 0.05, minPx.d);
    const cx = rs.cx;
    const cz = rs.cy;
    const cs = this.cards;
    const yaw = -rs.face;
    const routing = r.state === 'routing';
    let y0 = this.hAt(cx, cz);
    const hw = w0 / 2, hd = d0 / 2;
    for (let i = 0; i < 4; i++) {
      const px = cx + rs.cf * (i & 1 ? hd : -hd) - rs.sf * (i & 2 ? hw : -hw);
      const py = cz + rs.sf * (i & 1 ? hd : -hd) + rs.cf * (i & 2 ? hw : -hw);
      const h = this.hAt(px, py);
      if (h > y0) y0 = h;
    }
    y0 += 0.05;
    if (routing) {
      // broken into three dimmed fragments
      for (let k = -1; k <= 1; k++) {
        const off = k * w0 * 0.34 + Math.sin(time * 2.1 + k * 2 + rs.id) * w0 * 0.05;
        const back = Math.sin(time * 1.7 + k * 1.3 + rs.id) * d0 * 0.2;
        const px = cx - rs.sf * off - rs.cf * back;
        const py = cz + rs.cf * off - rs.sf * back;
        const fw = w0 * 0.26;
        cs.add(0, px, y0, py, yaw, d0 * 0.72 + 0.05, 0.07, fw + 0.05, rs.rgb, 0.25);
        cs.add(1, px, y0, py, yaw, d0 * 0.72, 0.1, fw, rs.rgb, 0.55);
      }
      return;
    }
    cs.add(0, cx, y0, cz, yaw, d0 + 0.07, 0.07, w0 + 0.07, rs.rgb, 0.22);
    cs.add(1, cx, y0, cz, yaw, d0, 0.1, w0, info.mounted ? this.lighter(rs.rgb) : rs.rgb, 1);
    // light strip on the front edge shows facing
    const fo = hd - 0.05;
    this.white[0] = Math.min(1, rs.rgb[0] * 0.4 + 0.6);
    this.white[1] = Math.min(1, rs.rgb[1] * 0.4 + 0.6);
    this.white[2] = Math.min(1, rs.rgb[2] * 0.4 + 0.6);
    cs.add(2, cx + rs.cf * fo, y0, cz + rs.sf * fo, yaw, 0.09, 0.115, w0 * 0.86, this.white);
    if (r.kind === 'archers' || r.kind === 'skirmishers' || r.kind === 'horse_archers') {
      // ranged units carry a dark stripe along the middle
      this.dark[0] = this.dark[1] = this.dark[2] = 0.05;
      cs.add(2, cx, y0, cz, yaw, 0.07, 0.12, w0 * 0.6, this.dark);
    }
    if (r.hasGeneral) {
      const bo = -hd + 0.1;
      this.dark[0] = 0.95; this.dark[1] = 0.78; this.dark[2] = 0.2;
      cs.add(2, cx + rs.cf * bo, y0, cz + rs.sf * bo, yaw, 0.16, 0.15, 0.16, this.dark);
    }
  }

  private drawFigures(bat: Bat, rs: Reg, r: Regiment, dt: number, time: number): void {
    const info = rs.info;
    const st = r.state;
    const bs = this.buckets;
    const fb = this.foot[KIND_LIST.indexOf(r.kind) < 0 ? 0 : KIND_LIST.indexOf(r.kind)];
    const files = rs.files;
    const alive = rs.alive;
    const snap = rs.stale;
    rs.stale = false;

    // target regiment (direction of the fight)
    let tdx = rs.cf;
    let tdy = rs.sf;
    let tdist = 99;
    if (r.targetId !== null) {
      const t = bat.regs.get(r.targetId);
      if (t) {
        const ddx = t.cx - rs.cx;
        const ddy = t.cy - rs.cy;
        tdist = Math.hypot(ddx, ddy);
        if (tdist > 1e-3) {
          tdx = ddx / tdist;
          tdy = ddy / tdist;
        }
      }
    }
    const routing = st === 'routing';
    const pursuing = st === 'pursuing';
    const charging = st === 'charging';
    const melee = st === 'melee';
    const shooting = st === 'shooting';
    // formation looseness
    const dTarget = routing ? 1 : pursuing ? 0.5 : charging ? 0.14 : info.loose;
    rs.dis += (dTarget - rs.dis) * (1 - Math.exp(-dt * (routing ? 1.6 : 1.1)));
    const dis = rs.dis;
    // walking
    const marching = st === 'advancing' || st === 'deploying';
    const walking = marching ? rs.sp > 0.02 : charging || routing || pursuing;
    const freq = routing ? 5.8 : charging ? 4.8 : pursuing ? 4.2 : st === 'deploying' ? 2.0 : 2.3;
    if (walking) rs.walkPh += dt * freq;
    const lean = routing ? 0.22 : charging ? 0.3 : pursuing ? 0.16 : walking ? 0.05 : 0;
    const bobAmp = routing ? 0.04 : charging ? 0.036 : pursuing ? 0.03 : 0.022;
    // flee direction
    let fdx = -rs.cf;
    let fdy = -rs.sf;
    if (rs.sp > 0.04) {
      fdx = rs.cvx / rs.sp;
      fdy = rs.cvy / rs.sp;
    } else if (r.targetId !== null) {
      fdx = -tdx;
      fdy = -tdy;
    }
    const fleeAng = Math.atan2(fdy, fdx);
    const kh = 1 - Math.exp(-dt * 20);
    const kt = 1 - Math.exp(-dt * 9);
    const reach = info.reach;
    const tShotBase = time - rs.shotAt;
    const rgb = rs.rgb;
    const wob = rs.walkPh;

    for (let i = 0; i < alive; i++) {
      const f = rs.figs[i];
      const rank = (i / files) | 0;
      this.slotPos(rs, i, tmp);
      let tx = tmp.x;
      let ty = tmp.y;
      if (dis > 0.01) {
        tx += f.sx * dis * 0.55 * (0.6 + info.loose) + fdx * dis * f.run * 0.8;
        ty += f.sy * dis * 0.55 * (0.6 + info.loose) + fdy * dis * f.run * 0.8;
      }
      // animation
      let pose = 0;
      let bob = 0;
      let ox = 0;
      let oy = 0;
      let lunge = 0;
      if (walking) {
        const cyc = wob + f.seed * 0.35;
        pose = frac(cyc) < 0.5 ? 1 : 0;
        bob = Math.abs(Math.sin(cyc * Math.PI * 2)) * bobAmp;
      } else {
        // idle shuffle
        const s = time * 0.8 + f.seed * 40;
        ox = Math.sin(s) * 0.004;
        oy = Math.cos(s * 1.3) * 0.004;
      }
      if (melee) {
        const s = Math.sin(time * (4.2 + f.seed * 3) + f.seed * 31);
        if (rank < reach && (rank === 0 || f.seed < 0.65)) {
          if (s > 0.1) {
            pose = 2;
            lunge = (s - 0.1) * (rank === 0 ? 0.07 : 0.045);
          } else pose = 0;
        } else {
          // rear ranks jostle
          ox += Math.sin(time * 9 + f.seed * 50) * 0.012;
          oy += Math.cos(time * 8 + f.seed * 40) * 0.012;
          pose = 0;
        }
      } else if (shooting) {
        const ts = tShotBase - f.seed * 0.35;
        pose = ts > 0 && ts < 0.5 ? 2 : 0;
        bob = 0;
      } else if (charging && rank === 0 && tdist < 1.8) {
        pose = frac(wob * 0.7 + f.seed) < 0.55 ? 2 : 1;
      }
      if (lunge > 0) {
        ox += tdx * lunge;
        oy += tdy * lunge;
      }
      tx += ox;
      ty += oy;
      // lagged position: lines ripple instead of sliding as rigid blocks
      if (snap) {
        f.x = tx;
        f.y = ty;
        f.h = this.hAt(tx, ty);
      } else {
        const kf = 1 - Math.exp(-dt * (4.5 + f.seed * 5));
        f.x += (tx - f.x) * kf;
        f.y += (ty - f.y) * kf;
        f.h += (this.hAt(f.x, f.y) - f.h) * kh;
      }
      // heading
      let ha = rs.face;
      if (routing) ha = fleeAng + (f.seed - 0.5) * 1.8 + Math.sin(time * 3 + f.seed * 20) * 0.25;
      else if (pursuing) ha = rs.face + (f.seed - 0.5) * 0.5;
      else if (melee || shooting || charging) ha = Math.atan2(tdy, tdx) + (f.seed - 0.5) * 0.25;
      else ha = rs.face + Math.sin(time * 0.6 + f.seed * 30) * 0.06;
      f.ang += wrapPi(ha - f.ang) * kt;
      bs.putPitch(fb[pose], f.x, f.h + bob, f.y, -f.ang, -lean, 1, rgb);
    }

    // banner just behind the front rank
    const bk = 1 - Math.exp(-dt * 7);
    const depthB = (1.2 - (rs.ranks - 1) / 2) * info.rs;
    const btx = rs.cx - rs.cf * depthB;
    const bty = rs.cy - rs.sf * depthB;
    if (snap) {
      rs.bx = btx;
      rs.by = bty;
    } else {
      rs.bx += (btx - rs.bx) * bk;
      rs.by += (bty - rs.by) * bk;
    }
    const bh = this.hAt(rs.bx, rs.by);
    bs.putPitch(this.bannerB, rs.bx, bh, rs.by, -rs.face + Math.sin(time * 1.7 + rs.id) * 0.06, routing ? -0.45 : Math.sin(time * 2.2 + rs.id) * 0.04, 1, rgb);

    // the general rides behind the line
    if (r.hasGeneral) {
      const depthG = ((rs.ranks - 1) / 2 + 1.7) * info.rs + 0.12;
      const gtx = rs.cx - rs.cf * depthG - rs.sf * 0.22;
      const gty = rs.cy - rs.sf * depthG + rs.cf * 0.22;
      if (snap) {
        rs.gx = gtx;
        rs.gy = gty;
      } else {
        const kg = 1 - Math.exp(-dt * 3.5);
        rs.gx += (gtx - rs.gx) * kg;
        rs.gy += (gty - rs.gy) * kg;
      }
      rs.gAng += wrapPi((routing ? fleeAng : rs.face) - rs.gAng) * kt;
      let gp = 0;
      let gb = 0;
      if (walking) {
        const cyc = wob * 0.9;
        gp = frac(cyc) < 0.5 ? 1 : 0;
        gb = Math.abs(Math.sin(cyc * Math.PI * 2)) * bobAmp;
      } else if (melee || charging) gp = Math.sin(time * 3 + rs.id) > 0.3 ? 2 : 0;
      bs.putPitch(this.general[gp], rs.gx, this.hAt(rs.gx, rs.gy) + gb, rs.gy, -rs.gAng, -lean * 0.5, 1, rgb);
    }

    // clash feedback & dust (rate limited)
    rs.puffT -= dt;
    if (rs.puffT <= 0 && this.puffBudget > 0 && this.env.fx.load() < 0.6) {
      if (melee) {
        rs.puffT = 0.35 + Math.random() * 0.55;
        const lat = (Math.random() - 0.5) * files * info.fs * 0.9;
        const fo = ((rs.ranks - 1) / 2) * info.rs + 0.1;
        const px = rs.cx + tdx * fo - tdy * lat;
        const py = rs.cy + tdy * fo + tdx * lat;
        this.env.fx.puff(px, py, this.hAt(px, py), Math.random() < 0.7 ? 'spark' : 'dust');
        this.puffBudget--;
      } else if (routing || charging || pursuing) {
        rs.puffT = 0.22 + Math.random() * 0.35;
        const f = rs.figs[(Math.random() * alive) | 0];
        this.env.fx.puff(f.x, f.y, f.h, 'kick');
        this.puffBudget--;
      } else rs.puffT = 0.5;
    }
  }

  private drawCorpses(dt: number, cards: boolean): void {
    if (this.corpseUsed === 0) return;
    const bs = this.buckets;
    for (let i = 0; i < MAX_CORPSES; i++) {
      const c = this.corpses[i];
      if (!c.on) continue;
      let sink = 0;
      let sc = 1;
      if (c.fade >= 0) {
        c.fade += dt;
        if (c.fade >= CORPSE_FADE) {
          c.on = false;
          this.corpseUsed--;
          continue;
        }
        const u = c.fade / CORPSE_FADE;
        sink = u * 0.07;
        sc = 1 - u * 0.5;
      }
      if (cards) continue;
      bs.putPitch(this.corpseB[c.v], c.x, c.z + 0.012 - sink, c.y, c.yaw, 0, sc, c.rgb);
    }
  }

  private drawArrows(dt: number, cards: boolean): void {
    if (this.arrowUsed === 0) return;
    const bs = this.buckets;
    for (let i = 0; i < MAX_ARROWS; i++) {
      const a = this.arrows[i];
      if (!a.on) continue;
      a.t += dt;
      if (a.t < 0) continue;
      const u = a.t / a.T;
      if (u >= 1) {
        a.on = false;
        this.arrowUsed--;
        if (!cards && this.puffBudget > 0 && Math.random() < 0.035 && this.env.fx.load() < 0.6) {
          this.env.fx.puff(a.ex, a.ez, a.ey, 'kick');
          this.puffBudget--;
        }
        continue;
      }
      if (cards) continue;
      const x = a.sx + (a.ex - a.sx) * u;
      const z = a.sz + (a.ez - a.sz) * u;
      const y = a.sy + (a.ey - a.sy) * u + a.apex * 4 * u * (1 - u);
      const dydu = a.ey - a.sy + a.apex * 4 * (1 - 2 * u);
      bs.putPitch(this.arrowB, x, y, z, a.yaw, Math.atan2(dydu, a.dist), 1.75, this.dark);
    }
  }

  dispose(): void {
    this.buckets.dispose();
    this.cards.dispose();
    this.states.clear();
  }
}

function vkey(v: { step: number; fromX: number; fromY: number; toX: number; toY: number }): number {
  let h = Math.imul(v.step | 0, 73856093);
  h ^= Math.imul(Math.round(v.fromX * 8), 19349663);
  h ^= Math.imul(Math.round(v.fromY * 8), 83492791);
  h ^= Math.imul(Math.round(v.toX * 8) + 7, 0x9e3779b1);
  h ^= Math.imul(Math.round(v.toY * 8) + 13, 40503);
  return h | 0;
}

const minCard = { w: 0.5, d: 0.3 };
/** Minimum card size in tiles so it stays at least a few art pixels at far zoom. */
function dtZoom(artPx: number): { w: number; d: number } {
  const z = Math.max(1, artPx);
  minCard.w = 9 / z;
  minCard.d = 5 / z;
  return minCard;
}
