// DOM label overlay: settlement names (pooled nodes, tier/zoom gated, overlap-culled) and realm names.

import '@fontsource/pixelify-sans/400.css';
import type { MapMode, MapRect } from '../core/api';
import { HEIGHT_STEP } from '../core/constants';
import { battleColors } from '../core/battle-colors';
import type { Battle, Settlement, World } from '../core/types';
import { topLiege } from '../core/util';
import type { CameraRig } from './camera';
import { floorY, topY } from './terrain';

const MAX_LABELS = 150;
const MAX_REALM_LABELS = 40;
const FONT = "'Pixelify Sans', ui-monospace, monospace";
const SIZES = [14, 14, 15, 16, 18];
const MIN_ZOOM_FOR_TIER = [4, 3, 1, 0, 0];

const css = (c: number): string => '#' + (c & 0xffffff).toString(16).padStart(6, '0');

interface Node {
  el: HTMLDivElement;
  text: HTMLSpanElement;
  t: string;
  col: string;
  size: number;
  tr: string;
  shown: boolean;
  strength?: number;
  regiment?: number;
  field?: number;
}

interface RealmLabel {
  name: string;
  color: number;
  x: number;
  y: number;
  n: number;
}

/** A caption the battlefield layer wants drawn above a point (render space: x, ground y, z). */
export interface BattleLabel {
  battle: Battle;
  text: string;
  x: number;
  wy: number;
  z: number;
}

let styleInjected = false;
function injectStyle(): void {
  if (styleInjected) return;
  styleInjected = true;
  const st = document.createElement('style');
  st.textContent = `
  .wsl{position:absolute;left:0;top:0;white-space:nowrap;font-family:${FONT};color:#f6f1e3;pointer-events:none;
    text-shadow:-1px 0 #000,1px 0 #000,0 -1px #000,0 1px #000,1px 1px #000,-1px -1px #000,-1px 1px #000,1px -1px #000;
    will-change:transform;line-height:1}
  .wsl span{display:inline-block;padding-bottom:1px;border-bottom:2px solid currentColor}
  .wsl.town{color:#fff4d2;font-weight:600;letter-spacing:.02em;text-shadow:0 1px 0 #0a1422;
    background:rgba(15,30,40,.90);box-shadow:0 2px 0 #101a24,0 4px 0 #14232e47; border:1px solid #fff1bd78;
    padding:3px 8px 4px;display:flex;align-items:center;gap:6px}
  .wsl.town span{border:0;padding:0}
  .wsl.town:after{content:'';position:absolute;width:6px;height:6px;bottom:-4px;left:calc(50% - 3px);
    transform:rotate(45deg);background:#14242d;border-right:1px solid #ffe7a781;border-bottom:1px solid #ffe7a781}
  .wsl.town:before{content:'';width:7px;height:7px;transform:rotate(45deg);background:var(--realm);
    border:1px solid #ffe8bca8;box-shadow:1px 1px 0 #0b131c}
  .wsl.town.capital:before{transform:none;width:12px;height:10px;background:#ffd06b;border:none;
    clip-path:polygon(0 15%,32% 45%,50% 0,68% 45%,100% 15%,86% 100%,14% 100%)}
  .wsl.town.capital{border-color:#efd694ad;box-shadow:0 2px 0 #101a24,0 4px 0 #14232e47,inset 0 -2px 0 var(--realm)}
  .wsl.realm{letter-spacing:.32em;text-transform:uppercase;opacity:.92;font-size:22px}
  .wsl.realm span{border-bottom:none;padding-bottom:0}
  .wsl.strength{padding:1px 5px 4px;display:flex;align-items:center;gap:4px;min-width:18px;justify-content:center;
    border:1px solid #071316;border-radius:2px;color:#fff6d9;background:#101d26ed;box-shadow:0 2px 0 #10182366;
    text-shadow:0 1px 0 #000;font-variant-numeric:tabular-nums}
  .wsl.strength span{border:0;padding:0}
  .wsl.strength:before{content:'';width:6px;height:6px;background:var(--realm);box-shadow:0 0 0 1px #ffffff44}
  .wsl.strength.other:before{transform:rotate(45deg)}
  .wsl.strength:after{content:'';position:absolute;bottom:0;left:0;right:0;height:3px;
    background:linear-gradient(to right,var(--realm) var(--strength),#060e15 var(--strength))}
  .wsl.strength.low{color:#ffca83;border-color:#a9572d}
  .wsl.strength.focused{border-color:#ffe08d;box-shadow:0 0 0 2px #442c18,0 0 0 3px #ffd06b;color:#fff}
  .wsl.battle{color:#ffe3b0;font-size:15px;letter-spacing:.03em}
  .wsl.battle span{border-bottom:2px solid #d8403a;padding:1px 3px}
  `;
  document.head.appendChild(st);
}

export class Labels {
  readonly root: HTMLDivElement;
  private pool: Node[] = [];
  private realmPool: Node[] = [];
  private battlePool: Node[] = [];
  private unitPool: Node[] = [];
  highlight: number | null = null;
  /** Filled every frame by the battlefield layer. */
  battles: BattleLabel[] = [];
  private sorted: Settlement[] = [];
  private realmLabels: RealmLabel[] = [];
  private frame = 0;
  obstacles: readonly MapRect[] = [];
  private placed: number[] = [];
  private tmp = { x: 0, y: 0 };

  constructor(
    private world: World,
    private rig: CameraRig,
    private cssPerArt: () => number,
  ) {
    injectStyle();
    this.root = document.createElement('div');
    this.root.className = 'ws-world-labels';
    this.root.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;';
  }

  private node(pool: Node[], i: number, realm: boolean, cls = ''): Node {
    let n = pool[i];
    if (!n) {
      const el = document.createElement('div');
      el.className = cls ? 'wsl ' + cls : realm ? 'wsl realm' : 'wsl';
      const text = document.createElement('span');
      el.appendChild(text);
      el.style.display = 'none';
      this.root.appendChild(el);
      n = { el, text, t: '', col: '', size: 0, tr: '', shown: false };
      pool[i] = n;
    }
    return n;
  }

  private refreshLists(): void {
    const w = this.world;
    this.sorted = Array.from(w.settlements.values()).sort((a, b) => b.tier - a.tier || b.pop - a.pop);
    // realm centroids for independent realms
    const acc = new Map<number, RealmLabel>();
    for (const s of w.settlements.values()) {
      const top = topLiege(w, s.realmId);
      const r = w.realms.get(top);
      if (!r || r.destroyedTick !== null) continue;
      let a = acc.get(top);
      if (!a) acc.set(top, (a = { name: r.name, color: r.color, x: 0, y: 0, n: 0 }));
      a.x += s.x;
      a.y += s.y;
      a.n++;
    }
    this.realmLabels = [];
    for (const a of Array.from(acc.values()).sort((a, b) => b.n - a.n)) {
      a.x /= a.n;
      a.y /= a.n;
      this.realmLabels.push(a);
    }
  }

  /** Hit-test rendered text only on a click, never a layout read during animation. */
  pick(x: number, y: number, field: number): number | null {
    if (this.root.hidden) return null;
    for (const n of this.unitPool) {
      if (!n.shown || n.field !== field || n.regiment === undefined) continue;
      const rect = n.el.getBoundingClientRect();
      if (x >= rect.left - 2 && x <= rect.right + 2 && y >= rect.top - 2 && y <= rect.bottom + 2) return n.regiment;
    }
    return null;
  }

  private reserve(left: number, top: number, right: number, bottom: number, vw: number, vh: number): boolean {
    if (left < 3 || right > vw - 3 || top < 3 || bottom > vh - 3) return false;
    const p = this.placed;
    for (let i = 0; i < p.length; i += 4) {
      if (left < p[i + 2] && right > p[i] && top < p[i + 3] && bottom > p[i + 1]) return false;
    }
    p.push(left, top, right, bottom);
    return true;
  }

  /** Put a count and a strength strip over each visible standard. Keep the
   * closest labels apart without moving them away from their formation. */
  private formations(b: Battle, vw: number, vh: number, k: number, used: number): number {
    const rig = this.rig, world = this.world, p = this.tmp;
    if (b.endTick === null) {
      const pair = battleColors(world, b);
      const colors = [css(pair[0]), css(pair[1])];
      const compact = vw < 540 || rig.zoom <= 24;
      const lift = Math.min(84, Math.max(18, rig.ppu * k * 0.62));
      // Give wavering and retreating formations priority when there is no space.
      for (let pass = this.highlight === null ? 0 : -1; pass < 2; pass++) for (const r of b.regiments) {
        if (r.state === 'gone' || r.men <= 0) continue;
        const retreat = r.state === 'routing';
        const low = r.morale < 30;
        if (pass !== (r.id === this.highlight ? -1 : retreat || low ? 0 : 1)) continue;
        const x = Math.min(world.width - 1, Math.max(0, Math.round(r.x)));
        const y = Math.min(world.height_ - 1, Math.max(0, Math.round(r.y)));
        rig.screenOffset(r.x, topY(world, y * world.width + x), r.y, p);
        const px = vw / 2 + p.x * k;
        const py = vh / 2 - p.y * k - lift;
        if (py < 19 || py > vh - 2) continue;
        const value = Math.round(r.men).toString();
        const half = 12 + value.length * (compact ? 3.4 : 4.2) + (low || retreat ? 5 : 0);
        if (px < half || px > vw - half) continue;
        const bottom = py + 3, top = py - (compact ? 18 : 21);
        if (!this.reserve(px - half, top, px + half, bottom, vw, vh)) continue;
        const nd = this.node(this.unitPool, used++, false, 'strength');
        nd.regiment = r.id;
        nd.field = b.id;
        const label = (retreat ? '↓ ' : low ? '! ' : '') + value;
        this.apply(nd, label, colors[r.side], compact ? 11 : 13, px, py);
        const percent = Math.min(100, Math.max(0, Math.round(100 * r.men / Math.max(1, r.startMen))));
        if (nd.strength !== percent) {
          nd.el.style.setProperty('--strength', percent + '%');
          nd.strength = percent;
        }
        nd.el.classList.toggle('low', low || retreat);
        nd.el.classList.toggle('focused', r.id === this.highlight);
        nd.el.classList.toggle('other', r.side === 1);
      }
    }
    return used;
  }

  update(mode: MapMode, detailed: boolean, watched?: Battle): void {
    const w = this.world;
    const rig = this.rig;
    if ((this.frame++ & 31) === 0) this.refreshLists();
    const k = this.cssPerArt();
    const vw = rig.wd / rig.ps * k;
    const vh = rig.hd / rig.ps * k;
    const zi = rig.zoomIdx;
    const tmp = this.tmp;
    this.placed.length = 0;
    for (const r of this.obstacles) this.placed.push(r.left, r.top, r.right, r.bottom);
    // The map and Watch use the exact same sampled strengths and locations.
    // At strategic zoom the battle name stands in for the individual ranks.
    let units = 0, bu = 0;
    for (const bl of this.battles) {
      if (watched && bl.battle.id !== watched.id) continue;
      if (detailed) {
        units = this.formations(bl.battle, vw, vh, k, units);
        continue;
      }
      if (watched) continue;
      rig.screenOffset(bl.x, bl.wy, bl.z, tmp);
      const px = vw / 2 + tmp.x * k;
      const py = vh / 2 - tmp.y * k;
      const half = bl.text.length * 5 + 8;
      if (!this.reserve(px - half, py - 21, px + half, py + 2, vw, vh)) continue;
      const nd = this.node(this.battlePool, bu++, false, 'battle');
      this.apply(nd, bl.text, '#ffe3b0', 15, px, py);
    }
    for (let i = units; i < this.unitPool.length; i++) this.hide(this.unitPool[i]);
    for (let i = bu; i < this.battlePool.length; i++) this.hide(this.battlePool[i]);

    let ru = 0;
    if (!watched && mode === 'political' && zi <= 1) {
      for (const r of this.realmLabels) {
        if (ru >= MAX_REALM_LABELS) break;
        const ty = Math.round(r.y);
        const tx = Math.round(r.x);
        const fy = floorY(w, Math.max(0, Math.min(w.width * w.height_ - 1, ty * w.width + tx)));
        rig.screenOffset(r.x, fy + HEIGHT_STEP, r.y, tmp);
        const px = vw / 2 + tmp.x * k;
        const py = vh / 2 - tmp.y * k;
        const half = r.name.length * 10.5 + 4;
        if (!this.reserve(px - half, py - 14, px + half, py + 14, vw, vh)) continue;
        const nd = this.node(this.realmPool, ru++, true);
        this.apply(nd, r.name, css(r.color), 22, px, py + 11, true);
      }
    }
    for (let i = ru; i < this.realmPool.length; i++) this.hide(this.realmPool[i]);

    let used = 0;
    // A settlement behind a roster or a formation looks like another combat label.
    for (let n = 0; !watched && n < this.sorted.length && used < MAX_LABELS; n++) {
      const s = this.sorted[n];
      if (zi < MIN_ZOOM_FOR_TIER[Math.min(4, s.tier)]) continue;
      if (detailed && this.battles.some(({ battle: b }) =>
        b.settlementId === s.id || b.regiments.some(r => r.state !== 'gone' && Math.abs(r.x - s.x) < 1.8 && Math.abs(r.y - s.y) < 1.8))) continue;
      const i = s.y * w.width + s.x;
      const fy = floorY(w, i);
      const lift = zi >= 5 ? 1.35 + s.tier * 0.24 : 0.82 + s.tier * 0.21;
      rig.screenOffset(s.x, fy + lift, s.y, tmp);
      const px = vw / 2 + tmp.x * k;
      const py = vh / 2 - tmp.y * k;
      if (px < -80 || py < -30 || px > vw + 80 || py > vh + 40) continue;
      const size = SIZES[Math.min(4, s.tier)] + (zi >= 7 ? 2 : zi < 4 ? -2 : 0);
      const realm = w.realms.get(s.realmId);
      const capital = !!realm && realm.capitalId === s.id;
      const text = s.name;
      const wpx = text.length * size * 0.66 + 40;
      const x0 = px - wpx / 2;
      const y0 = py - size - 15;
      if (!this.reserve(x0, y0, x0 + wpx, py + 1, vw, vh)) continue;
      const nd = this.node(this.pool, used++, false, 'town');
      nd.el.classList.toggle('capital', capital);
      this.apply(nd, text, realm ? css(realm.color) : '#ffffff', size, px, py - 4);
    }
    for (let i = used; i < this.pool.length; i++) this.hide(this.pool[i]);
  }

  private apply(nd: Node, text: string, col: string, size: number, px: number, py: number, realm = false): void {
    if (nd.t !== text) {
      nd.text.textContent = text;
      nd.t = text;
    }
    if (nd.col !== col) {
      nd.col = col;
      if (realm) {
        // light fill, coloured by the realm via a tinted white
        nd.el.style.color = col;
        nd.el.style.filter = 'brightness(1.5) saturate(1.1)';
      } else nd.el.style.setProperty('--realm', col);
    }
    if (!realm && nd.size !== size) {
      nd.size = size;
      nd.el.style.fontSize = size + 'px';
    }
    const tr = `translate(${Math.round(px)}px,${Math.round(py)}px) translate(-50%,-100%)`;
    if (nd.tr !== tr) {
      nd.tr = tr;
      nd.el.style.transform = tr;
    }
    if (!nd.shown) {
      nd.shown = true;
      nd.el.style.display = '';
    }
  }

  private hide(nd: Node): void {
    if (nd.shown) {
      nd.shown = false;
      nd.el.style.display = 'none';
    }
  }

  dispose(): void {
    this.root.remove();
    this.pool.length = 0;
    this.realmPool.length = 0;
    this.battlePool.length = 0;
    this.unitPool.length = 0;
  }
}

