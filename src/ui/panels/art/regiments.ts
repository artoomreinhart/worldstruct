// Pixel glyphs for regiment kinds and the live tactical minimap of a battlefield.

import { SEA_LEVEL } from '../../../core/constants';
import type { Battle, Id, Regiment, RegimentKind, World } from '../../../core/types';
import { hexCss } from '../../../core/util';
import { cached, Grid, lum, mix, shade } from './grid';
import { biomeColor } from './symbols';

const INK = 0x14100e;
const STEEL = 0xd5dae4;
const WOOD = 0xa8742f;
const GOLD = 0xe8c170;

// 12x12 bitmaps. '#' steel, 'b' wood, 'g' gold, 'c' side colour, 'k' dark, 'h' horse brown.
const GLYPHS: Record<RegimentKind, string[]> = {
  infantry: [
    '.....##.....',
    '.....##.....',
    '.....##.....',
    '.....##.....',
    '.....##.....',
    '.....##.....',
    '..gggggggg..',
    '.....bb.....',
    '.....bb.....',
    '.....bb.....',
    '....gggg....',
    '............',
  ],
  spearmen: [
    '......#.....',
    '.....###....',
    '.....###....',
    '......b.....',
    '......bcc...',
    '......bccc..',
    '......b.....',
    '......b.....',
    '......b.....',
    '......b.....',
    '......b.....',
    '......b.....',
  ],
  archers: [
    '...bb.......',
    '....bb......',
    '.....b#.....',
    '.....b.#....',
    '....b..#....',
    '.gggggggg#..',
    '....b..#....',
    '.....b.#....',
    '.....b#.....',
    '....bb......',
    '...bb.......',
    '............',
  ],
  skirmishers: [
    '..........##',
    '.........###',
    '........##..',
    '.......#b...',
    '......b.....',
    '.....b......',
    '....b.......',
    '...b........',
    '..cb........',
    '.cc.........',
    'cc..........',
    '............',
  ],
  cavalry: [
    '.....hh.....',
    '....hhhh....',
    '....hhhhh...',
    '...hhhhhhh..',
    '..hhhhhhhh..',
    '..hhhkhhhh..',
    '..hhhhhhhc..',
    '...hhhhhhc..',
    '....hhhhh...',
    '....hhhhh...',
    '...hhhhhh...',
    '...hh..hh...',
  ],
  horse_archers: [
    '.....hh.....',
    '....hhhh..b.',
    '....hhhhhb#.',
    '...hhhhhhb#.',
    '..hhhhhhhb#.',
    '..hhhkhhhb#.',
    '..hhhhhhhb..',
    '...hhhhhh...',
    '....hhhhh...',
    '....hhhhh...',
    '...hhhhhh...',
    '...hh..hh...',
  ],
  guard: [
    '...g.g.g....',
    '...ggggg....',
    '............',
    '..gggggggg..',
    '..gccccccg..',
    '..gccccccg..',
    '..gccccccg..',
    '..gccccccg..',
    '...gccccg...',
    '....gccg....',
    '.....gg.....',
    '............',
  ],
};

/** 14x14 data URL of a regiment-kind glyph tinted with a side colour. */
export function regimentIconUrl(kind: RegimentKind, color: number): string {
  return cached(`rg|${kind}|${color}`, () => {
    const g = new Grid(14, 14);
    const rows = GLYPHS[kind] ?? GLYPHS.infantry;
    const c = lum(color) < 0.2 ? shade(color, 0.35) : color;
    const pal: Record<string, number> = { '#': STEEL, b: WOOD, g: GOLD, c, k: 0x201810, h: 0x8a5a34 };
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i < rows[j].length; i++) {
        const col = pal[rows[j][i]];
        if (col !== undefined) g.px(i + 1, j + 1, col);
      }
    g.outline(INK);
    return g.toUrl();
  });
}

/** Colours for the two sides; if the realm colours are too alike, the second side is shifted. */
export function sideColors(w: World, b: Battle): [number, number] {
  const a = w.realms.get(b.sides[0].realmId)?.color ?? 0xc8483a;
  let c = w.realms.get(b.sides[1].realmId)?.color ?? 0x3a6ec8;
  const d = (x: number, y: number): number =>
    Math.hypot(((x >> 16) & 255) - ((y >> 16) & 255), ((x >> 8) & 255) - ((y >> 8) & 255), (x & 255) - (y & 255));
  if (d(a, c) < 70) c = lum(a) > 0.45 ? mix(c, 0x101828, 0.6) : mix(c, 0xffffff, 0.55);
  return [a, c];
}

const TERRAIN = new WeakMap<World, Map<Id, { key: string; cv: HTMLCanvasElement }>>();

/** Live top-down view of a battlefield: terrain, regiments as oriented rectangles, volleys. */
export class BattleMap {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  /** Regiment id to emphasise (row hover). */
  hot: Id | null = null;

  constructor(
    private world: World,
    private battleId: Id,
    readonly w = 312,
    readonly h = 232,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.className = 'wp-bmap ws-pixel';
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
  }

  private scaleOf(b: Battle): number {
    return Math.min(this.w, this.h) / (2 * (b.radius + 1.5));
  }

  private terrainFor(b: Battle, sc: number): HTMLCanvasElement {
    let m = TERRAIN.get(this.world);
    if (!m) TERRAIN.set(this.world, (m = new Map()));
    const key = `${b.x}|${b.y}|${b.radius}|${this.w}x${this.h}`;
    const hit = m.get(b.id);
    if (hit && hit.key === key) return hit.cv;
    const cv = this.buildTerrain(b, sc);
    m.set(b.id, { key, cv });
    if (m.size > 12) m.delete(m.keys().next().value as Id);
    return cv;
  }

  private buildTerrain(b: Battle, sc: number): HTMLCanvasElement {
    const w = this.world;
    const cv = document.createElement('canvas');
    cv.width = this.w;
    cv.height = this.h;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#0b0d14';
    g.fillRect(0, 0, this.w, this.h);
    const r = Math.ceil(b.radius + 1);
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const tx = Math.floor(b.x) + dx;
        const ty = Math.floor(b.y) + dy;
        if (tx < 0 || ty < 0 || tx >= w.width || ty >= w.height_) continue;
        if (Math.hypot(tx + 0.5 - b.x, ty + 0.5 - b.y) > b.radius + 0.7) continue;
        const i = ty * w.width + tx;
        let c = biomeColor(w.biome[i]);
        c = shade(c, ((w.height[i] ?? SEA_LEVEL + 3) - (SEA_LEVEL + 9)) * 0.008 - 0.12);
        if (w.river[i] > 0) c = mix(c, 0x4f93d1, 0.7);
        if (w.structure[i] > 0) c = mix(c, 0xb09a78, 0.45);
        g.fillStyle = hexCss(c);
        const px = this.w / 2 + (tx - b.x) * sc;
        const py = this.h / 2 + (ty - b.y) * sc;
        g.fillRect(Math.floor(px), Math.floor(py), Math.ceil(sc) + 0, Math.ceil(sc) + 0);
      }
    // fade the field edge
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(this.w / 2, this.h / 2, (b.radius + 0.7) * sc, 0, Math.PI * 2);
    g.stroke();
    return cv;
  }

  draw(): void {
    const b = this.world.battles.get(this.battleId);
    const g = this.ctx;
    if (!b) return;
    const sc = this.scaleOf(b);
    g.drawImage(this.terrainFor(b, sc), 0, 0);
    const cols = sideColors(this.world, b);
    const cx = this.w / 2;
    const cy = this.h / 2;
    const X = (x: number): number => cx + (x - b.x) * sc;
    const Y = (y: number): number => cy + (y - b.y) * sc;

    // volleys: faint arcs fading with age
    for (const v of b.volleys ?? []) {
      const age = b.step - v.step;
      if (age < 0 || age > 14) continue;
      g.strokeStyle = `rgba(255,236,160,${(0.55 * (1 - age / 14)).toFixed(3)})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(X(v.fromX), Y(v.fromY));
      g.lineTo(X(v.toX), Y(v.toY));
      g.stroke();
    }

    // melee / target lines
    const byId = new Map<Id, Regiment>();
    for (const r of b.regiments ?? []) byId.set(r.id, r);

    const order = [...(b.regiments ?? [])].sort((p, q) => Number(p.state === 'routing') - Number(q.state === 'routing') || Number(q.state === 'gone') - Number(p.state === 'gone'));
    for (const r of order) {
      if (r.state === 'gone') continue;
      const col = hexCss(cols[r.side]);
      const frac = r.startMen > 0 ? Math.max(0, Math.min(1, r.men / r.startMen)) : 1;
      const front = Math.max(3, (r.frontage || 2) * sc);
      const depth = Math.max(3, Math.min(2, Math.max(0.6, r.men / Math.max(1, (r.frontage || 2) * 45))) * sc);
      g.save();
      g.translate(X(r.x), Y(r.y));
      g.rotate(r.facing || 0);
      if (r.state === 'routing') {
        g.globalAlpha = 0.9;
        g.strokeStyle = col;
        g.lineWidth = 1.5;
        g.setLineDash([2, 2]);
        g.strokeRect(-depth / 2, -front / 2, depth, front);
        g.setLineDash([]);
      } else {
        g.globalAlpha = 0.45 + 0.55 * frac;
        g.fillStyle = col;
        g.fillRect(-depth / 2, -front / 2, depth, front);
        g.globalAlpha = 1;
        g.lineWidth = 1;
        g.strokeStyle = r.state === 'melee' ? '#ff5a3c' : r.state === 'charging' ? '#ffd27a' : '#0b0d14';
        g.strokeRect(-depth / 2 + 0.5, -front / 2 + 0.5, depth - 1, front - 1);
      }
      if (this.hot === r.id) {
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2;
        g.strokeRect(-depth / 2 - 2, -front / 2 - 2, depth + 4, front + 4);
      }
      g.restore();
      // kind mark: a small dot in the middle (guard/general gets a pale crown dot)
      if (r.hasGeneral) {
        g.fillStyle = '#fff6d0';
        g.fillRect(Math.round(X(r.x)) - 2, Math.round(Y(r.y)) - 2, 4, 4);
        g.strokeStyle = '#000';
        g.lineWidth = 1;
        g.strokeRect(Math.round(X(r.x)) - 2.5, Math.round(Y(r.y)) - 2.5, 5, 5);
      } else if (r.kind === 'archers' || r.kind === 'skirmishers' || r.kind === 'horse_archers') {
        g.fillStyle = 'rgba(255,255,255,0.8)';
        g.fillRect(Math.round(X(r.x)), Math.round(Y(r.y)), 1, 1);
      } else if (r.kind === 'cavalry') {
        g.fillStyle = 'rgba(0,0,0,0.55)';
        g.fillRect(Math.round(X(r.x)) - 1, Math.round(Y(r.y)) - 1, 2, 2);
      }
    }
    // compass-ish label
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(0, this.h - 14, 118, 14);
    g.fillStyle = '#ebe4cf';
    g.font = '10px monospace';
    g.fillText(`field r${Math.round(b.radius)} tiles`, 4, this.h - 4);
  }
}

// ---- live redraw: one shared loop for every battle map currently in the document ----
const live = new Set<{ map: BattleMap; born: number }>();
let loopOn = false;
let lastDraw = 0;

function liveLoop(now: number): void {
  if (now - lastDraw >= 80) {
    lastDraw = now;
    for (const e of Array.from(live)) {
      if (e.map.canvas.isConnected) {
        try {
          e.map.draw();
        } catch {
          live.delete(e);
        }
      } else if (now - e.born > 1500) live.delete(e);
    }
  }
  if (live.size) requestAnimationFrame(liveLoop);
  else loopOn = false;
}

/** Keep a map redrawing ~12x/s for as long as its canvas is in the document. */
export function trackLive(map: BattleMap): void {
  live.add({ map, born: performance.now() });
  if (!loopOn) {
    loopOn = true;
    requestAnimationFrame(liveLoop);
  }
}
