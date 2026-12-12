// Battle awareness in the shell: the battle tray, alerts (toasts + optional auto-watch) and WATCH MODE
// (camera focus + slow motion + watch bar + result card). Everything null-checks: battles are deleted a few
// days after they end, realms and characters vanish.

import type { MapRect } from '../../core/api';
import { battleDay, SPEEDS, WATCH_TPS } from '../../core/constants';
import type { Battle, Id } from '../../core/types';
import { activeBattles, PHASE_SHORT, gradeBattle, leaderFallen, recall, remember, rememberAll, sideMen, sideMorale, sideStart, sideWithdrawn, totalMen, type BattleSnap } from '../battleinfo';
import { h } from '../dom';
import { sideColors } from '../panels/art/regiments';
import { regimentFocus } from './regiment-focus';
import { battleReview } from './battle-review';
import { BattleReport, battleOutcome } from './battle-report';
import { Env } from '../panels/core';
import { bannerIconSrc, pixelImg } from '../panels/links';
import type { Selection } from '../contract';
import { cssColor, type BattlesApi, type Hud } from './env';
import type { Toasts } from './toasts';

const LS_AUTO = 'ws.battles.autowatch';
const LS_COLLAPSED = 'ws.battles.collapsed';
const TRAY_ROWS = 5;
const NOTABLE_MEN = 300;
const NOTABLE_POP_SHARE = 0.02;
const RESULT_SECONDS = 9;
const FOLLOW_EVERY = 0.25;
const MANUAL_PAUSE_MS = 4000;

const lsGet = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: string): void => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
};

interface ResultData {
  grade: string;
  outcome?: string;
  winner: 0 | 1 | null;
  snap: BattleSnap;
  fallen: [boolean, boolean];
  name: string;
}

interface Watch {
  id: Id;
  warId: Id | null;
  savedSpeed: number;
  savedZoom: number | null;
  savedSel: Selection;
  /** We pushed the speed from 0 to 1 so the slow motion has an effect. */
  unpaused: boolean;
  /** The player chose a speed (or paused) while watching: do not restore the saved one. */
  userSpeed: boolean;
  /** Current slow-motion rate, null = normal speed. */
  tps: number | null;
  follow: boolean;
  lastCam: { x: number; y: number };
  autoUntil: number;
  manualAt: number;
  followAcc: number;
  width: number;
  height: number;
  rotation: number;
  result: ResultData | null;
  resultTime: number;
}

export function createBattles(hud: Hud, toasts: Toasts): BattlesApi {
  const { app, world, ctx, renderer, shell } = hud;
  const env = new Env(shell);
  const events = ctx.events;

  const realmShort = (id: Id): string => world.realms.get(id)?.name || 'Unknown';
  const realmColor = (id: Id, fallback: number): number => world.realms.get(id)?.color ?? fallback;
  const fmtN = (n: number): string => (n >= 10000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(Math.round(n)));

  let autoWatch = lsGet(LS_AUTO) === '1';
  const compact = window.matchMedia('(max-width: 740px), (max-height: 550px)');
  const trayPreference = lsGet(LS_COLLAPSED);
  let collapsed = trayPreference === null ? compact.matches : trayPreference === '1';
  let w: Watch | null = null;
  let ownsWatch = false;
  let popCache = 0;
  let popAt = -1e9;
  const alerted = new Set<Id>();
  let firstScan = true;

  // ------------------------------------------------------------------ tray
  const headCount = h('span', { class: 'ws-bt-count', text: '0' });
  const collapseBtn = h('button', {
    class: 'ws-btn ws-btn-icon ws-mm-toggle',
    attrs: { 'aria-label': 'Toggle battle list', 'aria-expanded': String(!collapsed) },
    text: collapsed ? '▾' : '▴',
  });
  const autoBox = h('input', { class: 'ws-bt-check', attrs: { type: 'checkbox' } }) as HTMLInputElement;
  autoBox.checked = autoWatch;
  const autoLabel = h('label', { class: 'ws-bt-auto' }, autoBox, h('span', { text: 'Auto-watch great battles' }));
  const rowsBox = h('div', { class: 'ws-bt-rows' });
  const moreEl = h('div', { class: 'ws-bt-more ws-dim', style: 'display:none' });
  const tray = h(
    'div',
    { class: `ws-battles ws-panel${collapsed ? ' is-collapsed' : ''}`, style: 'display:none' },
    h('div', { class: 'ws-bt-head' }, h('span', { class: 'ws-bt-ico', text: '⚔' }), h('span', { class: 'ws-label', text: 'Battles' }), headCount, h('span', { class: 'ws-tb-spacer' }), collapseBtn),
    h('div', { class: 'ws-bt-body' }, rowsBox, moreEl, autoLabel),
  );
  hud.root.appendChild(tray);
  hud.onDispose(() => tray.remove());
  shell.tooltip(collapseBtn, 'Show or hide the battle list');
  function collapse(value: boolean): void {
    collapsed = value;
    tray.classList.toggle('is-collapsed', collapsed);
    collapseBtn.textContent = collapsed ? '▾' : '▴';
    collapseBtn.setAttribute('aria-expanded', String(!collapsed));
  }
  hud.listen(compact, 'change', () => {
    if (lsGet(LS_COLLAPSED) === null) collapse(compact.matches);
  });
  shell.tooltip(autoLabel, 'When a great battle begins and you are not already watching one, jump in automatically in slow motion.\nGreat = 300+ men, 2% of the world, or involving a realm or person you follow.');
  collapseBtn.addEventListener('click', () => {
    collapse(!collapsed);
    lsSet(LS_COLLAPSED, collapsed ? '1' : '0');
  });
  autoBox.addEventListener('change', () => {
    autoWatch = autoBox.checked;
    lsSet(LS_AUTO, autoWatch ? '1' : '0');
  });

  interface Row {
    el: HTMLElement;
    update(b: Battle): void;
  }
  const rows = new Map<Id, Row>();

  function makeRow(b: Battle): Row {
    const id = b.id;
    const name = h('span', { class: 'ws-bt-name' });
    const phase = h('span', { class: 'ws-bt-phase' });
    const watchBtn = h('button', {
      class: 'ws-btn ws-bt-watch',
      text: 'Watch',
      on: {
        click: (ev) => {
          ev.stopPropagation();
          api.watch(id);
        },
      },
    });
    shell.tooltip(watchBtn, 'Watch this battle in slow motion  (B watches the largest)');
    const sw0 = h('span', { class: 'ws-swatch' });
    const sw1 = h('span', { class: 'ws-swatch' });
    const n0 = h('span', { class: 'ws-bt-realm' });
    const n1 = h('span', { class: 'ws-bt-realm is-right' });
    const bar0 = h('i');
    const bar1 = h('i');
    const bar = h('div', { class: 'ws-bt-bar' }, bar0, bar1);
    const m0 = h('span', { class: 'ws-bt-men' });
    const m1 = h('span', { class: 'ws-bt-men' });
    const el = h(
      'div',
      {
        class: 'ws-bt-row',
        on: {
          click: () => shell.select({ type: 'entity', ref: { type: 'battle', id } }, { focus: true }),
          dblclick: () => api.watch(id),
        },
      },
      h('div', { class: 'ws-bt-top' }, name, phase, watchBtn),
      h('div', { class: 'ws-bt-sides' }, h('span', { class: 'ws-bt-side' }, sw0, n0), bar, h('span', { class: 'ws-bt-side is-right' }, n1, sw1)),
      h('div', { class: 'ws-bt-nums' }, m0, m1),
    );
    shell.tooltip(el, () => {
      const cur = renderer.battleView(id);
      if (!cur) return 'This battle is over.';
      return `${cur.name}\n${realmShort(cur.sides[0].realmId)}: ${sideMen(cur, 0)} of ${sideStart(cur, 0)} men\n${realmShort(cur.sides[1].realmId)}: ${sideMen(cur, 1)} of ${sideStart(cur, 1)} men\nClick to inspect, double-click to watch.`;
    });
    return {
      el,
      update(cur) {
        const cols = sideColors(world, cur);
        const a = sideMen(cur, 0);
        const c = sideMen(cur, 1);
        const tot = Math.max(1, a + c);
        name.textContent = cur.name;
        phase.textContent = PHASE_SHORT[cur.phase] ?? cur.phase;
        phase.className = `ws-bt-phase is-${cur.phase}`;
        sw0.style.background = cssColor(cols[0]);
        sw1.style.background = cssColor(cols[1]);
        n0.textContent = realmShort(cur.sides[0].realmId);
        n1.textContent = realmShort(cur.sides[1].realmId);
        bar0.style.width = `${(a / tot) * 100}%`;
        bar0.style.background = cssColor(cols[0]);
        bar1.style.width = `${(c / tot) * 100}%`;
        bar1.style.background = cssColor(cols[1]);
        m0.textContent = fmtN(a);
        m1.textContent = fmtN(c);
        el.classList.toggle('is-watched', w?.id === id);
      },
    };
  }

  function refreshTray(list: Battle[]): void {
    tray.style.display = list.length || w ? '' : 'none';
    headCount.textContent = String(list.length);
    const sorted = [...list].sort((p, q) => totalMen(q) - totalMen(p) || p.id - q.id);
    const shown = sorted.slice(0, TRAY_ROWS);
    const keep = new Set(shown.map((b) => b.id));
    for (const [id, r] of rows) {
      if (!keep.has(id)) {
        r.el.remove();
        rows.delete(id);
      }
    }
    shown.forEach((b, i) => {
      let r = rows.get(b.id);
      if (!r) {
        r = makeRow(b);
        rows.set(b.id, r);
      }
      r.update(b);
      if (rowsBox.children[i] !== r.el) rowsBox.insertBefore(r.el, rowsBox.children[i] ?? null);
    });
    const extra = sorted.length - shown.length;
    moreEl.style.display = extra > 0 ? '' : 'none';
    if (extra > 0) moreEl.textContent = `+${extra} more`;
  }

  // ------------------------------------------------------------------ alerts
  function worldPop(): number {
    if (world.tick - popAt > 30 || popAt > world.tick) {
      popAt = world.tick;
      let p = 0;
      for (const s of world.settlements.values()) p += s.pop;
      popCache = p;
    }
    return popCache;
  }

  /** Why the player should care about a battle (null = routine). */
  function notableReason(b: Battle): string | null {
    const men = Math.max(totalMen(b), sideStart(b, 0) + sideStart(b, 1));
    if (men >= NOTABLE_MEN) return 'great';
    if (men >= NOTABLE_POP_SHARE * worldPop() && men > 0) return 'great';
    const realms = new Set<Id>([b.sides[0].realmId, b.sides[1].realmId]);
    const armies = new Set<Id>([...b.sides[0].armyIds, ...b.sides[1].armyIds]);
    const leaders = new Set<Id>();
    for (const s of b.sides) if (s.leaderId !== null) leaders.add(s.leaderId);
    for (const r of realms) {
      const rl = world.realms.get(r);
      if (rl?.rulerId !== null && rl?.rulerId !== undefined) leaders.add(rl.rulerId);
    }
    const sel = shell.selection();
    if (sel && sel.type === 'entity') {
      const { type, id } = sel.ref;
      if (type === 'realm' && realms.has(id)) return 'selected';
      if (type === 'army' && armies.has(id)) return 'selected';
      if (type === 'character' && (leaders.has(id) || (world.characters.get(id)?.armyId ?? -1) >= 0 && armies.has(world.characters.get(id)!.armyId!))) return 'selected';
      if (type === 'war' && b.warId === id) return 'selected';
    }
    for (const id of leaders) if (world.characters.get(id)?.favorite) return 'favourite';
    return null;
  }

  function placeName(b: Battle): string {
    const m = /^(?:The )?Battle of (.+)$/i.exec(b.name);
    if (m) return m[1];
    const s = b.settlementId !== null ? world.settlements.get(b.settlementId) : undefined;
    if (s) return s.name;
    let best: string | null = null;
    let bd = 20;
    for (const st of world.settlements.values()) {
      const d = Math.hypot(st.x - b.x, st.y - b.y);
      if (d < bd) {
        bd = d;
        best = st.name;
      }
    }
    return best ?? `${Math.round(b.x)}, ${Math.round(b.y)}`;
  }

  /** Evaluate a battle once for alerting. Returns true when the evaluation is final. */
  function considerAlert(b: Battle, fresh: boolean): boolean {
    if (alerted.has(b.id)) return true;
    const men = Math.max(totalMen(b), sideStart(b, 0) + sideStart(b, 1));
    if (men === 0 && world.tick - b.startTick < 2) return false; // not deployed yet: look again shortly
    alerted.add(b.id);
    if (!fresh) return true; // already running when we (re)loaded: no alert
    const why = notableReason(b);
    if (!why) return true;
    const id = b.id;
    toasts.alert(
      `The armies of ${realmShort(b.sides[0].realmId)} and ${realmShort(b.sides[1].realmId)} meet at ${placeName(b)}`,
      'bad',
      { label: 'Watch', run: () => api.watch(id) },
      () => {
        const cur = world.battles.get(id);
        if (cur) {
          renderer.focus(cur.x, cur.y);
          shell.select({ type: 'entity', ref: { type: 'battle', id } });
        }
      },
      '⚔',
    );
    if (autoWatch && !w) api.watch(id);
    return true;
  }

  const offStart = events.on('battleStarted', (e: { battleId: Id }) => {
    const b = world.battles.get(e.battleId);
    if (b) {
      remember(world, b);
      considerAlert(b, true);
    }
    scan();
  });
  const offEnd = events.on('battleEnded', () => scan());
  hud.onDispose(offStart);
  hud.onDispose(offEnd);

  /** Re-scan everything: events can be missed across loads and sub-day starts. */
  function scan(): void {
    let list: Battle[] = [];
    try {
      list = activeBattles(world, renderer.battleView);
      rememberAll(world);
      for (const b of list) {
        if (!alerted.has(b.id)) considerAlert(b, !firstScan && world.tick - b.startTick <= 2);
      }
      firstScan = false;
    } catch (err) {
      console.error('[ui] battle scan failed', err);
    }
    refreshTray(list);
  }

  // ------------------------------------------------------------------ watch bar
  const report = new BattleReport(hud.presentation.battleCue);
  const wbTitle = h('span', { class: 'ws-wb-title ws-title' });
  const wbDay = h('span', { class: 'ws-wb-day ws-dim' });
  const speedDefs: Array<{ tps: number | null; label: string; tip: string }> = [
    { tps: WATCH_TPS / 2, label: '0.5×', tip: 'Watch at half battle speed' },
    { tps: WATCH_TPS, label: '1×', tip: 'Watch at standard battle speed' },
    { tps: WATCH_TPS * 2, label: '2×', tip: 'Watch at double battle speed' },
    { tps: null, label: 'World', tip: 'Return to your world speed' },
  ];
  const speedBtns = speedDefs.map((d) => {
    const b = h('button', { class: 'ws-btn ws-wb-speed', text: d.label, attrs: { 'aria-label': d.tip }, on: { click: () => setWatchTps(d.tps) } });
    shell.tooltip(b, d.tip);
    return b;
  });
  const followBtn = h('button', { class: 'ws-btn ws-btn-icon ws-wb-follow is-active', text: '⌖', attrs: { 'aria-label': 'Follow battle' }, on: { click: () => toggleFollow() } });
  shell.tooltip(followBtn, 'Follow: keep the camera on the battle (pause it by panning)');
  const stopBtn = h('button', { class: 'ws-btn ws-wb-stop', attrs: { 'aria-label': 'Stop watching' }, on: { click: () => api.stop() } }, 'Stop', h('span', { text: ' watching' }));
  shell.tooltip(stopBtn, 'Leave watch mode  (Esc)');

  interface SideUi {
    el: HTMLElement;
    banner: HTMLElement;
    name: HTMLElement;
    men: HTMLElement;
    fill: HTMLElement;
    morale: HTMLElement;
    spirit: HTMLElement;
    key: string;
  }
  const mkSide = (right: boolean): SideUi => {
    const banner = h('span', { class: 'ws-wb-banner' });
    const name = h('span', { class: 'ws-wb-realm' });
    const men = h('span', { class: 'ws-wb-men' });
    const fill = h('i');
    const morale = h('i');
    const spirit = h('span', { class: 'ws-wb-spirit' });
    const el = h(
      'div',
      { class: `ws-wb-side${right ? ' is-right' : ''}` },
      h('div', { class: 'ws-wb-who' }, banner, name, spirit),
      h('div', { class: 'ws-wb-bar' }, fill, men),
      h('div', { class: 'ws-wb-mor' }, morale),
    );
    return { el, banner, name, men, fill, morale, spirit, key: '' };
  };
  const sideA = mkSide(false);
  const sideB = mkSide(true);
  const wbCaption = h('div', { class: 'ws-wb-caption', attrs: { role: 'status' } });
  const bar = h(
    'div',
    { class: 'ws-watchbar ws-panel' },
    h('div', { class: 'ws-wb-head' }, h('span', { class: 'ws-bt-ico', text: '⚔' }), wbTitle, wbDay, h('span', { class: 'ws-tb-spacer' }), ...speedBtns, followBtn, stopBtn),
    h('div', { class: 'ws-wb-sides' }, sideA.el, h('span', { class: 'ws-wb-vs ws-dim', text: 'vs' }), sideB.el),
    wbCaption,
  );
  const scrub = h('input', {
    attrs: { type: 'range', 'aria-label': 'Battle replay position', min: '0', max: '1', step: '1' },
    on: { input: () => seek(Number(scrub.value)) },
  });
  const replayPlay = h('button', {
    class: 'ws-btn ws-replay-play', text: 'Pause',
    on: { click: () => {
      app.setSpeed(app.getSpeed() === 0 ? 1 : 0);
      hud.refresh();
    } },
  });
  const replayStep = (amount: number) => h('button', {
    class: 'ws-btn ws-replay-step', text: amount < 0 ? '‹' : '›',
    attrs: { 'aria-label': amount < 0 ? 'Previous battle step' : 'Next battle step' },
    on: { click: () => {
      const timeline = renderer.battleTimeline();
      if (timeline) seek((amount < 0 ? Math.ceil(timeline.position) : Math.floor(timeline.position)) + amount);
    } },
  });
  const replay = h('div', { class: 'ws-replay ws-panel' },
    h('span', { class: 'ws-label', text: 'Replay' }),
    replayPlay, replayStep(-1), scrub, replayStep(1),
    h('button', { class: 'ws-btn', text: 'Result', on: { click: () => seek(Number(scrub.max), false) } }),
  );
  replay.hidden = true;

  function replayVisible(yes: boolean): void {
    replay.hidden = !yes;
    hud.root.classList.toggle('is-replay', yes);
  }

  function seek(position: number, pause = true): void {
    if (!w) return;
    if (pause) app.setSpeed(0);
    renderer.seekBattle(position);
    report.reset();
    refreshBar();
    hud.refresh();
  }

  function replayBattle(position = 0): void {
    if (!w) return;
    const timeline = renderer.battleTimeline();
    if (!timeline) return;
    w.result = null;
    w.resultTime = 0;
    resultEl.style.display = 'none';
    hud.tools.arm(null);
    replayVisible(true);
    scrub.max = String(timeline.last);
    scrub.value = String(position);
    seek(position, false);
    setWatchTps(WATCH_TPS);
    const b = renderer.battleView(w.id);
    if (b && w.follow) aim(b, true);
  }

  const resultEl = h('div', { class: 'ws-watchresult ws-panel', style: 'display:none' });
  const badge = regimentFocus(() => untrack(true));
  let tracked: number | null = null;
  let trackArea: MapRect | null = null;
  let trackedStep = -1;
  const wrap = h('div', { class: 'ws-watch', style: 'display:none' }, bar, replay, badge.node, resultEl);
  const observer = new ResizeObserver(() => { trackArea = null; });
  observer.observe(wrap);
  observer.observe(hud.root);
  const inspector = hud.root.querySelector('.ws-inspector');
  if (inspector) observer.observe(inspector);
  hud.onDispose(() => observer.disconnect());
  hud.root.appendChild(wrap);
  hud.onDispose(() => wrap.remove());

  function setSide(ui: SideUi, b: Battle, side: 0 | 1, color: number): void {
    const s = b.sides[side];
    const key = `${b.id}|${s.realmId}`;
    if (ui.key !== key) {
      ui.key = key;
      ui.banner.replaceChildren();
      const realm = world.realms.get(s.realmId);
      if (realm) ui.banner.appendChild(pixelImg(bannerIconSrc(env, realm), 28, 32));
    }
    const men = sideMen(b, side) + sideWithdrawn(b, side);
    const start = Math.max(1, sideStart(b, side));
    ui.name.textContent = realmShort(s.realmId);
    ui.men.textContent = `${Math.round(men).toLocaleString('en-US')} / ${Math.round(start).toLocaleString('en-US')}`;
    ui.fill.style.width = `${Math.max(0, Math.min(100, (men / start) * 100))}%`;
    ui.fill.style.background = cssColor(color);
    const m = sideMorale(b, side);
    ui.spirit.textContent = Math.round(m) + '%';
    ui.spirit.setAttribute('aria-label', 'Morale ' + Math.round(m) + ' percent');
    ui.morale.style.width = `${Math.max(0, Math.min(100, m))}%`;
    const moraleColor = m >= 60 ? '#93db87' : m >= 30 ? '#f3c372' : '#fe8578';
    ui.morale.style.background = moraleColor;
    ui.spirit.style.color = moraleColor;
  }

  function refreshBar(): void {
    if (!w) return;
    const b = renderer.battleView(w.id);
    wrap.style.display = '';
    hud.root.classList.add('is-watching');
    speedBtns.forEach((btn, i) => {
      const active = speedDefs[i].tps === w!.tps;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    followBtn.setAttribute('aria-pressed', String(w.follow));
    followBtn.classList.toggle('is-active', w.follow);
    if (!b) return; // vanished: update() deals with it
    const cols = sideColors(world, b);
    wbTitle.textContent = b.name;
    wbDay.textContent = `day ${battleDay(b.step)}`;
    setSide(sideA, b, 0, cols[0]);
    setSide(sideB, b, 1, cols[1]);
    const entry = report.update(b, [realmShort(b.sides[0].realmId), realmShort(b.sides[1].realmId)]);
    if (wbCaption.textContent !== entry.text) wbCaption.textContent = entry.text;
    wbCaption.className = 'ws-wb-caption is-' + b.phase;
    wbCaption.classList.toggle('with-side', entry.side !== null);
    if (entry.side !== null) wbCaption.style.setProperty('--side', cssColor(cols[entry.side]));
    // keep toasts below the bar
    const hgt = wrap.offsetHeight;
    if (hgt > 0) hud.root.style.setProperty('--ws-watch-h', `${hgt + 8}px`);
  }

  // ------------------------------------------------------------------ result card
  function buildResult(b: Battle): ResultData {
    const snap = remember(world, b);
    const ratio: [number, number] = [snap.startMen[0] > 0 ? snap.losses[0] / snap.startMen[0] : 0, snap.startMen[1] > 0 ? snap.losses[1] / snap.startMen[1] : 0];
    return {
      grade: gradeBattle(snap.winner, ratio),
      outcome: battleOutcome(b, [realmShort(b.sides[0].realmId), realmShort(b.sides[1].realmId)]),
      winner: snap.winner,
      snap,
      fallen: [leaderFallen(world, snap.leaderIds[0], snap.startTick), leaderFallen(world, snap.leaderIds[1], snap.startTick)],
      name: snap.name,
    };
  }

  let resultFill: HTMLElement | null = null;
  function showResult(r: ResultData): void {
    replayVisible(false);
    const s = r.snap;
    const cols: [number, number] = (() => {
      const b = world.battles.get(s.id);
      return b ? sideColors(world, b) : [realmColor(s.realmIds[0], 0xc8483a), realmColor(s.realmIds[1], 0x3a6ec8)];
    })();
    const pct = (i: 0 | 1): string => (s.startMen[i] > 0 ? ` (${Math.round((s.losses[i] / s.startMen[i]) * 100)}%)` : '');
    const winRealm = r.winner !== null ? world.realms.get(s.realmIds[r.winner]) : undefined;
    const lossLine = (i: 0 | 1): HTMLElement =>
      h('div', { class: 'ws-wr-loss' }, h('span', { class: 'ws-swatch', style: `background:${cssColor(cols[i])}` }), h('span', { text: `${realmShort(s.realmIds[i])} lost ${Math.round(s.losses[i]).toLocaleString('en-US')}${pct(i)}` }));
    const gens: string[] = [];
    for (const i of [0, 1] as const) {
      if (!r.fallen[i]) continue;
      const id = s.leaderIds[i];
      const c = id !== null ? world.characters.get(id) : undefined;
      gens.push(`${c ? c.name : 'The general'} of ${realmShort(s.realmIds[i])} has fallen`);
    }
    resultFill = h('i');
    resultEl.replaceChildren(
      h('div', { class: `ws-wr-grade is-${r.grade.split(' ')[0].toLowerCase()}`, text: r.grade }),
      h(
        'div',
        { class: 'ws-wr-victor' },
        winRealm ? pixelImg(bannerIconSrc(env, winRealm), 28, 32) : null,
        h('span', { text: r.winner !== null ? `${realmShort(s.realmIds[r.winner])} holds the field` : 'Neither side holds the field' }),
      ),
      lossLine(0),
      lossLine(1),
      r.outcome ? h('div', { class: 'ws-wr-outcome', text: r.outcome }) : '',
      ...gens.map((t) => h('div', { class: 'ws-wr-gen', text: '✝ ' + t })),
      battleReview(renderer.battleReview(), [realmShort(s.realmIds[0]), realmShort(s.realmIds[1])],
        [cssColor(cols[0]), cssColor(cols[1])], replayBattle),
      h('div', { class: 'ws-wr-foot' },
        renderer.battleTimeline() ? h('button', { class: 'ws-btn ws-replay-again', text: 'Replay', on: { click: () => replayBattle() } }) : null,
        h('div', { class: 'ws-wr-timer' }, resultFill),
        h('button', { class: 'ws-btn ws-continue', text: 'Continue', on: { click: () => api.stop() } }),
      ),
    );
    resultEl.style.display = '';
  }

  // ------------------------------------------------------------------ watch mode
  function setWatchTps(tps: number | null): void {
    if (!w) return;
    w.tps = tps;
    app.setWatchSpeed(tps);
    ownsWatch = tps !== null;
    if (tps !== null && app.getSpeed() === 0) {
      app.setSpeed(1);
      w.unpaused = true;
    }
    hud.refresh();
    refreshBar();
  }

  function untrack(refit: boolean): void {
    if (tracked === null) return;
    tracked = null;
    trackArea = null;
    badge.hide();
    renderer.highlightRegiment(null);
    if (!w) return;
    const b = renderer.battleView(w.id);
    if (refit && b && b.endTick === null) aim(b, true);
  }

  function track(id: Id): void {
    if (!w || w.result) return;
    if (tracked === id) return untrack(true);
    const b = renderer.battleView(w.id);
    if (!b || b.endTick !== null) return;
    const unit = b.regiments.find(r => r.id === id);
    if (!unit || unit.state === 'gone' || !unit.men) return;
    w.follow = true;
    tracked = id;
    trackedStep = -1;
    renderer.highlightRegiment(id);
    followUnit(b, true);
    refreshBar();
  }

  function followUnit(b: Battle, fit = false): void {
    const unit = b.regiments.find(r => r.id === tracked);
    if (!unit || unit.state === 'gone' || unit.men <= 0 || b.endTick !== null) return untrack(b.endTick === null);
    if (trackedStep !== b.step) {
      trackedStep = b.step;
      badge.show(b, unit, realmShort(unit.realmId), cssColor(sideColors(world, b)[unit.side]));
    }
    if (fit || !trackArea) trackArea = watchBounds();
    renderer.focusBattle(b, trackArea, fit, tracked);
  }

  function toggleFollow(): void {
    if (!w) return;
    untrack(false);
    w.follow = !w.follow;
    const b = renderer.battleView(w.id);
    if (w.follow && b) aim(b, true);
    refreshBar();
  }

  function watchBounds() {
    const width = window.innerWidth, height = window.innerHeight;
    const header = wrap.getBoundingClientRect();
    const panel = inspector?.getBoundingClientRect();
    const dock = hud.root.querySelector('.ws-toolbar')?.getBoundingClientRect();
    const short = height <= 550;
    return {
      left: 7,
      right: panel?.width ? panel.left - 8 : width - 7,
      top: short ? 61 : header.bottom + 6,
      bottom: short ? header.top - 5 : dock?.height ? dock.top - 5 : height - 10,
    };
  }

  function aim(b: Battle, fit: boolean): void {
    if (!w) return;
    if (renderer.focusBattle(b, watchBounds(), fit)) {
      w.autoUntil = performance.now() + (fit ? 1500 : 900);
      w.manualAt = 0;
    }
    const cam = renderer.getCamera();
    w.lastCam = { x: cam.x, y: cam.y };
    w.width = window.innerWidth;
    w.height = window.innerHeight;
    w.rotation = cam.rotation;
  }

  function watch(id: Id): void {
    const b = renderer.battleView(id);
    if (!b) {
      toasts.toast('That battle is over.', 'info');
      return;
    }
    if (b.endTick !== null || b.winner !== null) {
      shell.select({ type: 'entity', ref: { type: 'battle', id } }, { focus: true });
      return;
    }
    remember(world, world.battles.get(id) ?? b);
    untrack(false);
    report.reset();
    replayVisible(false);
    renderer.watchBattle(id);
    if (w) {
      // switch target, keep the saved state
      w.id = id;
      w.warId = b.warId;
      w.result = null;
      resultEl.style.display = 'none';
      shell.select({ type: 'entity', ref: { type: 'battle', id } });
      aim(b, true);
      if (w.tps === null) setWatchTps(WATCH_TPS);
      scan();
      refreshBar();
      return;
    }
    const cam = renderer.getCamera();
    const tps = Math.min(WATCH_TPS, SPEEDS[app.getSpeed()] || WATCH_TPS);
    w = {
      id,
      warId: b.warId,
      savedSpeed: app.getSpeed(),
      savedZoom: typeof cam.zoom === 'number' ? cam.zoom : null,
      savedSel: shell.selection(),
      unpaused: false,
      userSpeed: false,
      tps,
      follow: true,
      lastCam: { x: cam.x, y: cam.y },
      autoUntil: 0,
      manualAt: 0,
      followAcc: 0,
      width: window.innerWidth,
      height: window.innerHeight,
      rotation: cam.rotation,
      result: null,
      resultTime: 0,
    };
    resultEl.style.display = 'none';
    shell.select({ type: 'entity', ref: { type: 'battle', id } });
    app.setWatchSpeed(tps);
    ownsWatch = true;
    if (app.getSpeed() === 0) {
      app.setSpeed(1);
      w.unpaused = true;
    }
    hud.refresh();
    scan();
    refreshBar();
    aim(b, true);
  }

  /** Leave watch mode. `ui` false = we are being disposed (do not touch the renderer or selection). */
  function leave(ui: boolean): void {
    const cur = w;
    w = null;
    // ALWAYS clear the slow-motion override first
    if (ownsWatch || app.getWatchSpeed() !== null) {
      try {
        app.setWatchSpeed(null);
      } catch (err) {
        console.error('[ui] clearing watch speed failed', err);
      }
    }
    ownsWatch = false;
    if (!cur) return;
    report.reset();
    replayVisible(false);
    untrack(false);
    renderer.watchBattle(null);
    try {
      if (!cur.userSpeed && app.getSpeed() > 0) app.setSpeed(cur.savedSpeed);
    } catch {
      /* ignore */
    }
    if (!ui) return;
    hud.root.classList.remove('is-watching');
    hud.root.style.removeProperty('--ws-watch-h');
    wrap.style.display = 'none';
    resultEl.style.display = 'none';
    try {
      if (cur.savedZoom !== null) renderer.setCamera({ zoom: cur.savedZoom });
      const sel = shell.selection();
      if (sel && sel.type === 'entity' && sel.ref.type === 'battle' && sel.ref.id === cur.id) {
        if (cur.warId !== null && world.wars.has(cur.warId)) shell.select({ type: 'entity', ref: { type: 'war', id: cur.warId } });
        else if (cur.savedSel && !(cur.savedSel.type === 'entity' && cur.savedSel.ref.type === 'battle')) shell.select(cur.savedSel);
        else shell.select(null);
      }
    } catch (err) {
      console.error('[ui] leaving watch mode failed', err);
    }
    hud.refresh();
    scan();
  }

  hud.onDispose(() => leave(false));

  function update(dt: number): void {
    if (!w) {
      // safety net: never leave the slow-motion override behind
      if (ownsWatch) {
        app.setWatchSpeed(null);
        ownsWatch = false;
      }
      return;
    }
    const b = renderer.battleView(w.id);
    const now = performance.now();
    if (tracked !== null) {
      if (!b || b.endTick !== null) untrack(false);
      else followUnit(b);
    }
    if (!b) {
      // deleted without us seeing it end: show what we remembered, else just leave
      if (!w.result) {
        const snap = recall(world, w.id);
        if (snap && snap.winner !== null) {
          const ratio: [number, number] = [snap.startMen[0] > 0 ? snap.losses[0] / snap.startMen[0] : 0, snap.startMen[1] > 0 ? snap.losses[1] / snap.startMen[1] : 0];
          w.result = { grade: gradeBattle(snap.winner, ratio), winner: snap.winner, snap, fallen: [leaderFallen(world, snap.leaderIds[0], snap.startTick), leaderFallen(world, snap.leaderIds[1], snap.startTick)], name: snap.name };
          w.resultTime = 0;
          showResult(w.result);
          refreshBar();
        } else {
          leave(true);
          return;
        }
      }
    } else if (!w.result && (b.endTick !== null || b.winner !== null || b.phase === 'over')) {
      w.result = buildResult(b);
      w.resultTime = 0;
      showResult(w.result);
      refreshBar();
    }
    if (w.result) {
      if (app.getSpeed() > 0 && !resultEl.matches(':hover, :focus-within')) w.resultTime += dt;
      const t = w.resultTime;
      if (resultFill) resultFill.style.width = `${Math.max(0, 100 - (t / RESULT_SECONDS) * 100)}%`;
      if (t >= RESULT_SECONDS) leave(true);
      return;
    }
    if (!replay.hidden) {
      const timeline = renderer.battleTimeline();
      if (timeline) {
        const value = String(Math.floor(timeline.position));
        if (b) scrub.setAttribute('aria-valuetext', 'Day ' + battleDay(b.step) + ', step ' + value + ' of ' + timeline.last);
        if (scrub.value !== value) scrub.value = value;
        const action = app.getSpeed() === 0 ? 'Play' : 'Pause';
        if (replayPlay.textContent !== action) replayPlay.textContent = action;
      }
    }
    if (!b || !w.follow || tracked !== null) return;
    w.followAcc += dt;
    if (w.followAcc < FOLLOW_EVERY) return;
    w.followAcc = 0;
    const cam = renderer.getCamera();
    const moved = Math.hypot(cam.x - w.lastCam.x, cam.y - w.lastCam.y) > 0.04;
    w.lastCam = { x: cam.x, y: cam.y };
    if (moved && now > w.autoUntil) w.manualAt = now; // the player is panning
    if (w.width !== window.innerWidth || w.height !== window.innerHeight || w.rotation !== cam.rotation) {
      aim(b, true);
    } else if (now > w.autoUntil && (w.manualAt === 0 || now - w.manualAt > MANUAL_PAUSE_MS)) {
      aim(b, false);
    }
  }

  // ------------------------------------------------------------------ public api
  const api: BattlesApi = {
    watch,
    track,
    pick(x, y) {
      if (!w) {
        for (const b of world.battles.values()) {
          const unit = renderer.pickRegiment(x, y, b.id);
          if (unit === null) continue;
          watch(b.id);
          track(unit);
          return true;
        }
        return false;
      }
      if (w.result) return false;
      const id = renderer.pickRegiment(x, y);
      if (id !== null) track(id);
      else if (tracked !== null) untrack(true);
      else return false;
      return true;
    },
    pan() {
      if (!w || tracked === null) return;
      untrack(false);
      w.follow = false;
      refreshBar();
    },
    watchLargest() {
      const list = activeBattles(world, renderer.battleView).sort((p, q) => totalMen(q) - totalMen(p) || p.id - q.id);
      if (!list.length) return false;
      watch(list[0].id);
      return true;
    },
    stop() {
      if (w) leave(true);
    },
    watching: () => (w ? w.id : null),
    slowActive: () => !!w && w.tps !== null,
    speedChosen(index) {
      if (!w) return;
      w.userSpeed = true;
      if (index > 0 && w.tps !== null) {
        w.tps = null;
        app.setWatchSpeed(null);
        ownsWatch = false;
        refreshBar();
      }
    },
    escape() {
      if (!w) return false;
      if (tracked !== null) untrack(true);
      else leave(true);
      return true;
    },
    update(dt) {
      try {
        update(dt);
      } catch (err) {
        console.error('[ui] battle update failed', err);
        if (w) leave(true);
      }
    },
    refresh() {
      try {
        scan();
        if (w) refreshBar();
      } catch (err) {
        console.error('[ui] battle refresh failed', err);
      }
    },
  };
  scan();
  return api;
}
