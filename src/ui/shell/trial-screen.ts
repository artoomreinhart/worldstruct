import type { App } from '../../core/app';
import { battleDay, ERA_NAMES, WATCH_TPS } from '../../core/constants';
import { BANNERS, BATTLEFIELDS, type TrialSettings } from '../../core/trial';
import type { Battle } from '../../core/types';
import { gradeBattle, regimentKindName, sideLosses, sideMen, sideMorale, sideStart, sideWithdrawn, STATE_LABEL } from '../battleinfo';
import { h } from '../dom';
import { battleReview } from './battle-review';
import { BattleReport, battleOutcome } from './battle-report';
import { icon, type IconName } from './icons';
import { observePanels } from './navigation';
import { regimentFocus } from './regiment-focus';
import { readPreferences, type Presentation } from './preferences';

const names: [string, string] = [BANNERS[0].name, BANNERS[1].name];
const fmt = (v: number) => v.toLocaleString('en-US');
const action = (label: string, glyph: IconName, click: () => void) =>
  h('button', { class: 'ws-btn', attrs: { 'aria-label': label }, title: label, on: { click } }, icon(glyph, 17));

function sidePanel(side: 0 | 1, era: number) {
  const count = h('b');
  const morale = h('span', { class: 'ws-trial-spirit' });
  const fill = h('i');
  const node = h('div', { class: 'ws-contestant side-' + side },
    h('div', { class: 'ws-trial-name' }, h('i', { class: 'ws-pennant' }), h('strong', { text: names[side] }),
      h('small', { text: ERA_NAMES[era] }), count),
    h('div', { class: 'ws-trial-strength' }, fill),
    morale,
  );
  function update(b: Battle): void {
    const present = sideMen(b, side);
    const start = sideStart(b, side);
    const lost = sideLosses(b, side);
    const ended = b.endTick !== null;
    const shown = ended ? start - lost : present;
    count.textContent = fmt(shown) + ' / ' + fmt(start);
    fill.style.width = Math.min(100, 100 * shown / Math.max(1, start)) + '%';
    const withdrawn = sideWithdrawn(b, side);
    morale.textContent = ended ? fmt(lost) + ' lost · ' + fmt(shown) + ' survived'
      : 'Morale ' + Math.round(sideMorale(b, side)) + '% · ' + fmt(lost) + ' lost' +
        (withdrawn > 0 ? ' · ' + fmt(withdrawn) + ' left' : '');
  }
  return { node, update };
}

/** A trial has a fixed order of battle. Reuse rows so the scroll position and
 * keyboard focus survive both fast playback and scrubbing. */
function roster(list: HTMLElement, b: Battle, pick: (id: number) => void) {
  const rows = new Map<number, { node: HTMLButtonElement; count: HTMLElement; status: HTMLElement }>();
  for (const side of [0, 1] as const) {
    const section = h('section', { class: 'side-' + side }, h('h3', null, h('i', { class: 'ws-pennant' }), names[side]));
    for (const r of b.regiments) {
      if (r.side !== side) continue;
      const count = h('strong');
      const status = h('small');
      const node = h('button', {
        class: 'ws-trial-rank', title: 'Follow ' + r.name,
        on: { click: () => pick(r.id) },
      }, h('span', { text: regimentKindName(r) }), count, status);
      rows.set(r.id, { node, count, status });
      section.append(node);
    }
    list.append(section);
  }
  return (battle: Battle, tracked: number | null): void => {
    for (const r of battle.regiments) {
      const row = rows.get(r.id);
      if (!row) continue;
      const gone = r.state === 'gone';
      const text = gone ? (r.men ? 'withdrew' : 'lost') : STATE_LABEL[r.state];
      row.count.textContent = fmt(r.men) + ' / ' + fmt(r.startMen);
      row.node.setAttribute('aria-pressed', String(tracked === r.id));
      row.node.disabled = gone || battle.endTick !== null;
      row.status.textContent = text + (gone ? '' : ' · ' + Math.round(r.morale) + '% morale');
    }
  };
}

export function buildTrialScreen(
  win: HTMLElement, app: App, settings: TrialSettings, edit: () => void, leave: () => void,
  battleCue: Presentation['battleCue'], onDispose: (release: () => void) => void,
): void {
  if (!app.stageBattle) throw new Error('The sandbox is not available in this view.');
  const host = h('div', { class: 'ws-trial-map' });
  const editBtn = h('button', { class: 'ws-btn', attrs: { 'aria-label': 'Edit matchup' }, on: { click: edit } }, '‹ Matchup');
  const exitBtn = h('button', { class: 'ws-btn', attrs: { 'aria-label': 'Return to world' }, on: { click: leave } }, 'Return', icon('close', 13));
  const overview = h('div', { class: 'ws-trial-banner ws-panel' },
    editBtn, h('span', { class: 'ws-label', text: BATTLEFIELDS[settings.terrain] }),
    h('span', { class: 'ws-dim', text: 'Seed ' + settings.seed }), exitBtn);
  const teams = [sidePanel(0, settings.armies[0].era), sidePanel(1, settings.armies[1].era)];
  const caption = h('div', { class: 'ws-trial-caption', attrs: { role: 'status' } });
  const header = h('div', { class: 'ws-trial-header' }, overview,
    h('div', { class: 'ws-trial-score ws-panel' }, teams[0].node, teams[1].node, caption));
  const details = h('aside', { class: 'ws-trial-details ws-scroll ws-panel', attrs: { hidden: '', 'aria-label': 'Regiments' } });
  const result = h('div', { class: 'ws-trial-result ws-panel', attrs: { hidden: '' } });
  win.replaceChildren(host, header, details, result);

  const signal = new AbortController();
  const trial = app.stageBattle(settings, host);
  // Register before mounting controls. If setup throws, returning to Matchup
  // still releases the second renderer and resumes the main frame loop.
  onDispose(() => { signal.abort(); trial.dispose(); });
  const { renderer: view, id } = trial;
  const prefs = readPreferences();
  view.configure(prefs);
  const report = new BattleReport(battleCue);
  const total = trial.renderer.battleTimeline()!.last;
  const position = () => view.battleTimeline()!.position;
  const current = () => view.battleView(id)!;
  let selectedRate = 1;
  let lastStep = -1;
  let lost = false;
  let tracked: number | null = null;
  const badge = regimentFocus(() => fit());
  header.append(badge.node);
  const updateRoster = roster(details, current(), follow);
  const colors: [string, string] = ['#ed704c', '#53b8ff'];

  function follow(which: number): void {
    if (tracked === which) return fit();
    const b = current();
    const unit = b.regiments.find(r => r.id === which);
    if (!unit || unit.state === 'gone' || b.endTick !== null) return;
    tracked = which;
    view.highlightRegiment(which);
    badge.show(b, unit, names[unit.side], colors[unit.side]);
    updateRoster(b, tracked);
    if (innerWidth <= 1170 && !details.hidden) ranks.click();
    measure();
    view.focusBattle(b, viewport, true, tracked);
  }

  function unfollow(): void {
    if (tracked === null) return;
    tracked = null;
    view.highlightRegiment(null);
    badge.hide();
    if (!details.hidden) updateRoster(current(), tracked);
  }

  const viewport = { left: 5, right: 0, top: 0, bottom: 0 };
  function measure(): void {
    const area = header.getBoundingClientRect();
    const panel = details.getBoundingClientRect();
    viewport.left = panel.width && innerWidth > 1170 ? panel.right + 4 : 5;
    viewport.right = innerWidth - 5;
    viewport.top = Math.max(area.bottom, badge.node.getBoundingClientRect().bottom) + 4;
    viewport.bottom = controls.getBoundingClientRect().top - 4;
  }
  function fit(): void {
    unfollow();
    measure();
    view.focusBattle(current(), viewport, true);
  }
  function seek(at: number, play = false): void {
    trial.rate = play ? WATCH_TPS * selectedRate : 0;
    report.reset();
    view.seekBattle(at);
    lastStep = -1;
    refresh();
  }
  function toggle(): void {
    if (position() >= total) seek(0, true);
    else trial.rate = trial.rate ? 0 : WATCH_TPS * selectedRate;
  }
  const play = action('Pause battle', 'pause', toggle);
  play.classList.add('ws-trial-play', 'is-primary');
  const back = h('button', { class: 'ws-btn', attrs: { 'aria-label': 'Previous step' }, text: '‹', on: { click: () => seek(Math.ceil(position()) - 1) } });
  const next = h('button', { class: 'ws-btn', attrs: { 'aria-label': 'Next step' }, text: '›', on: { click: () => seek(Math.floor(position()) + 1) } });
  const scrub = h('input', { class: 'ws-range', attrs: { type: 'range', min: '0', max: String(total), value: '0', step: '1', 'aria-label': 'Battle timeline' } });
  scrub.addEventListener('input', () => seek(Number(scrub.value)));
  const day = h('span', { class: 'ws-trial-day' });
  const rates = [0.5, 1, 2, 4];
  function chooseRate(n: number): void {
    selectedRate = n;
    if (trial.rate) trial.rate = WATCH_TPS * n;
    compactRate.value = String(n);
    speeds.forEach((b, i) => b.setAttribute('aria-pressed', String(rates[i] === n)));
  }
  const speeds = rates.map(n => h('button', {
    class: 'ws-btn ws-trial-rate', text: n + '×', attrs: { 'aria-pressed': String(n === selectedRate) },
    on: { click: () => chooseRate(n) },
  }));
  const compactRate = h('select', {
    class: 'ws-input ws-trial-speed', attrs: { 'aria-label': 'Battle speed' },
    on: { change: () => chooseRate(Number(compactRate.value)) },
  }, rates.map(n => h('option', { text: n + '×', attrs: { value: String(n) } })));
  compactRate.value = String(selectedRate);
  const ranks = h('button', { class: 'ws-btn ws-trial-roster', text: 'Regiments', attrs: { 'aria-expanded': 'false' }, on: { click: () => {
    details.hidden = !details.hidden;
    ranks.setAttribute('aria-expanded', String(!details.hidden));
    if (!details.hidden) updateRoster(current(), tracked);
  } } });
  const nav = h('div', { class: 'ws-trial-camera' },
    action('Rotate view', 'rotate', () => view.navigate('right')),
    action('Fit battle', 'target', fit),
    action('Zoom out', 'minus', () => view.navigate('out')),
    action('Zoom in', 'plus', () => view.navigate('in')),
  );
  const marks = trial.moments.map(m => h('button', {
    class: 'ws-btn', text: m.title, title: 'Day ' + battleDay(m.step), on: { click: () => seek(m.step) },
  }));
  const chapter = h('option', { attrs: { value: '', disabled: '' } });
  const jump = h('select', { class: 'ws-input ws-trial-jump', attrs: { 'aria-label': 'Jump to battle moment' } },
    chapter, trial.moments.map(m => h('option', { text: m.title + ' · Day ' + battleDay(m.step), attrs: { value: String(m.step) } })));
  jump.selectedIndex = 0;
  jump.addEventListener('change', () => {
    if (jump.value) seek(Number(jump.value));
    jump.selectedIndex = 0;
  });
  const controls = h('div', { class: 'ws-trial-controls ws-panel' },
    h('div', { class: 'ws-trial-track' }, play, back, scrub, next, day, jump),
    h('div', { class: 'ws-trial-actions' }, h('div', { class: 'ws-trial-rates' }, speeds), compactRate, ranks, nav),
    h('div', { class: 'ws-trial-marks' }, marks),
  );
  win.append(controls);
  const unobserve = observePanels(view, win, [header, controls, details, badge.node, result]);
  const sizing = new ResizeObserver(measure);
  for (const box of [header, controls, details, badge.node]) sizing.observe(box);
  signal.signal.addEventListener('abort', () => { unobserve(); sizing.disconnect(); });
  let lastGlyph = '';
  function refresh(): void {
    if (lost) return;
    const b = current();
    const at = position();
    const ended = at >= total;
    if (ended) trial.rate = 0;
    if (tracked !== null) {
      const r = b.regiments.find(r => r.id === tracked);
      if (ended || !r || r.state === 'gone' || r.men <= 0) fit();
      else {
        if (lastStep !== b.step) badge.show(b, r, names[r.side], colors[r.side]);
        view.focusBattle(b, viewport, false, tracked);
      }
    }
    const glyph = trial.rate ? 'pause' : 'play';
    if (lastGlyph !== glyph || ended !== !result.hidden) {
      play.replaceChildren(icon(glyph, 17));
      play.title = ended ? 'Replay battle' : trial.rate ? 'Pause battle' : 'Play battle';
      play.setAttribute('aria-label', play.title);
      lastGlyph = glyph;
    }
    if (lastStep === b.step) return;
    scrub.value = String(Math.floor(at));
    back.disabled = at <= 0;
    next.disabled = ended;
    lastStep = b.step;
    teams.forEach(t => t.update(b));
    day.textContent = 'Day ' + battleDay(b.step);
    chapter.textContent = day.textContent;
    scrub.setAttribute('aria-valuetext', day.textContent + ', step ' + b.step + ' of ' + total);
    if (!details.hidden) updateRoster(b, tracked);
    const entry = report.update(b, names);
    caption.textContent = entry.text;
    caption.className = 'ws-trial-caption' + (entry.side === null ? '' : ' side-' + entry.side);
    result.hidden = !ended;
    if (ended) {
      const grade = gradeBattle(b.winner, [sideLosses(b, 0) / sideStart(b, 0), sideLosses(b, 1) / sideStart(b, 1)]);
      result.replaceChildren(icon('crown', 28),
        h('strong', { text: b.winner === null ? 'Draw' : names[b.winner] + ' · ' + grade }),
        h('span', { text: battleOutcome(b, names) }),
        battleReview(view.battleReview(), names, colors, position => { seek(position, true); fit(); }),
        h('div', null, h('button', { class: 'ws-btn', text: 'Edit matchup', on: { click: edit } }),
          h('button', { class: 'ws-btn is-primary', text: 'Watch again', on: { click: () => { seek(0, true); fit(); } } })));
    }
  }
  const key = (ev: KeyboardEvent): void => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.repeat || ev.target instanceof HTMLSelectElement) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.code) && ev.target !== scrub) {
      unfollow();
      return;
    }
    if (ev.code === 'Space') toggle();
    else if (ev.code === 'KeyF' || ev.code === 'Home') fit();
    else if (ev.code === 'BracketLeft') seek(Math.ceil(position()) - 1);
    else if (ev.code === 'BracketRight') seek(Math.floor(position()) + 1);
    else if (ev.code === 'Minus') view.navigate('out');
    else if (ev.code === 'Equal') view.navigate('in');
    else return;
    ev.preventDefault();
  };
  const options = { signal: signal.signal };
  window.addEventListener('keydown', key, options);
  // Share the camera's drag threshold. Moving the map, a second finger or
  // a cancelled touch can't select a formation underneath the gesture.
  const canvas = view.canvas();
  let tap: PointerEvent | null = null;
  canvas.addEventListener('pointerdown', e => {
    tap = e.button === 0 && e.isPrimary ? e : null;
    if (!tap) unfollow();
  }, options);
  canvas.addEventListener('pointermove', e => {
    if (tap && Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) > 4) {
      tap = null;
      unfollow();
    }
  }, options);
  canvas.addEventListener('pointercancel', () => { tap = null; }, options);
  canvas.addEventListener('pointerup', e => {
    if (tap && tap.pointerId === e.pointerId) {
      const id = view.pickRegiment(e.clientX, e.clientY);
      if (id !== null) follow(id);
      else unfollow();
    }
    tap = null;
  }, options);
  window.addEventListener('resize', () => { view.resize(); fit(); }, options);
  view.canvas().addEventListener('webglcontextlost', e => {
    e.preventDefault();
    lost = true;
    trial.rate = 0;
    caption.textContent = 'Graphics paused. Reconnecting…';
  }, options);
  view.canvas().addEventListener('webglcontextrestored', () => {
    lost = false;
    lastStep = -1;
    view.resize();
    fit();
  }, options);
  trial.rate = prefs.motion ? WATCH_TPS : 0;
  trial.onFrame = refresh;
  refresh();
  fit();
  play.focus({ preventScroll: true });
}
