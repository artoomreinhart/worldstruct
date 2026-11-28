// DOM label overlay: settlement names (pooled nodes, tier/zoom gated, overlap-culled) and realm names.

import '@fontsource/pixelify-sans/400.css';
import type { MapMode } from '../core/api';
import { HEIGHT_STEP } from '../core/constants';
import type { Settlement, World } from '../core/types';
import { topLiege } from '../core/util';
import type { CameraRig } from './camera';
import { floorY } from './terrain';

const MAX_LABELS = 150;
const MAX_REALM_LABELS = 40;
const FONT = "'Pixelify Sans', ui-monospace, monospace";
const SIZES = [11, 12, 14, 16, 19];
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
  .wsl.realm{letter-spacing:.32em;text-transform:uppercase;opacity:.92;font-size:22px}
  .wsl.realm span{border-bottom:none;padding-bottom:0}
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
  /** Filled every frame by the battlefield layer. */
  battles: BattleLabel[] = [];
  private sorted: Settlement[] = [];
  private realmLabels: RealmLabel[] = [];
  private frame = 0;
  private placed: number[] = [];
  private tmp = { x: 0, y: 0 };

  constructor(
    private world: World,
    private rig: CameraRig,
    private cssPerArt: () => number,
  ) {
    injectStyle();
    this.root = document.createElement('div');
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
    for (const a of acc.values()) {
      a.x /= a.n;
      a.y /= a.n;
      this.realmLabels.push(a);
    }
  }

  update(mode: MapMode): void {
    const w = this.world;
    const rig = this.rig;
    if ((this.frame++ & 31) === 0) this.refreshLists();
    const k = this.cssPerArt();
    const vw = rig.wd / rig.ps * k;
    const vh = rig.hd / rig.ps * k;
    const zi = rig.zoomIdx;
    const tmp = this.tmp;
    this.placed.length = 0;
    let used = 0;
    for (let n = 0; n < this.sorted.length && used < MAX_LABELS; n++) {
      const s = this.sorted[n];
      if (zi < MIN_ZOOM_FOR_TIER[Math.min(4, s.tier)]) continue;
      const i = s.y * w.width + s.x;
      const fy = floorY(w, i);
      rig.screenOffset(s.x, fy + 0.5 + s.tier * 0.12, s.y, tmp);
      const px = vw / 2 + tmp.x * k;
      const py = vh / 2 - tmp.y * k;
      if (px < -80 || py < -30 || px > vw + 80 || py > vh + 40) continue;
      const size = SIZES[Math.min(4, s.tier)];
      const realm = w.realms.get(s.realmId);
      const capital = !!realm && realm.capitalId === s.id;
      const text = (capital ? '★ ' : '') + s.name;
      const wpx = text.length * size * 0.56 + 6;
      const x0 = px - wpx / 2;
      const y0 = py - size - 6;
      let clash = false;
      const pl = this.placed;
      for (let j = 0; j < pl.length; j += 4) {
        if (x0 < pl[j + 2] && x0 + wpx > pl[j] && y0 < pl[j + 3] && y0 + size + 4 > pl[j + 1]) {
          clash = true;
          break;
        }
      }
      if (clash) continue;
      pl.push(x0, y0, x0 + wpx, y0 + size + 4);
      const nd = this.node(this.pool, used++, false);
      this.apply(nd, text, realm ? css(realm.color) : '#ffffff', size, px, py - 4);
    }
    for (let i = used; i < this.pool.length; i++) this.hide(this.pool[i]);

    let ru = 0;
    if (mode === 'political' && zi <= 1) {
      for (const r of this.realmLabels) {
        if (ru >= MAX_REALM_LABELS) break;
        const ty = Math.round(r.y);
        const tx = Math.round(r.x);
        const fy = floorY(w, Math.max(0, Math.min(w.width * w.height_ - 1, ty * w.width + tx)));
        rig.screenOffset(r.x, fy + HEIGHT_STEP, r.y, tmp);
        const px = vw / 2 + tmp.x * k;
        const py = vh / 2 - tmp.y * k;
        if (px < -200 || py < -60 || px > vw + 200 || py > vh + 60) continue;
        const nd = this.node(this.realmPool, ru++, true);
        this.apply(nd, r.name, css(r.color), 22, px, py + 11, true);
      }
    }
    for (let i = ru; i < this.realmPool.length; i++) this.hide(this.realmPool[i]);

    let bu = 0;
    for (const bl of this.battles) {
      rig.screenOffset(bl.x, bl.wy, bl.z, tmp);
      const px = vw / 2 + tmp.x * k;
      const py = vh / 2 - tmp.y * k;
      if (px < -200 || py < -40 || px > vw + 200 || py > vh + 60) continue;
      const nd = this.node(this.battlePool, bu++, false, 'battle');
      if (nd.t !== bl.text) {
        nd.text.textContent = bl.text;
        nd.t = bl.text;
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
    for (let i = bu; i < this.battlePool.length; i++) this.hide(this.battlePool[i]);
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
      } else nd.text.style.borderBottomColor = col;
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
  }
}

