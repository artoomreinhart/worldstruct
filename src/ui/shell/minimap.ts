// Minimap: 1 px per tile terrain/mode colouring (ImageData), overlay canvas with settlements + camera marker.

import { Biome, MAX_HEIGHT, SEA_LEVEL, SNOW_LEVEL, Structure } from '../../core/constants';
import { dominant, topLiege } from '../../core/util';
import { h } from '../dom';
import type { Hud } from './env';

const WIDTH_PX = 200;

const BIOME_RGB: Record<number, number> = {
  [Biome.Ocean]: 0x1c3a6a,
  [Biome.Coast]: 0x2f6ba3,
  [Biome.Lake]: 0x3b80c4,
  [Biome.Beach]: 0xe3d49a,
  [Biome.Grassland]: 0x6fae4a,
  [Biome.Forest]: 0x2f7a3c,
  [Biome.Rainforest]: 0x1f6b3a,
  [Biome.Savanna]: 0xb7b153,
  [Biome.Desert]: 0xe0c070,
  [Biome.Steppe]: 0xa8b36a,
  [Biome.Taiga]: 0x3f6f5f,
  [Biome.Tundra]: 0x9fb0a0,
  [Biome.Ice]: 0xeaf2f8,
  [Biome.Mountain]: 0x8a8680,
  [Biome.Swamp]: 0x4d6b4a,
  [Biome.Wasteland]: 0x5a4538,
};

export interface Minimap {
  refresh(): void;
  /** Redraw the buffer on the next slow tick (map mode changed etc.). */
  invalidate(): void;
  /** Redraw only the overlay (settlements, battle markers, camera) - cheap, used for the pulse. */
  overlay(): void;
}

export function createMinimap(hud: Hud): Minimap {
  const { world, renderer } = hud;
  const W = world.width;
  const H = world.height_;
  const dispH = Math.round((WIDTH_PX * H) / W);

  const base = h('canvas', { class: 'ws-pixel ws-mm-base', attrs: { width: String(W), height: String(H) }, style: `width:${WIDTH_PX}px;height:${dispH}px` });
  const over = h('canvas', { class: 'ws-mm-over', attrs: { width: String(WIDTH_PX), height: String(dispH) }, style: `width:${WIDTH_PX}px;height:${dispH}px` });
  const bctx = base.getContext('2d')!;
  const octx = over.getContext('2d')!;
  const img = bctx.createImageData(W, H);
  const px = new Uint32Array(img.data.buffer);

  const collapseBtn = h('button', { class: 'ws-btn ws-btn-icon ws-mm-toggle', text: '▾' });
  const mapBox = h('div', { class: 'ws-mm-map', style: `width:${WIDTH_PX}px;height:${dispH}px` }, base, over);
  const modeLabel = h('span', { class: 'ws-label ws-dim', text: '' });
  const panel = h(
    'div',
    { class: 'ws-minimap ws-panel' },
    h('div', { class: 'ws-mm-head' }, h('span', { class: 'ws-label', text: 'World map' }), modeLabel, collapseBtn),
    mapBox,
  );
  hud.root.appendChild(panel);
  hud.onDispose(() => panel.remove());
  hud.shell.tooltip(collapseBtn, 'Collapse / expand the minimap');
  collapseBtn.addEventListener('click', () => {
    const c = panel.classList.toggle('is-collapsed');
    collapseBtn.textContent = c ? '▴' : '▾';
  });

  // ---- navigation
  let dragging = -1;
  const navigate = (e: PointerEvent, instant: boolean): void => {
    const r = over.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    renderer.focus(Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y)), instant);
    drawOverlay();
  };
  over.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = e.pointerId;
    try {
      over.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    navigate(e, false);
    e.preventDefault();
  });
  over.addEventListener('pointermove', (e) => {
    if (e.pointerId === dragging) navigate(e, true);
  });
  const stop = (e: PointerEvent): void => {
    if (e.pointerId === dragging) dragging = -1;
  };
  over.addEventListener('pointerup', stop);
  over.addEventListener('pointercancel', stop);
  over.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---- drawing
  const rgbaOf = (rgb: number, a = 255): number => (a << 24) | ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff); // ABGR for little-endian
  const mix = (a: number, b: number, t: number): number => {
    const r = ((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t;
    const g = ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t;
    const bl = (a & 255) * (1 - t) + (b & 255) * t;
    return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
  };
  const shade = (rgb: number, k: number): number => {
    const r = Math.min(255, Math.round(((rgb >> 16) & 255) * k));
    const g = Math.min(255, Math.round(((rgb >> 8) & 255) * k));
    const b = Math.min(255, Math.round((rgb & 255) * k));
    return (r << 16) | (g << 8) | b;
  };

  const streetMap = world.geo?.kind === 'local';
  function terrainColor(i: number): number {
    const ht = world.height[i];
    const biome = world.biome[i];
    let c = BIOME_RGB[biome] ?? 0xff00ff;
    if (ht < SEA_LEVEL) {
      return shade(c, 0.7 + (ht / SEA_LEVEL) * 0.45);
    }
    if (ht >= SNOW_LEVEL && biome === Biome.Mountain) c = 0xf0f4f8;
    else if (world.river[i] > 0) c = 0x4f93d1;
    else c = shade(c, 0.78 + ((ht - SEA_LEVEL) / (MAX_HEIGHT - SEA_LEVEL)) * 0.55);
    if (streetMap && biome > Biome.Lake) {
      // a real place: its streets and buildings are the map
      const st = world.structure[i];
      if (world.road[i] > 0) c = world.road[i] === 2 ? 0x3c3d44 : 0x6d6658;
      else if (st !== 0 && st !== Structure.Farm && st !== Structure.Pasture) c = 0xd8c6a4;
    }
    return c;
  }

  let lastMode = '';
  let dirty = true;
  let sinceBuf = 99;

  function drawBuffer(): void {
    const mode = renderer.getMapMode();
    lastMode = mode;
    modeLabel.textContent = mode === 'terrain' ? '' : '· ' + mode;
    const cache = new Map<number, number>(); // settlement id -> mode colour (or -1)
    const colorOfSettlement = (sid: number): number => {
      let c = cache.get(sid);
      if (c !== undefined) return c;
      c = -1;
      const s = world.settlements.get(sid);
      if (s) {
        switch (mode) {
          case 'political': {
            const realm = world.realms.get(topLiege(world, s.realmId)) ?? world.realms.get(s.realmId);
            if (realm) c = realm.color;
            break;
          }
          case 'culture': {
            const cu = world.cultures.get(dominant(s.cultures));
            if (cu) c = cu.color;
            break;
          }
          case 'religion': {
            const re = world.religions.get(dominant(s.religions));
            if (re) c = re.color;
            break;
          }
          case 'population': {
            const t = Math.min(1, Math.log10(Math.max(10, s.pop)) / 4.2);
            c = t < 0.5 ? mix(0x3b7a4a, 0xe8d24a, t * 2) : mix(0xe8d24a, 0xe0302a, (t - 0.5) * 2);
            break;
          }
          case 'unrest': {
            c = mix(0x3b9a5a, 0xe0302a, Math.min(1, s.unrest / 60));
            break;
          }
        }
      }
      cache.set(sid, c);
      return c;
    };

    const owner = world.owner;
    const n = W * H;
    for (let i = 0; i < n; i++) {
      let c = terrainColor(i);
      if (mode !== 'terrain') {
        const sid = owner[i];
        const mc = sid >= 0 ? colorOfSettlement(sid) : -1;
        c = mc >= 0 ? mix(shade(c, 0.9), mc, 0.62) : shade(c, 0.55);
      }
      px[i] = rgbaOf(c);
    }
    bctx.putImageData(img, 0, 0);
  }

  function drawOverlay(): void {
    const sx = WIDTH_PX / W;
    const sy = dispH / H;
    octx.clearRect(0, 0, WIDTH_PX, dispH);
    for (const s of world.settlements.values()) {
      const big = s.tier >= 3 ? 4 : s.tier >= 2 ? 3 : 2;
      const realm = world.realms.get(topLiege(world, s.realmId));
      const x = Math.round(s.x * sx - big / 2);
      const y = Math.round(s.y * sy - big / 2);
      octx.fillStyle = '#000';
      octx.fillRect(x - 1, y - 1, big + 2, big + 2);
      octx.fillStyle = realm ? '#' + realm.color.toString(16).padStart(6, '0') : '#fff';
      octx.fillRect(x, y, big, big);
    }
    // pulsing red markers on live battles
    const beat = Math.floor(performance.now() / 300) % 2;
    for (const b of world.battles.values()) {
      if (b.endTick !== null) continue;
      const bx = Math.round(b.x * sx);
      const by = Math.round(b.y * sy);
      const r = beat ? 5 : 3;
      octx.fillStyle = '#000';
      octx.fillRect(bx - r - 1, by - r - 1, 2 * r + 2, 2 * r + 2);
      octx.fillStyle = beat ? '#ff3b2a' : '#c4271a';
      octx.fillRect(bx - r, by - r, 2 * r, 2 * r);
      octx.fillStyle = '#fff2c8';
      octx.fillRect(bx - 1, by - 1, 2, 2);
    }
    const cam = renderer.getCamera();
    const cx = Math.round(cam.x * sx);
    const cy = Math.round(cam.y * sy);
    octx.lineWidth = 3;
    octx.strokeStyle = '#000';
    octx.strokeRect(cx - 8.5, cy - 6.5, 17, 13);
    octx.lineWidth = 1;
    octx.strokeStyle = '#fff';
    octx.strokeRect(cx - 8.5, cy - 6.5, 17, 13);
  }

  return {
    invalidate() {
      dirty = true;
    },
    overlay() {
      if (!panel.classList.contains('is-collapsed')) drawOverlay();
    },
    refresh() {
      sinceBuf++;
      if (panel.classList.contains('is-collapsed')) return;
      if (dirty || renderer.getMapMode() !== lastMode || sinceBuf >= 4) {
        dirty = false;
        sinceBuf = 0;
        drawBuffer();
      }
      drawOverlay();
    },
  };
}
