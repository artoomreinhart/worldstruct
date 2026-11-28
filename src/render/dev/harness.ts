// Dev harness: renders a synthetic world with the real render core. URL params:
//   mode=terrain|political|culture|religion|population|unrest  zoom=0..7  rot=0..3  x= y=  w= h= seed=
//   battle=1 (scripted tactical battle: goto=battle bt=<fake days to skip> tps=<fake days/s, default 0.75> prerun=<seconds of real time to play before showing> bang=<axis rad> selbattle=1)
//   cursor=x,y,r  select=settlement:1|realm:1|army:5005  effects=0 (disable periodic effects)  still=1 (freeze movers)

import type { MapMode } from '../../core/api';
import { markAllDirty } from '../../core/grid';
import { createRenderer } from '../index';
import { buildSynth } from './synth';
import { BATTLE_ID, buildBattleSim, type BattleSim } from './battle';

function showError(text: string): void {
  let el = document.getElementById('err');
  if (!el) {
    el = document.createElement('pre');
    el.id = 'err';
    el.style.cssText =
      'position:fixed;left:0;top:0;right:0;z-index:99999;margin:0;padding:12px;background:rgba(160,0,0,.92);color:#fff;font:bold 16px monospace;white-space:pre-wrap;max-height:90vh;overflow:auto';
    document.body.appendChild(el);
  }
  el.textContent += text + '\n\n';
}
window.addEventListener('error', (e) => showError('ERROR: ' + e.message + '\n' + (e.error?.stack ?? '')));
window.addEventListener('unhandledrejection', (e) => showError('REJECTION: ' + String((e.reason && e.reason.stack) || e.reason)));

try {
  const q = new URLSearchParams(location.search);
  const W = Number(q.get('w')) || 192;
  const H = Number(q.get('h')) || 128;
  const seed = Number(q.get('seed')) || 1337;
  const synth = buildSynth({ width: W, height: H, seed });
  const ctx = synth.ctx;
  // ?battle=1: a scripted tactical battle (see ./battle.ts). bt = fake days to skip, tps = fake days per second (0 freezes)
  let bsim: BattleSim | null = null;
  const battleTps = q.has('tps') ? Number(q.get('tps')) : 0.75;
  if (q.get('battle') === '1') {
    bsim = buildBattleSim(ctx.world, { angle: Number(q.get('bang')) || 0 });
    if (q.has('bt')) bsim.jump(Number(q.get('bt')));
  }
  const renderer = createRenderer(ctx);
  ctx.renderer = renderer;
  renderer.mount(document.getElementById('viewport')!);
  markAllDirty(ctx.world);

  const mode = (q.get('mode') as MapMode) || 'terrain';
  renderer.setMapMode(mode);
  const cam: Record<string, number> = {};
  if (q.has('zoom')) cam.zoom = Number(q.get('zoom'));
  if (q.has('rot')) cam.rotation = Number(q.get('rot'));
  if (q.has('x')) cam.x = Number(q.get('x'));
  if (q.has('y')) cam.y = Number(q.get('y'));
  const go = q.get('goto');
  if (go === 'battle' && bsim) {
    cam.x = bsim.cx;
    cam.y = bsim.cy;
  } else if (go) {
    const [gt, gi] = go.split(':');
    const e: any = gt === 'settlement' ? ctx.world.settlements.get(Number(gi)) : gt === 'army' ? ctx.world.armies.get(Number(gi)) : ctx.world.units.get(Number(gi));
    if (e) {
      cam.x = e.x;
      cam.y = e.y;
    }
  }
  renderer.setCamera(cam);
  const cur = q.get('cursor');
  if (cur) {
    const [cx, cy, cr] = cur.split(',').map(Number);
    renderer.setCursor({ x: cx, y: cy }, cr || 0, 0xffffff);
  }
  const sel = q.get('select') ?? (q.get('selbattle') ? 'battle:' + BATTLE_ID : null);
  if (sel) {
    const [type, id] = sel.split(':');
    renderer.setSelection({ type: type as any, id: Number(id) });
  }

  const hud = document.createElement('div');
  hud.style.cssText = 'position:fixed;left:6px;bottom:4px;color:#9fb;font:11px monospace;pointer-events:none;text-shadow:0 0 3px #000';
  document.body.appendChild(hud);
  const modes: MapMode[] = ['terrain', 'political', 'culture', 'religion', 'population', 'unrest'];
  window.addEventListener('keydown', (e) => {
    const n = Number(e.key);
    if (n >= 1 && n <= 6) renderer.setMapMode(modes[n - 1]);
  });
  window.addEventListener('mousemove', (e) => {
    const t = renderer.pickTile(e.clientX, e.clientY);
    if (t && !q.has('cursor')) renderer.setCursor(t, 2, 0xffffff);
  });

  let selftest = '';
  if (q.get('selftest') === '1') {
    setTimeout(() => {
      let n = 0;
      let bad = 0;
      let far = 0;
      for (let k = 0; k < 400; k++) {
        const x = 20 + Math.floor(Math.random() * (W - 40));
        const y = 20 + Math.floor(Math.random() * (H - 40));
        const p = renderer.tileToScreen(x, y);
        if (!p) continue;
        n++;
        const t = renderer.pickTile(p.x, p.y);
        if (!t || t.x !== x || t.y !== y) {
          bad++;
          if (!t || Math.abs(t.x - x) + Math.abs(t.y - y) > 2) far++;
        }
      }
      selftest = ` pick ${n - bad}/${n} ok, ${far} far`;
    }, 1500);
  }
  if (q.get('inputtest') === '1') {
    const cv = renderer.canvas();
    const log: string[] = [];
    const snap = (l: string) => log.push(l + ' ' + JSON.stringify(renderer.getCamera(), (_k, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
    setTimeout(() => {
      snap('start');
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' }));
    }, 500);
    setTimeout(() => snap('afterE'), 1500);
    setTimeout(() => cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 400, clientY: 300, cancelable: true })), 1600);
    setTimeout(() => snap('afterWheelIn'), 1800);
    setTimeout(() => {
      cv.dispatchEvent(new PointerEvent('pointerdown', { button: 2, pointerId: 1, clientX: 600, clientY: 400, bubbles: true, cancelable: true }));
      cv.dispatchEvent(new PointerEvent('pointermove', { button: 2, pointerId: 1, clientX: 500, clientY: 400, bubbles: true }));
      cv.dispatchEvent(new PointerEvent('pointerup', { button: 2, pointerId: 1, bubbles: true }));
    }, 1900);
    setTimeout(() => snap('afterDragLeft100'), 2000);
    setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' })), 2100);
    setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD' })), 2600);
    setTimeout(() => snap('afterD'), 2700);
    setTimeout(() => {
      const el = document.createElement('pre');
      el.style.cssText = 'position:fixed;left:0;top:40px;color:#ff0;font:12px monospace;background:#000a';
      el.textContent = log.join(' // ');
      document.body.appendChild(el);
    }, 2800);
  }
  if (q.get('buildtest') === '1') {
    setTimeout(() => {
      markAllDirty(ctx.world);
      const n = ctx.world.dirtyChunks.size;
      const t0 = performance.now();
      let frames = 0;
      while (ctx.world.dirtyChunks.size > 0 && frames < 500) {
        renderer.render(0.016);
        frames++;
      }
      selftest += ` rebuild ${n} chunks in ${(performance.now() - t0).toFixed(0)}ms (${frames} frames)`;
    }, 2500);
  }
  if (bsim && q.has('prerun')) {
    // screenshots run on virtual time: play the battle forward synchronously at 30 fps
    const n = Math.round(Number(q.get('prerun')) * 30);
    for (let i = 0; i < n; i++) {
      bsim.update(1 / 30, battleTps);
      renderer.render(1 / 30);
    }
  }
  (window as any).harness = { ctx, renderer, synth };
  let last = performance.now();
  let fps = 60;
  const still = q.get('still') === '1';
  const effectsOn = q.get('effects') === '1' || (q.get('effects') !== '0' && !bsim);
  function frame(now: number): void {
    try {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      fps += (1 / Math.max(dt, 1e-4) - fps) * 0.05;
      if (!still) synth.step(dt);
      if (bsim) bsim.update(dt, battleTps);
      const c = renderer.getCamera();
      if (effectsOn) synth.effectsTick(dt, c.x, c.y);
      renderer.render(dt);
      hud.textContent = `${bsim ? 'day ' + bsim.day().toFixed(1) + ' ' + bsim.battle.phase + ' ' : ''}${renderer.getMapMode()} zoom ${c.zoom} rot ${c.rotation} cam ${c.x.toFixed(1)},${c.y.toFixed(1)} ${fps.toFixed(0)}fps dirty ${ctx.world.dirtyChunks.size}${selftest}`;
    } catch (err: any) {
      showError('FRAME: ' + (err?.stack ?? err));
      return;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
} catch (err: any) {
  showError('INIT: ' + (err?.stack ?? err));
}
