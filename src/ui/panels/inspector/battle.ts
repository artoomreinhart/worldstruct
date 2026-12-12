// Inspector view of a tactical battle: header with crossed banners, order of battle, live battlefield map.

import { battleDay } from '../../../core/constants';
import type { Battle, EntityRef, Id, Regiment } from '../../../core/types';
import { formatDate, hexCss } from '../../../core/util';
import {
  KIND_NAME,
  regimentKindName,
  KIND_ORDER,
  STATE_LABEL,
  gradeBattle,
  leaderFallen,
  phaseCaption,
  recall,
  remember,
  sideLosses,
  sideMen,
  sideMorale,
  sideStart,
  sideWithdrawn,
} from '../../battleinfo';
import { fmt, h } from '../../dom';
import { BattleMap, regimentIconUrl, sideColors, trackLive } from '../art/regiments';
import { warIconUrl } from '../art/symbols';
import { Env, safe } from '../core';
import { bannerIconSrc, link, pixelImg, realmName } from '../links';
import { acts, bar, chip, empty, kv, personLink, sec } from '../widgets';
import { tomb, type View } from './common';

const moraleColor = (m: number): string => (m >= 60 ? '#7fc96b' : m >= 30 ? '#e8c170' : '#e0604f');

function crossed(env: Env, b: Battle): HTMLElement {
  const w = env.world;
  const ra = w.realms.get(b.sides[0].realmId);
  const rb = w.realms.get(b.sides[1].realmId);
  const wrap = h('div', { class: 'wp-crossed' });
  if (ra) wrap.appendChild(h('span', { class: 'wp-cross-a' }, pixelImg(bannerIconSrc(env, ra), 42, 48)));
  if (rb) wrap.appendChild(h('span', { class: 'wp-cross-b' }, pixelImg(bannerIconSrc(env, rb), 42, 48)));
  if (!ra && !rb) wrap.appendChild(pixelImg(warIconUrl(), 48, 48));
  return wrap;
}

function regimentRow(env: Env, b: Battle, r: Regiment, color: number, map: BattleMap): HTMLElement {
  const gone = r.state === 'gone';
  const label = gone && r.men > 0 ? 'withdrew' : STATE_LABEL[r.state] ?? r.state;
  const rout = r.state === 'routing';
  const frac = r.startMen > 0 ? Math.max(0, Math.min(1, r.men / r.startMen)) : 0;
  const stateChip = h('span', { class: `wp-rst${rout ? ' is-rout' : ''}${gone ? ' is-gone' : ''}${r.state === 'melee' ? ' is-melee' : ''}`, text: label });
  const men = h(
    'div',
    { class: 'ws-bar wp-bar wp-reg-men' },
    h('i', { style: `width:${(frac * 100).toFixed(1)}%;background:${hexCss(color)}` }),
    h('span', { class: 'wp-bar-txt', text: `${fmt(r.men)}/${fmt(r.startMen)}` }),
  );
  const mor = h('div', { class: 'wp-reg-mor' }, h('i', { style: `width:${Math.max(0, Math.min(100, r.morale)).toFixed(0)}%;background:${moraleColor(r.morale)}` }));
  const row = h(
    'div',
    { class: `wp-reg${gone ? ' is-gone' : ''}${rout ? ' is-rout' : ''}`, on: { click: () => {
      if (!gone && env.shell.watchingBattle?.() === b.id && env.shell.followRegiment) env.shell.followRegiment(r.id);
      else env.ctx.renderer?.focus(r.x, r.y);
    } } },
    h('div', { class: 'wp-reg-h' }, pixelImg(regimentIconUrl(r.kind, color), 14, 14), h('span', { class: 'wp-reg-n', text: r.name }), r.hasGeneral ? h('span', { class: 'wp-reg-gen', text: '♛' }) : null),
    h('div', { class: 'wp-reg-b' }, men, stateChip),
    mor,
  );
  env.shell.tooltip(row, () => `${r.name}\n${regimentKindName(r)} - ${label}\nMen ${r.men} / ${r.startMen}, morale ${Math.round(r.morale)}, fatigue ${Math.round(r.fatigue)}\nKills ${r.kills}${r.hasGeneral ? '\nThe general fights here.' : ''}\n(click to look at it)`);
  row.addEventListener('mouseenter', () => (map.hot = r.id));
  row.addEventListener('mouseleave', () => {
    if (map.hot === r.id) map.hot = null;
  });
  return row;
}

function sideColumn(env: Env, b: Battle, side: 0 | 1, color: number, map: BattleMap): HTMLElement {
  const w = env.world;
  const s = b.sides[side];
  const realm = w.realms.get(s.realmId);
  const out = sideWithdrawn(b, side);
  const men = sideMen(b, side) + out;
  const start = sideStart(b, side);
  const lost = sideLosses(b, side);
  const morale = sideMorale(b, side);
  const regs = (b.regiments ?? [])
    .filter((r) => r.side === side)
    .sort((p, q) => KIND_ORDER.indexOf(p.kind) - KIND_ORDER.indexOf(q.kind) || p.id - q.id);
  const fallen = leaderFallen(w, s.leaderId, b.startTick);
  const col = h(
    'div',
    { class: `wp-bcol is-side${side}` },
    h('div', { class: 'wp-bcol-h', style: `border-color:${hexCss(color)}` }, realm ? pixelImg(bannerIconSrc(env, realm), 14, 16) : null, h('div', { class: 'wp-bcol-r' }, link(env, { type: 'realm', id: s.realmId }, { noIcon: true, text: realm?.name })), h('div', { class: 'ws-label wp-bcol-role', text: side === 0 ? 'Attacker' : 'Defender' })),
    s.leaderId !== null && w.characters.has(s.leaderId)
      ? h('div', { class: 'wp-gen' }, personLink(env, s.leaderId, { size: 28, sub: fallen ? 'fell in the battle' : 'general' }))
      : h('div', { class: 'ws-dim wp-sub', text: 'No general' }),
    h('div', { class: 'wp-bstat' }, h('b', { text: fmt(men) }), h('span', { class: 'ws-dim', text: ` / ${fmt(start)} men` })),
    bar(start > 0 ? men / start : 0, hexCss(color), undefined, 'wp-bstat-bar'),
    h('div', { class: 'wp-bstat ws-dim' }, `Lost ${fmt(lost)}`, start > 0 ? ` (${Math.round((lost / start) * 100)}%)` : ''),
    out > 0 ? h('div', { class: 'wp-bstat ws-dim', text: 'Withdrew ' + fmt(out) }) : null,
    h('div', { class: 'wp-bmor' }, h('span', { class: 'wp-k', text: 'Morale' }), bar(morale / 100, moraleColor(morale))),
  );
  const list = h('div', { class: 'wp-reglist' });
  for (const r of regs) list.appendChild(regimentRow(env, b, r, color, map));
  if (!regs.length) list.appendChild(empty('No regiments'));
  col.appendChild(list);
  return col;
}

function resultSection(env: Env, b: Battle): HTMLElement | null {
  if (b.winner === null && b.endTick === null) return null;
  return sec('Result', () => {
    const w = env.world;
    const ratio: [number, number] = [0, 1].map((i) => {
      const st = sideStart(b, i as 0 | 1);
      return st > 0 ? sideLosses(b, i as 0 | 1) / st : 0;
    }) as [number, number];
    const grade = gradeBattle(b.winner, ratio);
    return [
      h('div', { class: 'wp-verdict wp-grade', text: grade }),
      b.winner !== null ? kv('Victor', link(env, { type: 'realm', id: b.sides[b.winner].realmId })) : null,
      kv('Losses', `${fmt(sideLosses(b, 0))} / ${fmt(sideLosses(b, 1))}`),
      ...[0, 1].map((i) => (leaderFallen(w, b.sides[i].leaderId, b.startTick) ? kv('General fallen', link(env, { type: 'character', id: b.sides[i].leaderId! })) : null)),
    ];
  });
}

export function battleView(env: Env, id: Id): View {
  const w = env.world;
  const live = w.battles.get(id);
  const b = env.ctx.renderer?.battleView(id) ?? live;
  const ref: EntityRef = { type: 'battle', id };
  if (!b) return battleTomb(env, id);
  if (live) remember(w, live);
  const cols = sideColors(w, b);
  const ended = b.endTick !== null || b.winner !== null;
  const settlement = b.settlementId !== null ? w.settlements.get(b.settlementId) : undefined;
  const war = b.warId !== null ? w.wars.get(b.warId) : undefined;
  const watching = env.shell.watchingBattle?.() === id;
  const map = new BattleMap(w, id, 312, 232, env.ctx.renderer?.battleView);
  safe(() => (map.draw(), true), true);
  trackLive(map);
  const winnerName = b.winner !== null ? realmName(env, b.sides[b.winner].realmId) : undefined;
  return {
    art: crossed(env, b),
    title: b.name,
    subtitle: `${b.kind === 'assault' ? 'Assault' : 'Field battle'} - day ${battleDay(b.step)} - ${ended ? 'ended' : phaseCaption(b)}`,
    body: [
      env.shell.watchBattle
        ? h(
            'div',
            { class: 'wp-watchrow' },
            h('button', {
              class: `ws-btn${watching ? ' is-active' : ' is-primary'} wp-watchbtn`,
              text: watching ? 'Stop watching' : ended ? 'Look at the field' : 'Watch battle',
              on: { click: () => (watching ? env.shell.stopWatching?.() : ended ? env.shell.focus(ref) : env.shell.watchBattle?.(id)) },
            }),
          )
        : null,
      sec(null, () => [
        kv('War', war ? link(env, { type: 'war', id: war.id }) : h('span', { class: 'ws-dim', text: 'none' })),
        kv('Kind', b.kind === 'assault' ? (settlement ? h('span', {}, 'Assault on ', link(env, { type: 'settlement', id: settlement.id })) : 'Assault on a settlement') : 'Field battle'),
        kv('Location', `${Math.round(b.x)}, ${Math.round(b.y)}`),
        kv('Day', `${battleDay(b.step)} (since ${formatDate(b.startTick)})`),
        kv('Phase', ended ? (winnerName ? `${winnerName} carries the field` : 'Over') : phaseCaption(b)),
      ]),
      resultSection(env, b),
      sec('Battlefield', () => [
        h('div', { class: 'wp-bmap-wrap ws-inset' }, map.canvas),
        h(
          'div',
          { class: 'wp-bleg' },
          h('span', { class: 'ws-swatch', style: `background:${hexCss(cols[0])}` }),
          h('span', { text: realmName(env, b.sides[0].realmId) }),
          h('span', { class: 'ws-swatch', style: `background:${hexCss(cols[1])}` }),
          h('span', { text: realmName(env, b.sides[1].realmId) }),
          h('span', { class: 'ws-dim', text: 'dashed = routing' }),
        ),
      ]),
      sec('Order of battle', () => h('div', { class: 'wp-bgrid' }, sideColumn(env, b, 0, cols[0], map), sideColumn(env, b, 1, cols[1], map))),
      !ended
        ? (() => {
            const list: Parameters<typeof acts>[1] = [];
            for (const side of [0, 1] as const) {
              const aid = b.sides[side].armyIds.find((a) => w.armies.has(a));
              list.push({ id: 'lightning', ref: aid !== undefined ? { type: 'army', id: aid } : ref, label: `Smite ${w.realms.get(b.sides[side].realmId)?.name ?? 'the host'}` });
            }
            for (const side of [0, 1] as const) if (w.realms.has(b.sides[side].realmId)) list.push({ id: 'force_peace', ref: { type: 'realm', id: b.sides[side].realmId }, label: `Peace: ${w.realms.get(b.sides[side].realmId)?.name ?? '?'}` });
            return acts(env, list);
          })()
        : null,
    ],
  };
}

function battleTomb(env: Env, id: Id): View {
  const w = env.world;
  const snap = recall(w, id);
  const ref: EntityRef = { type: 'battle', id };
  if (!snap) return tomb(env, ref, 'Battle', 'is over');
  const war = snap.warId !== null ? w.wars.get(snap.warId) : undefined;
  const rec = war?.battles.find((r) => r.name === snap.name);
  const v = tomb(env, ref, 'Battle', 'is over');
  v.title = `The ${snap.name} is over`;
  v.subtitle = rec ? `Fought ${formatDate(rec.tick)}` : `Begun ${formatDate(snap.startTick)}`;
  const ratio: [number, number] = [snap.startMen[0] > 0 ? snap.losses[0] / snap.startMen[0] : 0, snap.startMen[1] > 0 ? snap.losses[1] / snap.startMen[1] : 0];
  v.body = [
    sec(null, () => [
      war ? kv('War', link(env, { type: 'war', id: war.id })) : null,
      kv('Sides', h('span', {}, link(env, { type: 'realm', id: snap.realmIds[0] }), ' against ', link(env, { type: 'realm', id: snap.realmIds[1] }))),
      rec
        ? kv('Outcome', `${rec.winner === 'attacker' ? 'Attackers' : 'Defenders'} won`)
        : snap.winner !== null
          ? kv('Outcome', `${gradeBattle(snap.winner, ratio)} for ${realmName(env, snap.realmIds[snap.winner])}`)
          : null,
      kv('Losses', `${fmt(rec?.attackerLosses ?? snap.losses[0])} / ${fmt(rec?.defenderLosses ?? snap.losses[1])}`),
      h('div', { class: 'wp-tomb-actions' }, h('button', { class: 'ws-btn', text: 'Look at the place', on: { click: () => env.ctx.renderer?.focus(snap.x, snap.y) } })),
    ]),
  ];
  void chip;
  return v;
}
