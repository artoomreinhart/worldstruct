import type { MapMode } from '../../core/api';
import { SPEEDS, WATCH_TPS } from '../../core/constants';
import { activeWars, dayOf, formatDate, monthOf, MONTH_NAMES, seasonOf, yearOf } from '../../core/util';
import { activeBattles } from '../battleinfo';
import { fmt, h } from '../dom';
import type { Hud } from './env';
import { icon, type IconName } from './icons';

export interface Topbar {
  refresh(): void;
  togglePause(): void;
  setSpeed(i: number): void;
  cycleMap(): void;
  flashPower(): void;
  escape(): boolean;
}

const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const SPEED_NAMES = ['Paused', 'Slow', 'Normal', 'Fast', 'Faster', '1 yr/s', '3 yr/s', 'Max', 'Battle 1×', 'Battle 0.5×'];
const MAP_MODES: Array<{ mode: MapMode; icon: IconName; label: string; desc: string }> = [
  { mode: 'terrain', icon: 'terrain', label: 'Terrain', desc: 'Land, rivers and settlements' },
  { mode: 'political', icon: 'crown', label: 'Political', desc: 'Realms and vassals' },
  { mode: 'culture', icon: 'scroll', label: 'Culture', desc: 'Dominant cultures' },
  { mode: 'religion', icon: 'bless', label: 'Religion', desc: 'Dominant faiths' },
  { mode: 'population', icon: 'life', label: 'Population', desc: 'Population density' },
  { mode: 'unrest', icon: 'war', label: 'Unrest', desc: 'Risk of revolt' },
];

export function createTopbar(hud: Hud): Topbar {
  const { app, world, renderer, shell } = hud;
  let lastSpeed = Math.max(1, app.getSpeed());
  let popup: { panel: HTMLElement; trigger: HTMLButtonElement } | null = null;
  const close = (restore = false): boolean => {
    if (!popup) return false;
    popup.panel.hidden = true;
    popup.trigger.setAttribute('aria-expanded', 'false');
    if (restore) popup.trigger.focus({ preventScroll: true });
    popup = null;
    return true;
  };
  function dropdown(trigger: HTMLButtonElement, panel: HTMLElement): void {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.addEventListener('click', () => {
      const open = panel.hidden;
      close();
      if (open) {
        popup = { panel, trigger };
        trigger.setAttribute('aria-expanded', 'true');
        panel.hidden = false;
      }
    });
  }
  hud.listen(document, 'pointerdown', (e: PointerEvent) => {
    if (popup && !popup.panel.contains(e.target as Node) && !popup.trigger.contains(e.target as Node)) close();
  }, true);
  hud.listen(document, 'focusin', (e: FocusEvent) => {
    if (popup && !popup.panel.contains(e.target as Node) && !popup.trigger.contains(e.target as Node)) close();
  });
  function action(name: IconName, text: string, tip: string, click?: () => void): HTMLButtonElement {
    const b = h('button', { class: 'ws-btn ws-action', attrs: { 'aria-label': text } }, icon(name));
    if (click) b.addEventListener('click', () => { close(); click(); });
    shell.tooltip(b, tip);
    return b;
  }

  const menu = action('menu', 'Game menu', 'Game menu  (Esc)', () => hud.menus.open('main'));
  const date = h('div', { class: 'ws-tb-date' });
  const season = h('div', { class: 'ws-tb-season' });
  let previousSeason = -1;
  const calendar = h('div', { class: 'ws-tb-datebox' }, date, season);
  shell.tooltip(calendar, () => formatDate(world.tick) + '\nOne tick is a day. A year has 12 months of 30 days each.');
  const pause = action('pause', 'Pause', 'Pause or resume  (Space)', togglePause);
  pause.classList.add('ws-pause');
  const speedName = h('span');
  const speedChoice = h('button', { class: 'ws-btn ws-speed-toggle', attrs: { 'aria-label': 'Simulation speed' } }, speedName, icon('down', 12));
  shell.tooltip(speedChoice, 'World speed (1–7) · Battle pace (8 or 9)');
  const speedList = h('div', { class: 'ws-picker ws-speed-list ws-panel' });
  const speedButtons = SPEEDS.slice(1).map((rate, index) => {
    const i = index + 1;
    const b = h('button', { class: 'ws-btn ws-speed', on: { click: () => setSpeed(i) } },
      h('kbd', { text: String(i) }), h('b', { text: SPEED_NAMES[i] }),
      h('small', { text: rate === Infinity ? 'Uncapped' : rate + ' days/s' }));
    if (rate < 1) {
      b.classList.add('ws-speed-battle');
      shell.tooltip(b, 'Run the campaign at ' + rate / WATCH_TPS + '× sandbox speed. Keep control of the camera.');
    }
    speedList.append(b);
    return b;
  });
  dropdown(speedChoice, speedList);
  const speeds = h('div', { class: 'ws-tb-speeds' }, pause, speedChoice, speedList);
  const clock = h('div', { class: 'ws-tb-clock ws-panel' }, menu, calendar, speeds);

  const meterFill = h('i');
  const meterText = h('span', { class: 'ws-meter-text' });
  const meter = h('div', { class: 'ws-meter', attrs: { 'aria-label': 'Divine power' } },
    icon('bless', 24), h('div', { class: 'ws-meter-body' }, meterText, h('div', { class: 'ws-bar' }, meterFill)));
  shell.tooltip(meter, () => world.divine.sandbox ? 'Unlimited divine power in sandbox worlds.'
    : 'Divine power replenishes as people worship you. Spend it on the tools below.');

  function stat(glyph: IconName, label: string, tab: string) {
    const val = h('span', { class: 'ws-stat-val' });
    const el = h('button', {
      class: 'ws-btn ws-stat', attrs: { 'aria-label': label },
      on: { click: () => { close(); shell.openLedger(tab); } },
    }, icon(glyph, 20), val);
    shell.tooltip(el, label + ' · Open the ledger');
    return { el, val };
  }
  const sPop = stat('life', 'World population', 'settlements');
  const sSet = stat('house', 'Settlements', 'settlements');
  const sRealm = stat('crown', 'Independent realms', 'realms');
  const sWar = stat('war', 'Active wars', 'wars');
  shell.tooltip(sWar.el, () => {
    const n = activeBattles(world, renderer.battleView).length;
    return n ? 'Active wars · ' + n + ' live battle' + (n === 1 ? '' : 's') + '  (B to watch)' : 'Active wars · No battles in progress';
  });
  const stats = h('div', { class: 'ws-tb-stats ws-panel' }, meter, sPop.el, sSet.el, sRealm.el, sWar.el);

  const modeButtons = new Map<MapMode, HTMLButtonElement>();
  const modeName = h('span');
  const modeChoice = h('button', { class: 'ws-btn ws-mode-toggle', attrs: { 'aria-label': 'Map layers' } },
    icon('layers', 21), modeName, icon('down', 12));
  shell.tooltip(modeChoice, 'Map layers  (M to cycle)');
  const modeList = h('div', { class: 'ws-picker ws-mode-list ws-panel' });
  for (const m of MAP_MODES) {
    const b = h('button', { class: 'ws-btn ws-mode', on: { click: () => setMode(m.mode) } },
      icon(m.icon, 24), h('span', null, h('b', { text: m.label }), h('small', { text: m.desc })));
    modeButtons.set(m.mode, b);
    modeList.appendChild(b);
  }
  dropdown(modeChoice, modeList);
  const find = action('search', 'Find on map', 'Find a place or person  (/)', () => hud.menus.open('find'));
  const ledger = action('book', 'World ledger', 'World ledger  (L)', () => hud.ledger.toggle());
  const actions = h('div', { class: 'ws-tb-actions ws-panel' }, modeChoice, modeList, find, ledger);
  const bar = h('div', { class: 'ws-topbar' }, clock, stats, actions);
  hud.root.appendChild(bar);
  hud.onDispose(() => { bar.remove(); window.clearTimeout(flashT); });

  function setSpeed(i: number): void {
    close();
    if (i > 0) lastSpeed = i;
    app.setSpeed(i);
    hud.battles?.speedChosen(i);
    refresh();
  }
  function togglePause(): void {
    const next = app.getSpeed() === 0 ? lastSpeed : 0;
    if (hud.battles?.slowActive()) { app.setSpeed(next); refresh(); }
    else setSpeed(next);
  }
  function setMode(m: MapMode): void {
    close();
    renderer.setMapMode(m);
    refresh();
  }
  let previousSpeed = -1;
  function refresh(): void {
    date.textContent = window.innerWidth < 460
      ? dayOf(world.tick) + ' ' + MONTH_NAMES[monthOf(world.tick)].slice(0, 3) + ' · Y' + yearOf(world.tick)
      : formatDate(world.tick);
    const current = seasonOf(world.tick);
    if (current !== previousSeason) {
      previousSeason = current;
      const label = SEASONS[current];
      season.replaceChildren(icon(label.toLowerCase() as IconName, 15), label);
    }
    const sp = app.getSpeed();
    const slow = !!hud.battles?.slowActive() && sp > 0;
    if (sp !== previousSpeed) {
      pause.replaceChildren(icon(sp ? 'pause' : 'play', 18));
      pause.setAttribute('aria-label', sp ? 'Pause' : 'Resume');
      pause.classList.toggle('is-paused', !sp);
      previousSpeed = sp;
    }
    speedName.textContent = slow ? 'Watch' : SPEED_NAMES[sp].replace('Battle ', '⚔ ');
    speedButtons.forEach((b, i) => b.classList.toggle('is-active', i + 1 === sp && !slow));
    const d = world.divine;
    meterFill.style.width = (d.sandbox ? 100 : Math.max(0, Math.min(100, d.power / Math.max(1, d.maxPower) * 100))) + '%';
    meterText.textContent = d.sandbox ? 'Unlimited' : Math.floor(d.power) + ' / ' + d.maxPower;
    let pop = 0, realms = 0;
    for (const s of world.settlements.values()) pop += s.pop;
    for (const r of world.realms.values()) if (r.destroyedTick === null && r.liegeId === null && !r.landless && r.settlementIds.length) realms++;
    sPop.val.textContent = fmt(pop);
    sSet.val.textContent = String(world.settlements.size);
    sRealm.val.textContent = String(realms);
    const wars = activeWars(world).length;
    sWar.val.textContent = String(wars);
    sWar.el.classList.toggle('is-hot', wars > 0);
    sWar.el.classList.toggle('is-battle', activeBattles(world).length > 0);
    const mode = renderer.getMapMode();
    modeName.textContent = MAP_MODES.find(m => m.mode === mode)?.label ?? '';
    for (const [m, b] of modeButtons) b.classList.toggle('is-active', m === mode);
  }

  let flashT = 0;
  refresh();
  return {
    refresh, setSpeed, togglePause,
    escape: () => close(true),
    cycleMap() {
      const i = MAP_MODES.findIndex(m => m.mode === renderer.getMapMode());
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
