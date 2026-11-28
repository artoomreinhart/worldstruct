// Dev harness for the panels: runs a real headless game in the page, fakes the shell, lays out the slots.
//   /dev/panels.html?ff=150&select=realm:largest|settlement:largest&at=0&tab=diplomacy&ledger=realms&only=inspector
//   /dev/panels.html?sheet=portraits|heraldry|symbols|banners|chars
// Params: seed, ff (years to simulate), select (list, see resolve()), at (index into the list to end on),
// tab (inspector tab label), ledger (ledger tab id; shows the ledger window), only=inspector|chronicle|ledger,
// run=1 (keep simulating while showing), fakebattle=1 [bt=seconds] (synthetic battle, select=battle), w/h unused.

import { newGame } from '../../../core/game';
import { SIM_MODULES } from '../../../modules';
import type { Character, EntityRef, Id } from '../../../core/types';
import { isAlive, realmPop } from '../../../core/util';
import type { Selection, UiShell } from '../../contract';
import '../../theme.css';
import { mountPanels } from '../index';
import { installFakeBattle } from '../../shell/fakebattle';
import { drawCharge, CHARGES, shieldUrl, shieldIconUrl, bannerUrl } from '../art/heraldry';
import { portraitUrl } from '../art/portrait';
import { symbolUrl } from '../art/symbols';
import { emblemUrl } from '../art/symbols';

const q = new URLSearchParams(location.search);
const root = document.getElementById('root')!;

function overlay(msg: string): void {
  let el = document.getElementById('err');
  if (!el) {
    el = document.createElement('pre');
    el.id = 'err';
    el.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:9999;margin:0;padding:8px;background:#7a1010;color:#fff;font:12px monospace;white-space:pre-wrap;max-height:50%;overflow:auto';
    document.body.appendChild(el);
  }
  el.textContent += msg + '\n';
}
window.addEventListener('error', (e) => overlay(`ERROR: ${e.message}\n${e.error?.stack ?? ''}`));
window.addEventListener('unhandledrejection', (e) => overlay(`REJECTION: ${(e.reason as Error)?.stack ?? e.reason}`));

// ---------------------------------------------------------------- contact sheets
function sheet(kind: string): void {
  document.body.style.cssText = 'background:#1b1f2e;color:#ddd;font:11px monospace;overflow:auto;height:auto';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;padding:10px;align-items:flex-start';
  document.body.appendChild(wrap);
  const img = (src: string, scale: number, w: number, h: number, label = ''): HTMLElement => {
    const d = document.createElement('div');
    d.style.cssText = 'text-align:center';
    const i = new Image();
    i.src = src;
    i.style.cssText = `width:${w * scale}px;height:${h * scale}px;image-rendering:pixelated;display:block`;
    d.appendChild(i);
    if (label) d.appendChild(document.createTextNode(label));
    return d;
  };
  const colors = [0xb8322a, 0x2c58b4, 0x2e8a40, 0x7a3a9a, 0xc4702a, 0x1f8a9a, 0x8a8a30, 0x703030];
  if (kind === 'portraits') {
    const roles = ['ruler', 'consort', 'heir', 'courtier', 'councillor', 'commander', 'priest', 'prophet', 'wanderer'];
    let n = 0;
    for (let r = 0; r < roles.length; r++)
      for (let k = 0; k < 8; k++) {
        const age = [8, 22, 35, 48, 58, 66, 75, 30][k];
        const sex = (k + r) % 2 ? 'f' : 'm';
        wrap.appendChild(img(portraitUrl({ seed: 1000 + n * 17, sex, age, skin: ((n * 37) % 100) / 100, hair: n % 6, color: colors[n % colors.length], role: roles[r], rank: k % 5, traits: k === 3 ? ['scarred', 'stern'] : k === 5 ? ['blessed'] : k === 6 ? ['maimed', 'cursed'] : k === 7 ? ['mad'] : [], dead: k === 4, faith: 0xc69cf0 }), 3, 32, 32));
        n++;
      }
  } else if (kind === 'chars') {
    const traitsets: string[][] = [[], ['compassionate'], ['sadistic'], ['saintly'], ['cursed'], ['wounded'], ['ill', 'drunkard'], ['scarred', 'wrathful']];
    for (let n = 0; n < 64; n++) wrap.appendChild(img(portraitUrl({ seed: 5 + n * 101, sex: n % 3 ? 'm' : 'f', age: 20 + (n % 5) * 14, skin: (n % 8) / 8, hair: n % 6, color: colors[n % 8], role: n % 9 === 0 ? 'ruler' : 'courtier', rank: n % 5, traits: traitsets[n % 8], dead: false }), 4, 32, 32));
  } else if (kind === 'heraldry') {
    for (let s = 0; s < 72; s++) wrap.appendChild(img(shieldUrl(s * 7919 + 3), 4, 26, 30, String(s)));
    for (let s = 0; s < 14; s++) {
      const cv = document.createElement('canvas');
      cv.width = 13;
      cv.height = 13;
      const g = cv.getContext('2d')!;
      void g;
      void drawCharge;
    }
    for (let s = 0; s < 20; s++) wrap.appendChild(img(shieldIconUrl(s * 31 + 1), 3, 14, 16));
    void CHARGES;
  } else if (kind === 'banners') {
    for (let s = 0; s < 24; s++) wrap.appendChild(img(bannerUrl(colors[s % 8], s * 977 + 5, s % 5), 4, 22, 30));
  } else {
    const kinds = ['animism', 'ancestor_worship', 'polytheism', 'henotheism', 'monotheism', 'dualism', 'pantheism', 'philosophy', 'mystery_cult'];
    for (const k of kinds) for (let s = 0; s < 6; s++) wrap.appendChild(img(symbolUrl(k, s + 3, colors[(s + kinds.indexOf(k)) % 8]), 4, 26, 26, k.slice(0, 6)));
    for (let s = 0; s < 16; s++) wrap.appendChild(img(emblemUrl(s, colors[s % 8]), 4, 18, 18));
  }
}

if (q.get('sheet')) {
  sheet(q.get('sheet')!);
} else void main();

// ---------------------------------------------------------------- game + shell
async function main(): Promise<void> {
  root.textContent = 'Simulating...';
  await new Promise((r) => setTimeout(r, 30));
  const seed = +(q.get('seed') ?? 4242);
  const ff = +(q.get('ff') ?? 120);
  const game = newGame({ seed, width: 128, height: 96, tribes: 8, name: 'Panelia' }, SIM_MODULES);
  const t0 = performance.now();
  for (let i = 0; i < ff * 360; i++) game.step();
  console.log(`simulated ${ff}y in ${(performance.now() - t0).toFixed(0)}ms, errors ${game.errorCount}`);
  const world = game.world;
  world.divine.power = world.divine.maxPower || 500;
  root.textContent = '';

  // layout
  const only = q.get('only');
  const style = document.createElement('style');
  style.textContent = `
    #stage { position: fixed; inset: 0; background: radial-gradient(#2a3a2a, #10151a); font-family: var(--ws-font-body); }
    #topbar { position: absolute; left: 0; right: 0; top: 0; height: 40px; background: #1b1f2e; border-bottom: 2px solid #080a10; color: #a39f8f; font: 12px var(--ws-font-label); padding: 12px; box-sizing: border-box; }
    #inspector { position: absolute; right: 0; top: 40px; bottom: 0; width: 340px; border-left: 2px solid #080a10; background: #1b1f2e; }
    #chronicle { position: absolute; left: 0; bottom: 0; width: 380px; height: 240px; border: 2px solid #080a10; }
    #ledger { position: absolute; left: calc(50% - 450px - 170px); top: 60px; width: 900px; height: 600px; border: 2px solid #080a10; background: #1b1f2e; box-shadow: 0 8px 0 rgba(0,0,0,.4); }
    #log { position: absolute; left: 640px; right: 350px; top: 0; height: 40px; line-height: 40px; font: 11px monospace; color: #9fd; padding: 0 6px; pointer-events: none; z-index: 5; white-space: nowrap; overflow: hidden; }
  `;
  document.head.appendChild(style);
  const stage = document.createElement('div');
  stage.id = 'stage';
  stage.className = 'ws-root';
  stage.style.pointerEvents = 'auto';
  const mk = (id: string): HTMLElement => {
    const d = document.createElement('div');
    d.id = id;
    stage.appendChild(d);
    return d;
  };
  const top = mk('topbar');
  const inspector = mk('inspector');
  const chronicle = mk('chronicle');
  const ledger = mk('ledger');
  const logEl = mk('log');
  document.body.appendChild(stage);
  const ledgerParam = q.get('ledger');
  ledger.style.display = ledgerParam || only === 'ledger' ? '' : 'none';
  if (only === 'inspector') {
    chronicle.style.display = 'none';
  }
  if (only === 'ledger') {
    inspector.style.display = 'none';
    chronicle.style.display = 'none';
    ledger.style.left = '20px';
  }
  if (only === 'chronicle') inspector.style.display = 'none';
  top.textContent = `PANELS DEV - seed ${seed}, ${ff} years simulated, ${world.settlements.size} settlements, ${[...world.realms.values()].filter((r) => r.destroyedTick === null).length} realms (errors: ${game.errorCount})`;

  const logLines: string[] = [];
  const log = (s: string): void => {
    logLines.push(s);
    if (logLines.length > 3) logLines.shift();
    logEl.textContent = logLines.join('  |  ');
  };

  // selection state + shell
  let sel: Selection = null;
  const subs = new Set<(s: Selection) => void>();
  let tip: HTMLElement | null = null;
  const shell: UiShell = {
    app: {} as never,
    ctx: game.ctx,
    selection: () => sel,
    select(s, o) {
      sel = s;
      log(`select ${s ? (s.type === 'tile' ? `tile ${s.x},${s.y}` : `${s.ref.type}:${s.ref.id}`) : 'null'}${o?.focus ? ' +focus' : ''}`);
      subs.forEach((cb) => cb(s));
    },
    onSelection(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    locate: () => null,
    focus: (ref) => log(`focus ${ref.type}:${ref.id}`),
    usePower(id, ref, ref2) {
      const res = game.ctx.api.powers.use(id, { x: 0, y: 0, radius: 1, first: true, ref, ref2 });
      log(`power ${id} ${ref.type}:${ref.id}${ref2 ? '+' + ref2.id : ''} -> ${res.ok ? 'ok' : 'fail'} ${res.message ?? ''}`);
      return res.ok;
    },
    toast: (t) => log(`toast ${t}`),
    openLedger(tab) {
      ledger.style.display = '';
      handle.showLedger(tab);
      log(`openLedger ${tab}`);
    },
    tooltip(el, content) {
      el.addEventListener('mouseenter', (e) => {
        const c = typeof content === 'function' ? content() : content;
        tip?.remove();
        tip = document.createElement('div');
        tip.className = 'ws-tooltip';
        if (typeof c === 'string') tip.textContent = c;
        else tip.appendChild(c);
        document.body.appendChild(tip);
        const r = (e.target as HTMLElement).getBoundingClientRect();
        tip.style.left = Math.min(innerWidth - 310, r.left) + 'px';
        tip.style.top = r.bottom + 4 + 'px';
      });
      el.addEventListener('mouseleave', () => {
        tip?.remove();
        tip = null;
      });
    },
  };

  const handle = mountPanels(shell, { inspector, chronicle, ledger });
  // ?fakebattle=1 (&bt=seconds): a synthetic battle; select=battle shows it
  const fake = installFakeBattle(game.ctx, shell);

  // ---- selections
  const aliveRealms = [...world.realms.values()].filter((r) => r.destroyedTick === null);
  const largestRealm = [...aliveRealms].filter((r) => r.liegeId === null).sort((a, b) => realmPop(world, b.id) - realmPop(world, a.id))[0];
  const pick = <T,>(arr: T[], i: number): T | undefined => arr[Math.min(i, arr.length - 1)];
  const resolve = (spec: string): Selection => {
    const [type, arg = ''] = spec.split(':');
    const n = arg === '' || isNaN(+arg) ? -1 : +arg;
    const ref = (t: EntityRef['type'], id: Id | undefined): Selection => (id === undefined ? null : { type: 'entity', ref: { type: t, id } });
    switch (type) {
      case 'tile': {
        const [x, y] = arg.split(',').map(Number);
        return { type: 'tile', x: x || 0, y: y || 0 };
      }
      case 'realm': {
        if (arg === 'largest') return ref('realm', largestRealm?.id);
        if (arg === 'vassal') return ref('realm', aliveRealms.find((r) => r.liegeId !== null)?.id);
        if (arg === 'dead') return ref('realm', [...world.realms.values()].find((r) => r.destroyedTick !== null)?.id);
        if (arg === 'small') return ref('realm', pick([...aliveRealms].sort((a, b) => a.settlementIds.length - b.settlementIds.length), 2)?.id);
        return ref('realm', n >= 0 ? n : aliveRealms[0]?.id);
      }
      case 'settlement': {
        const list = [...world.settlements.values()].sort((a, b) => b.pop - a.pop);
        return ref('settlement', arg === 'largest' ? list[0]?.id : n >= 0 ? n : pick(list, 3)?.id);
      }
      case 'character': {
        if (arg === 'ruler') return ref('character', largestRealm?.rulerId ?? undefined);
        if (arg === 'dead') return ref('character', [...world.characters.values()].filter((c) => c.deathTick !== null).sort((a, b) => b.prestige - a.prestige)[0]?.id);
        if (arg === 'prophet') return ref('character', [...world.characters.values()].find((c) => isAlive(c) && c.role === 'prophet')?.id);
        if (arg === 'priest') return ref('character', [...world.characters.values()].find((c) => isAlive(c) && c.role === 'priest')?.id);
        if (arg === 'commander') return ref('character', [...world.characters.values()].find((c) => isAlive(c) && c.role === 'commander')?.id);
        if (arg === 'family') {
          // someone with parents, spouse and children
          const c = [...world.characters.values()].find((x: Character) => isAlive(x) && x.fatherId !== null && x.spouseIds.length > 0 && x.childIds.length > 1 && world.characters.has(x.fatherId!));
          return ref('character', c?.id);
        }
        if (arg === 'child') return ref('character', [...world.characters.values()].find((c) => isAlive(c) && (world.tick - c.birthTick) / 360 < 12)?.id);
        return ref('character', n >= 0 ? n : [...world.characters.values()].find(isAlive)?.id);
      }
      case 'dynasty':
        return ref('dynasty', arg === 'largest' || n < 0 ? [...world.dynasties.values()].sort((a, b) => b.renown - a.renown)[0]?.id : n);
      case 'culture':
        return ref('culture', pick([...world.cultures.values()], n >= 0 ? n : 0)?.id);
      case 'religion':
        return ref('religion', pick([...world.religions.values()], n >= 0 ? n : 0)?.id);
      case 'war': {
        const wars = [...world.wars.values()];
        return ref('war', (wars.find((w) => w.endTick === null) ?? wars[wars.length - 1])?.id);
      }
      case 'battle':
        return ref('battle', [...world.battles.values()][0]?.id);
      case 'army':
        return ref('army', [...world.armies.values()][0]?.id);
      case 'unit':
        return ref('unit', [...world.units.values()][0]?.id);
    }
    return null;
  };
  const specs = (q.get('select') ?? '').split('|').filter(Boolean);
  const at = +(q.get('at') ?? specs.length - 1);
  specs.slice(0, at + 1).forEach((s) => {
    const r = resolve(s);
    if (r) shell.select(r);
    else log(`could not resolve ${s}`);
  });

  if (ledgerParam) handle.showLedger(ledgerParam);

  const tab = q.get('tab');
  if (tab) {
    setTimeout(() => {
      const t = [...inspector.querySelectorAll<HTMLElement>('.ws-tab')].find((b) => b.textContent!.toLowerCase().startsWith(tab.toLowerCase()));
      t?.click();
      const scrollTo = q.get('scroll');
      if (scrollTo) (inspector.querySelector('.wp-body') as HTMLElement).scrollTop = +scrollTo;
    }, 200);
  } else if (q.get('scroll')) {
    setTimeout(() => ((inspector.querySelector('.wp-body') as HTMLElement).scrollTop = +q.get('scroll')!), 300);
  }
  const act = q.get('click');
  if (act)
    setTimeout(() => {
      const el = act.startsWith('text:') ? [...inspector.querySelectorAll<HTMLElement>('button, .ws-tab')].find((b) => b.textContent!.toLowerCase().includes(act.slice(5).toLowerCase())) : inspector.querySelector<HTMLElement>(act);
      el?.click();
    }, 400);

  // ---- live years (feeds the overview charts)
  const live = +(q.get('live') ?? 0);
  for (let y = 0; y < live; y++) {
    for (let i = 0; i < 360; i++) game.step();
    handle.update(0.5);
  }

  // ---- loop
  let last = performance.now();
  const run = q.get('run') === '1';
  const loop = (now: number): void => {
    const dt = (now - last) / 1000;
    last = now;
    if (run) for (let i = 0; i < 6; i++) game.step();
    fake?.update(dt);
    handle.update(dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  (window as unknown as Record<string, unknown>).__game = game;
}
