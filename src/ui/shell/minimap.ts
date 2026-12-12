// The terrain image is sampled at most twice the displayed size. Markers always use exact world coordinates.

import { Biome, Structure } from '../../core/constants';
import { dominant, topLiege } from '../../core/util';
import { h } from '../dom';
import { shade, terrainColor } from './atlas';
import type { Hud } from './env';

const MAX_WIDTH = 182;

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
  const WIDTH_PX = Math.max(12, Math.round(Math.min(MAX_WIDTH, 145 * W / H)));
  const dispH = Math.max(10, Math.min(145, Math.round((WIDTH_PX * H) / W)));
  const bw = Math.min(W, WIDTH_PX * 2), bh = Math.min(H, dispH * 2);
  const sample = new Uint32Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    const row = Math.floor((y + 0.5) * H / bh) * W;
    for (let x = 0; x < bw; x++) sample[y * bw + x] = row + Math.floor((x + 0.5) * W / bw);
  }

  const base = h('canvas', { class: 'ws-pixel ws-mm-base', attrs: { width: String(bw), height: String(bh) }, style: `width:${WIDTH_PX}px;height:${dispH}px` });
  const over = h('canvas', { class: 'ws-mm-over', attrs: { width: String(WIDTH_PX), height: String(dispH) }, style: `width:${WIDTH_PX}px;height:${dispH}px` });
  const bctx = base.getContext('2d')!;
  const octx = over.getContext('2d')!;
  const img = bctx.createImageData(bw, bh);
  const px = new Uint32Array(img.data.buffer);

  const collapseBtn = h('button', { class: 'ws-btn ws-btn-icon ws-mm-toggle', attrs: { 'aria-label': 'Toggle minimap' }, text: '▾' });
  const mapBox = h('div', { class: 'ws-mm-map', style: `width:${WIDTH_PX}px;height:${dispH}px` }, base, over);
  const modeLabel = h('span', { class: 'ws-label ws-dim', text: '' });
  const panel = h(
    'div',
    { class: 'ws-minimap ws-panel' },
    h('div', { class: 'ws-mm-head' }, h('span', { class: 'ws-label', text: world.name, title: 'World map' }), modeLabel, collapseBtn),
    mapBox,
  );
  if (window.innerWidth < 760 || window.innerHeight < 580) {
    panel.classList.add('is-collapsed');
    collapseBtn.textContent = '▴';
  }
  collapseBtn.setAttribute('aria-expanded', String(!panel.classList.contains('is-collapsed')));
  hud.root.appendChild(panel);
  hud.onDispose(() => panel.remove());
  hud.shell.tooltip(collapseBtn, 'Collapse / expand the minimap');
  collapseBtn.addEventListener('click', () => {
    const c = panel.classList.toggle('is-collapsed');
    collapseBtn.setAttribute('aria-expanded', String(!c));
    if (!c) { drawBuffer(); drawOverlay(); }
    collapseBtn.textContent = c ? '▴' : '▾';
  });

  // ---- navigation
  let dragging = -1;
  const navigate = (e: PointerEvent, instant: boolean): void => {
    const r = over.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W - 0.5;
    const y = ((e.clientY - r.top) / r.height) * H - 0.5;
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
  const streetMap = world.geo?.kind === 'local';
  function mapColor(i: number): number {
    let c = terrainColor(world, i);
    const biome = world.biome[i];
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
  let lastTick = -1, drawnAt = -Infinity;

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
    for (let p = 0; p < sample.length; p++) {
      const i = sample[p];
      let c = mapColor(i);
      if (mode !== 'terrain') {
        const sid = owner[i];
        const mc = sid >= 0 ? colorOfSettlement(sid) : -1;
        c = mc >= 0 ? mix(shade(c, 0.9), mc, 0.62) : shade(c, 0.55);
      }
      px[p] = rgbaOf(c);
    }
    bctx.putImageData(img, 0, 0);
    drawnAt = performance.now();
    lastTick = world.tick;
    dirty = false;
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
    const corners = renderer.viewCorners();
    octx.beginPath();
    for (const p of corners) octx.lineTo((p.x + 0.5) * sx, (p.y + 0.5) * sy);
    octx.closePath();
    octx.lineWidth = 3;
    octx.strokeStyle = '#102134';
    octx.stroke();
    octx.lineWidth = 1;
    octx.strokeStyle = '#fff4d2';
    octx.stroke();
    const cam = renderer.getCamera();
    octx.fillStyle = '#ffd36b';
    octx.fillRect(Math.round((cam.x + 0.5) * sx) - 1, Math.round((cam.y + 0.5) * sy) - 1, 3, 3);
  }

  return {
    invalidate() {
      dirty = true;
    },
    overlay() {
      if (!panel.classList.contains('is-collapsed')) drawOverlay();
    },
    refresh() {
      if (panel.classList.contains('is-collapsed')) return;
      const elapsed = performance.now() - drawnAt;
      if (renderer.getMapMode() !== lastMode || (dirty && elapsed > 150) || (lastTick !== world.tick && elapsed >= 950)) drawBuffer();
      drawOverlay();
    },
  };
}
