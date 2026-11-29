// Top bar: menu, world name, date, speed controls, divine power meter, world stats, map modes, ledger.

import type { MapMode } from '../../core/api';
import { SPEEDS } from '../../core/constants';
import { activeWars, formatDate, seasonOf } from '../../core/util';
import { activeBattles } from '../battleinfo';
import { fmt, h } from '../dom';
import type { Hud } from './env';

export interface Topbar {
  refresh(): void;
  togglePause(): void;
  setSpeed(i: number): void;
  cycleMap(): void;
  flashPower(): void;
}

const SEASONS = ['🌱 Spring', '☀️ Summer', '🍂 Autumn', '❄️ Winter'];
const SPEED_LABELS = ['❚❚', '▶', '▶▶', '▶▶▶', '▶▶▶▶', '1y/s', '3y/s', 'MAX'];
const SPEED_NAMES = ['Paused', 'Slow', 'Normal', 'Fast', 'Faster', 'A year a second', 'Three years a second', 'Maximum'];
const speedTip = (i: number): string =>
  SPEEDS[i] === Infinity
    ? `${SPEED_NAMES[i]}: as fast as your computer can simulate  (${i})`
    : `${SPEED_NAMES[i]}: ${SPEEDS[i]} days per second${SPEEDS[i] > 150 ? ', if your computer keeps up' : ''}  (${i})`;

const MAP_MODES: Array<{ mode: MapMode; icon: string; label: string; desc: string }> = [
  { mode: 'terrain', icon: '⛰️', label: 'Terrain', desc: 'Natural terrain and biomes' },
  { mode: 'political', icon: '👑', label: 'Political', desc: 'Realm borders and colours' },
  { mode: 'culture', icon: '🎭', label: 'Culture', desc: 'Dominant culture of each settlement' },
  { mode: 'religion', icon: '🕯️', label: 'Religion', desc: 'Dominant faith of each settlement' },
  { mode: 'population', icon: '👥', label: 'Population', desc: 'Where people live' },
  { mode: 'unrest', icon: '🔥', label: 'Unrest', desc: 'Discontent and revolt risk' },
];

export function createTopbar(hud: Hud): Topbar {
  const { app, world, ctx, renderer, shell } = hud;
  let lastSpeed = Math.max(1, app.getSpeed());

  // ---- left
  const menuBtn = h('button', { class: 'ws-btn ws-btn-icon', text: '☰', on: { click: () => hud.menus.open('main') } });
  shell.tooltip(menuBtn, 'Menu (Esc)');
  const nameEl = h('div', { class: 'ws-tb-name ws-title', text: world.name });
  const dateEl = h('div', { class: 'ws-tb-date' });
  const seasonEl = h('span', { class: 'ws-tb-season ws-dim' });
  shell.tooltip(dateEl, 'In-game date. One tick is one day; a year has 12 months of 30 days.');

  const speedBtns = SPEED_LABELS.map((label, i) => {
    const b = h('button', { class: 'ws-btn ws-speed', text: label, on: { click: () => setSpeed(i) } });
    shell.tooltip(b, i === 0 ? 'Pause  (Space)' : speedTip(i));
    return b;
  });
  const speeds = h('div', { class: 'ws-tb-speeds' }, speedBtns);

  // ---- divine power
  const meterFill = h('i');
  const meterText = h('span', { class: 'ws-meter-text' });
  const meter = h('div', { class: 'ws-meter' }, h('span', { class: 'ws-meter-ico', text: '✦' }), h('div', { class: 'ws-bar' }, meterFill, meterText));
  shell.tooltip(meter, () => {
    const d = world.divine;
    return d.sandbox
      ? 'Divine power: unlimited (sandbox world).'
      : `Divine power ${Math.floor(d.power)} / ${d.maxPower}\nSpent on miracles and wrath.\nIt regenerates from your followers and their fervour.`;
  });

  // ---- stats
  const stat = (icon: string, tip: string, tab: string): { el: HTMLButtonElement; val: HTMLElement } => {
    const val = h('span', { class: 'ws-stat-val', text: '0' });
    const el = h('button', { class: 'ws-btn ws-stat', on: { click: () => shell.openLedger(tab) } }, h('span', { class: 'ws-ico', text: icon }), val);
    shell.tooltip(el, tip);
    return { el, val };
  };
  const sPop = stat('👥', 'Total population of the world. Click for the settlement ledger.', 'settlements');
  const sSet = stat('🏘️', 'Settlements. Click for the settlement ledger.', 'settlements');
  const sRealm = stat('👑', 'Independent realms. Click for the realm ledger.', 'realms');
  const sWar = stat('⚔️', 'Wars being fought right now. Click for the war ledger.', 'wars');
  shell.tooltip(sWar.el, () => {
    const n = activeBattles(world).length;
    return `Wars being fought right now. Click for the war ledger.
${n ? `${n} battle${n > 1 ? 's' : ''} in progress  (B to watch the largest)` : 'No battle in progress.'}`;
  });
  const stats = h('div', { class: 'ws-tb-stats' }, sPop.el, sSet.el, sRealm.el, sWar.el);

  // ---- map modes
  const modeBtns = new Map<MapMode, HTMLButtonElement>();
  const modes = h('div', { class: 'ws-tb-modes' });
  for (const m of MAP_MODES) {
    const b = h('button', { class: 'ws-btn ws-btn-icon ws-mode', text: m.icon, on: { click: () => setMode(m.mode) } });
    shell.tooltip(b, `${m.label} map\n${m.desc}\n(M cycles)`);
    modeBtns.set(m.mode, b);
    modes.appendChild(b);
  }

  const ledgerBtn = h('button', { class: 'ws-btn ws-btn-icon', text: '📖', on: { click: () => hud.ledger.toggle() } });
  shell.tooltip(ledgerBtn, 'Ledger: realms, wars, peoples, faiths, chronicle  (L)');

  const bar = h(
    'div',
    { class: 'ws-topbar ws-panel' },
    menuBtn,
    nameEl,
    h('div', { class: 'ws-tb-datebox' }, dateEl, seasonEl),
    speeds,
    h('div', { class: 'ws-tb-spacer' }),
    meter,
    stats,
    modes,
    ledgerBtn,
  );
  hud.root.appendChild(bar);
  hud.onDispose(() => bar.remove());

  function setSpeed(i: number): void {
    if (i > 0) lastSpeed = i;
    app.setSpeed(i);
    hud.battles?.speedChosen(i);
    refresh();
  }
  function setMode(m: MapMode): void {
    renderer.setMapMode(m);
    refresh();
  }

  function refresh(): void {
    dateEl.textContent = formatDate(world.tick);
    seasonEl.textContent = SEASONS[seasonOf(world.tick)];
    const sp = app.getSpeed();
    const slow = !!hud.battles?.slowActive() && sp > 0;
    speedBtns.forEach((b, i) => b.classList.toggle('is-active', i === sp && !slow));
    speeds.classList.toggle('is-slowmo', slow);
    const d = world.divine;
    if (d.sandbox) {
      meterFill.style.width = '100%';
      meterText.textContent = '∞';
    } else {
      meterFill.style.width = `${Math.max(0, Math.min(100, (d.power / Math.max(1, d.maxPower)) * 100))}%`;
      meterText.textContent = `${Math.floor(d.power)} / ${d.maxPower}`;
    }
    let pop = 0;
    for (const s of world.settlements.values()) pop += s.pop;
    let realms = 0;
    for (const r of world.realms.values()) if (r.destroyedTick === null && r.liegeId === null && !r.landless && r.settlementIds.length > 0) realms++;
    sPop.val.textContent = fmt(pop);
    sSet.val.textContent = String(world.settlements.size);
    sRealm.val.textContent = String(realms);
    const wars = activeWars(world).length;
    sWar.val.textContent = String(wars);
    sWar.el.classList.toggle('is-hot', wars > 0);
    sWar.el.classList.toggle('is-battle', activeBattles(world).length > 0);
    const mode = renderer.getMapMode();
    for (const [m, b] of modeBtns) b.classList.toggle('is-active', m === mode);
    void ctx;
  }

  let flashT = 0;
  refresh();
  return {
    refresh,
    setSpeed,
    togglePause() {
      if (hud.battles?.slowActive()) {
        // pausing/resuming while watching keeps the slow-motion override
        app.setSpeed(app.getSpeed() === 0 ? Math.max(1, lastSpeed) : 0);
        refresh();
        return;
      }
      setSpeed(app.getSpeed() === 0 ? lastSpeed : 0);
    },
    cycleMap() {
      const i = MAP_MODES.findIndex((m) => m.mode === renderer.getMapMode());
      setMode(MAP_MODES[(i + 1) % MAP_MODES.length].mode);
    },
    flashPower() {
      meter.classList.remove('is-flash');
      void meter.offsetWidth;
      meter.classList.add('is-flash');
      window.clearTimeout(flashT);
      flashT = window.setTimeout(() => meter.classList.remove('is-flash'), 700);
    },
  };
}
