// Inspector views for dynasties, cultures, religions, wars, armies and units.

import { ERA_NAMES } from '../../../core/constants';
import { TIER_NAMES } from '../../../core/constants';
import type { Culture, EntityRef, Id, Religion } from '../../../core/types';
import { ageOf, battleOfArmy, dominant, formatDate, isAlive, yearOf } from '../../../core/util';
import { fmt, h } from '../../dom';
import { shieldUrl } from '../art/heraldry';
import { Env, cap, fmtSpan, nice, num, safe, signed, yearsBetween } from '../core';
import { armsSrc, characterName, emblemSrc, link, linkList, pixelImg, realmName, symbolSrc } from '../links';
import { armyIconUrl, warIconUrl } from '../art/symbols';
import { acts, bar, chip, empty, kv, kvBlock, meter, mods, personLink, polar, sec } from '../widgets';
import { activeBattles, sideMen } from '../../battleinfo';
import { tomb, type View } from './common';

// ---------------------------------------------------------------------------
// Dynasty
// ---------------------------------------------------------------------------
export function dynastyView(env: Env, id: Id): View {
  const w = env.world;
  const d = w.dynasties.get(id);
  if (!d) return tomb(env, { type: 'dynasty', id }, 'House', 'is forgotten');
  const members = d.memberIds.map((m) => w.characters.get(m)).filter((c) => !!c) as NonNullable<ReturnType<typeof w.characters.get>>[];
  const living = members.filter((c) => c.deathTick === null).sort((a, b) => b.prestige - a.prestige);
  const dead = members.filter((c) => c.deathTick !== null).sort((a, b) => b.prestige - a.prestige);
  const ruling = [...w.realms.values()].filter((r) => r.destroyedTick === null && r.rulerId !== null && w.characters.get(r.rulerId)?.dynastyId === id);
  const everRuled = new Set<Id>();
  for (const m of members) if (m.rulerOf !== null) everRuled.add(m.rulerOf);
  return {
    art: pixelImg(armsSrc(d), 52, 60),
    title: `House ${d.name}`,
    subtitle: `Founded ${formatDate(d.foundedTick)} - ${living.length} living`,
    body: [
      sec(null, () => [
        d.motto ? h('div', { class: 'wp-motto', text: `"${d.motto}"` }) : null,
        kv('Founder', d.founderId !== null && w.characters.has(d.founderId) ? link(env, { type: 'character', id: d.founderId }) : 'unknown'),
        kv('Culture', link(env, { type: 'culture', id: d.cultureId })),
        kv('Renown', h('b', { text: fmt(d.renown) })),
        kv('Members', `${members.length} ever, ${living.length} living`),
      ]),
      sec(`Ruling (${ruling.length})`, () => (ruling.length ? linkList(env, ruling.map((r) => ({ type: 'realm' as const, id: r.id })), 10) : empty('Holds no crown'))),
      sec(`Living members (${living.length})`, () =>
        living.length ? h('div', { class: 'wp-people' }, ...living.slice(0, 16).map((c) => personLink(env, c.id, { size: 32, sub: `${ageOf(w, c)} - ${nice(c.role)}` }))) : empty('The line has died out'),
      ),
      sec('Notable dead', () => (dead.length ? h('div', { class: 'wp-people' }, ...dead.slice(0, 8).map((c) => personLink(env, c.id, { size: 32, sub: `${yearOf(c.birthTick)}-${c.deathTick !== null ? yearOf(c.deathTick) : ''}` }))) : empty('None yet'))),
      everRuled.size ? sec('Realms ever ruled', () => linkList(env, [...everRuled].filter((r) => w.realms.has(r)).map((r) => ({ type: 'realm' as const, id: r })), 10)) : null,
    ],
  };
}

// ---------------------------------------------------------------------------
// Culture
// ---------------------------------------------------------------------------
const VALUE_POLES: Record<string, [string, string]> = {
  militarism: ['Pacifist', 'Martial'],
  piety: ['Secular', 'Devout'],
  tradition: ['Innovative', 'Traditionalist'],
  collectivism: ['Individualist', 'Communal'],
  hierarchy: ['Egalitarian', 'Stratified'],
  xenophobia: ['Open', 'Insular'],
  mercantilism: ['Agrarian', 'Mercantile'],
};
const GENDER: Record<string, string> = { male_only: 'Male only', male_preference: 'Male preference', equal: 'Equal', female_preference: 'Female preference', female_only: 'Female only' };

export function cultureView(env: Env, id: Id): View {
  const w = env.world;
  const c = w.cultures.get(id);
  if (!c) return tomb(env, { type: 'culture', id }, 'Culture', 'is unknown');
  const ethos = safe(() => env.api.culture.ethosInfo(c.ethos), { id: c.ethos, name: nice(c.ethos), desc: '' });
  const eraName = safe(() => env.api.culture.eraName(c.era), `Era ${c.era}`);
  const kids = [...w.cultures.values()].filter((o) => o.parentId === id);
  const heritage = [...w.cultures.values()].filter((o) => o.heritageId === c.heritageId && o.id !== id).length;
  let pop = 0;
  const where: { id: Id; pop: number }[] = [];
  for (const s of w.settlements.values()) if (dominant(s.cultures) === id) where.push({ id: s.id, pop: s.pop });
  where.sort((a, b) => b.pop - a.pop);
  for (const x of where) pop += x.pop;
  const realms = [...w.realms.values()].filter((r) => r.destroyedTick === null && r.cultureId === id).sort((a, b) => b.settlementIds.length - a.settlementIds.length);
  return {
    art: pixelImg(emblemSrc(c), 54, 54),
    title: c.name,
    subtitle: c.extinctTick !== null ? `Extinct since Year ${yearOf(c.extinctTick)}` : `${ethos.name} people - ${eraName}`,
    body: [
      c.extinctTick !== null ? h('div', { class: 'wp-statuses' }, h('div', { class: 'wp-banner is-bad', text: `This culture died out in Year ${yearOf(c.extinctTick)}.` })) : null,
      sec(null, () => {
        const e = h('span', { text: `${ethos.name}` });
        env.shell.tooltip(e, `${ethos.name}\n${ethos.desc}`);
        return [
          kv('Population', h('b', { text: fmt(c.population) })),
          kv('Ethos', e),
          kv('Founded', formatDate(c.foundedTick)),
          kv('Parent culture', c.parentId !== null && w.cultures.has(c.parentId) ? link(env, { type: 'culture', id: c.parentId }) : h('span', { class: 'ws-dim', text: 'original people' })),
          kv('Heritage group', c.heritageId === id ? h('span', { text: `this root culture (${heritage} related)` }) : link(env, { type: 'culture', id: c.heritageId }), { env, text: `${heritage} related cultures` }),
          kv('Architecture', cap(c.archStyle)),
          kv('Gender law', GENDER[c.genderLaw] ?? nice(c.genderLaw)),
        ];
      }),
      kids.length ? sec('Descendant cultures', () => linkList(env, kids.map((k) => ({ type: 'culture' as const, id: k.id })), 10)) : null,
      sec('Progress', () => {
        const known = c.innovations;
        const wrap = h('div', { class: 'wp-chips' });
        for (const i of known) {
          const info = safe(() => env.api.culture.innovationInfo(i), { id: i, name: nice(i), desc: '', icon: '' });
          wrap.appendChild(chip(info.name, undefined, env, `${info.name}\n${info.desc}`, info.icon));
        }
        return [kv('Era', h('b', { text: eraName })), bar((c.era + 1) / ERA_NAMES.length, '#f0a35a'), h('div', { class: 'ws-dim wp-mini', text: `Era ${c.era + 1} of ${ERA_NAMES.length} - ${known.length} innovations known` }), known.length ? wrap : null];
      }),
      sec('Traditions', () => {
        if (!c.traditions.length) return empty('None');
        const wrap = h('div', { class: 'wp-chips' });
        for (const t of c.traditions) {
          const info = safe(() => env.api.culture.traditionInfo(t), { id: t, name: nice(t), desc: '', icon: '' });
          wrap.appendChild(chip(info.name, undefined, env, `${info.name}\n${info.desc}`, info.icon));
        }
        return wrap;
      }),
      sec('Values', () => Object.entries(VALUE_POLES).map(([k, [l, r]]) => polar((c.values as unknown as Record<string, number>)[k] ?? 0, l, r))),
      sec('Where they live', () => [
        kv('Settlements', `${where.length} (${fmt(pop)} souls)`),
        where.length ? linkList(env, where.slice(0, 6).map((x) => ({ type: 'settlement' as const, id: x.id })), 6) : null,
        realms.length ? kvBlock('Realms', linkList(env, realms.map((r) => ({ type: 'realm' as const, id: r.id })), 6)) : null,
      ]),
    ],
  };
}

// ---------------------------------------------------------------------------
// Religion
// ---------------------------------------------------------------------------
const CLERGY: Record<string, string> = { none: 'No clergy', shamans: 'Shamans', priesthood: 'A priesthood', monastic: 'Monastic orders', theocratic: 'A theocratic church' };
const HEAD: Record<string, string> = { none: 'No head of faith', spiritual: 'A spiritual head', temporal: 'A temporal head' };
const MARRIAGE: Record<string, string> = { monogamy: 'Monogamy', polygamy: 'Polygamy', concubinage: 'Concubinage allowed' };
const CLERGY_GENDER: Record<string, string> = { male_clergy: 'Male clergy only', female_clergy: 'Female clergy only', any_clergy: 'Any may serve' };
const AFTER: Record<string, string> = { reincarnation: 'Reincarnation', paradise: 'Paradise', ancestors: 'Join the ancestors', oblivion: 'Oblivion', underworld: 'The underworld' };
const SACRIFICE: Record<string, string> = { none: 'No sacrifice', offerings: 'Offerings', animal: 'Animal sacrifice', human: 'Human sacrifice' };
const PROSELYT = ['Quiet, never proselytises', 'Welcomes converts', 'Aggressively missionary'];
const PLURAL = ['Fundamentalist', 'Moderate', 'Pluralist'];

function verdict(f: number): string {
  if (f >= 75) return 'They praise you as a god.';
  if (f >= 40) return 'They revere you as a benevolent power.';
  if (f >= 10) return 'They regard you kindly.';
  if (f > -10) return 'They do not know what to make of you.';
  if (f > -40) return 'They distrust you.';
  if (f > -75) return 'They curse your name.';
  return 'They fear you as a demon.';
}

export function religionView(env: Env, id: Id): View {
  const w = env.world;
  const r = w.religions.get(id);
  if (!r) return tomb(env, { type: 'religion', id }, 'Faith', 'is unknown');
  const kind = safe(() => env.api.religion.kindInfo(r.kind), { id: r.kind, name: nice(r.kind), desc: '', icon: '' });
  const offshoots = [...w.religions.values()].filter((o) => o.parentId === id);
  // largest settlement of the faith
  let best: { id: Id; n: number } | null = null;
  for (const s of w.settlements.values()) {
    const n = (s.religions[id] ?? 0) * s.pop;
    if (n > 0 && (!best || n > best.n)) best = { id: s.id, n };
  }
  const stateRealms = [...w.realms.values()].filter((x) => x.destroyedTick === null && x.religionId === id);
  const chain: Religion[] = [];
  for (let p = r.parentId !== null ? w.religions.get(r.parentId) : undefined, g = 0; p && g < 6; p = p.parentId !== null ? w.religions.get(p.parentId) : undefined, g++) chain.unshift(p);
  const lineage = (): HTMLElement => {
    const wrap = h('div', { class: 'wp-lineage' });
    chain.forEach((p, i) => wrap.appendChild(h('div', { class: 'wp-lin', style: `padding-left:${i * 12}px` }, link(env, { type: 'religion', id: p.id }))));
    wrap.appendChild(h('div', { class: 'wp-lin is-self', style: `padding-left:${chain.length * 12}px` }, h('b', { text: r.name })));
    offshoots.slice(0, 8).forEach((o) => wrap.appendChild(h('div', { class: 'wp-lin', style: `padding-left:${(chain.length + 1) * 12}px` }, link(env, { type: 'religion', id: o.id }))));
    if (offshoots.length > 8) wrap.appendChild(h('div', { class: 'ws-dim', style: `padding-left:${(chain.length + 1) * 12}px`, text: `+${offshoots.length - 8} more` }));
    return wrap;
  };
  const favBar = (): HTMLElement => {
    const v = Math.max(-100, Math.min(100, r.divineFavor)) / 100;
    return polar(v, 'Demon', 'God', '#8fd3ff', '#e0604f');
  };
  return {
    art: pixelImg(symbolSrc(r), 56, 56),
    title: r.name,
    subtitle: r.extinctTick !== null ? `Extinct since Year ${yearOf(r.extinctTick)}` : `${kind.name} - ${r.organized ? 'organised faith' : 'folk tradition'}`,
    body: [
      r.extinctTick !== null ? h('div', { class: 'wp-statuses' }, h('div', { class: 'wp-banner is-bad', text: `This faith died out in Year ${yearOf(r.extinctTick)}.` })) : null,
      sec(null, () => {
        const k = h('span', { text: kind.name });
        env.shell.tooltip(k, `${kind.name}\n${kind.desc}`);
        return [
          kv('Followers', h('span', {}, h('b', { text: fmt(r.followers) }), ` ${r.adherent}`)),
          kv('Kind', k),
          kv('Founded', `${formatDate(r.foundedTick)}`),
          kv('Founder', r.founderId !== null && w.characters.has(r.founderId) ? link(env, { type: 'character', id: r.founderId }) : h('span', { class: 'ws-dim', text: 'unknown' })),
          kv('Head of faith', r.headId !== null && w.characters.has(r.headId) ? link(env, { type: 'character', id: r.headId }) : h('span', { class: 'ws-dim', text: 'none' })),
        ];
      }),
      sec('Lineage', lineage),
      sec('Standing', () => [meter('Fervor', r.fervor, 100, '#c69cf0', num(r.fervor)), favBar(), h('div', { class: r.divineFavor >= 0 ? 'wp-verdict ws-good' : 'wp-verdict ws-bad', text: verdict(r.divineFavor) })]),
      sec('Pantheon', () => {
        if (!r.deities.length) return empty('No gods are named');
        return r.deities.map((d) => h('div', { class: 'wp-deity' }, h('b', { text: d.name }), h('span', { class: 'ws-dim', text: ` ${d.sex === 'm' ? '♂' : d.sex === 'f' ? '♀' : '◇'} ${d.epithet}` }), h('span', { class: 'wp-domain', text: d.domain })));
      }),
      sec('Tenets', () => {
        const wrap = h('div', { class: 'wp-chips' });
        for (const t of r.tenets) {
          const info = safe(() => env.api.religion.tenetInfo(t), { id: t, name: nice(t), desc: '', icon: '' });
          wrap.appendChild(chip(info.name, undefined, env, `${info.name}\n${info.desc}`, info.icon));
        }
        return wrap.childNodes.length ? wrap : empty('None');
      }),
      sec('Doctrines', () => {
        const d = r.doctrines;
        return [
          kv('Clergy', CLERGY[d.clergy] ?? nice(d.clergy)),
          kv('Leadership', HEAD[d.headOfFaith] ?? nice(d.headOfFaith)),
          kv('Mission', PROSELYT[d.proselytism] ?? String(d.proselytism)),
          kv('Attitude', PLURAL[d.pluralism] ?? String(d.pluralism)),
          kv('Holy war', d.holyWar ? 'Sanctioned' : 'Forbidden'),
          kv('Marriage', MARRIAGE[d.marriage] ?? nice(d.marriage)),
          kv('Priesthood', CLERGY_GENDER[d.gender] ?? nice(d.gender)),
          kv('Afterlife', AFTER[d.afterlife] ?? nice(d.afterlife)),
          kv('Sacrifice', SACRIFICE[d.sacrifice] ?? nice(d.sacrifice)),
        ];
      }),
      sec('Holy sites', () => (r.holySites.length ? linkList(env, r.holySites.filter((s) => w.settlements.has(s)).map((s) => ({ type: 'settlement' as const, id: s })), 8) : empty('None'))),
      stateRealms.length ? sec(`State faith of (${stateRealms.length})`, () => linkList(env, stateRealms.map((x) => ({ type: 'realm' as const, id: x.id })), 8)) : null,
      r.extinctTick === null && best
        ? acts(env, [{ id: 'inspire_prophet', ref: { type: 'settlement', id: best.id }, label: `Prophet in ${w.settlements.get(best.id)?.name ?? '?'}` }])
        : null,
    ],
  };
}

// ---------------------------------------------------------------------------
// War
// ---------------------------------------------------------------------------
const CB: Record<string, string> = {
  conquest: 'A war of conquest',
  claim: 'A claim pressed by force',
  holy_war: 'A holy war',
  subjugation: 'A war to subjugate the defender',
  independence: 'A war of independence',
  civil_war: 'A civil war',
  revolt: 'An uprising',
  raid: 'A raid for plunder',
  revenge: 'A war of vengeance',
  divine: 'A war incited by divine will',
};
const RESULT: Record<string, string> = { attacker: 'Attacker victory', defender: 'Defender victory', white_peace: 'White peace' };

export function warView(env: Env, id: Id): View {
  const w = env.world;
  const war = w.wars.get(id);
  if (!war) return tomb(env, { type: 'war', id }, 'War', 'is long forgotten');
  const ongoing = war.endTick === null;
  const dur = (war.endTick ?? env.tick) - war.startTick;
  const sideList = (ids: Id[], leader: Id): HTMLElement =>
    h('div', { class: 'wp-chips' }, ...[leader, ...ids.filter((i) => i !== leader)].filter((i) => w.realms.has(i)).map((i) => link(env, { type: 'realm', id: i })));
  const attackArmies = [...w.armies.values()].filter((a) => a.warId === id && war.attackers.includes(a.realmId));
  const defendArmies = [...w.armies.values()].filter((a) => a.warId === id && war.defenders.includes(a.realmId));
  const score = Math.max(-100, Math.min(100, war.warScore));
  const split = ((score + 100) / 200) * 100;
  return {
    art: pixelImg(warIconUrl(), 48, 48),
    title: war.name,
    subtitle: ongoing ? `Raging for ${fmtSpan(dur)}` : `${RESULT[war.result ?? 'white_peace'] ?? 'Ended'} - ended Year ${yearOf(war.endTick!)}`,
    body: [
      sec(null, () => [
        kv('Cause', CB[war.cb.kind] ?? nice(war.cb.kind)),
        war.cb.targetSettlementIds.length ? kvBlock('Contested', linkList(env, war.cb.targetSettlementIds.filter((s) => w.settlements.has(s)).map((s) => ({ type: 'settlement' as const, id: s })), 5)) : null,
        war.cb.claimantId !== null && w.characters.has(war.cb.claimantId) ? kv('Claimant', link(env, { type: 'character', id: war.cb.claimantId })) : null,
        kv('Began', formatDate(war.startTick)),
        kv('Duration', fmtSpan(dur)),
      ]),
      sec('Belligerents', () => [
        h('div', { class: 'wp-side is-att' }, h('div', { class: 'ws-label', text: 'Attackers' }), sideList(war.attackers, war.attackerId)),
        h('div', { class: 'wp-side is-def' }, h('div', { class: 'ws-label', text: 'Defenders' }), sideList(war.defenders, war.defenderId)),
      ]),
      sec('War score', () => [
        h('div', { class: 'wp-score' }, h('i', { class: 'wp-score-a', style: `width:${split}%` }), h('i', { class: 'wp-score-d', style: `width:${100 - split}%` })),
        h('div', { class: 'wp-between ws-dim' }, h('span', { text: `Attackers ${signed(score)}` }), h('span', { text: `${signed(-score)} Defenders` })),
        kv('Casualties', `${fmt(war.attackerCasualties)} attackers, ${fmt(war.defenderCasualties)} defenders`),
      ]),
      ongoing && activeBattles(w).some((b) => b.warId === id)
        ? sec('Battles in progress', () =>
            activeBattles(w)
              .filter((b) => b.warId === id)
              .map((b) =>
                h(
                  'div',
                  { class: 'wp-bnow' },
                  link(env, { type: 'battle', id: b.id }),
                  h('span', { class: 'ws-dim wp-sub', text: `${fmt(sideMen(b, 0))} vs ${fmt(sideMen(b, 1))}` }),
                  env.shell.watchBattle ? h('button', { class: 'ws-btn wp-bnow-btn', text: 'Watch', on: { click: () => env.shell.watchBattle?.(b.id) } }) : null,
                ),
              ),
          )
        : null,
      ongoing
        ? sec('Armies in the field', () => [
            h('div', { class: 'ws-label wp-mini', text: `Attackers (${attackArmies.length})` }),
            attackArmies.length ? h('div', { class: 'wp-chips' }, ...attackArmies.slice(0, 8).map((a) => link(env, { type: 'army', id: a.id }))) : empty('none'),
            h('div', { class: 'ws-label wp-mini', text: `Defenders (${defendArmies.length})` }),
            defendArmies.length ? h('div', { class: 'wp-chips' }, ...defendArmies.slice(0, 8).map((a) => link(env, { type: 'army', id: a.id }))) : empty('none'),
          ])
        : null,
      sec(`Battles (${war.battles.length})`, () => {
        if (!war.battles.length) return empty('No battle has been fought');
        return [...war.battles].reverse().slice(0, 14).map((b) =>
          h(
            'div',
            { class: 'ws-list-item wp-battle', on: { click: () => env.shell.select({ type: 'tile', x: b.x, y: b.y }, { focus: true }) } },
            h('div', { class: 'wp-battle-n', text: b.name }),
            h('div', { class: 'ws-dim wp-sub', text: `${formatDate(b.tick)} - ${b.winner === 'attacker' ? 'attackers' : 'defenders'} won - losses ${fmt(b.attackerLosses)} / ${fmt(b.defenderLosses)}` }),
          ),
        );
      }),
      !ongoing ? sec('Outcome', () => [h('div', { class: 'wp-verdict', text: RESULT[war.result ?? 'white_peace'] ?? '' })]) : null,
    ],
  };
}

// ---------------------------------------------------------------------------
// Army & unit
// ---------------------------------------------------------------------------
export function armyView(env: Env, id: Id): View {
  const w = env.world;
  const a = w.armies.get(id);
  const ref: EntityRef = { type: 'army', id };
  if (!a) return tomb(env, ref, 'Army', 'has been disbanded');
  const realm = w.realms.get(a.realmId);
  const target = a.targetSettlementId !== null ? w.settlements.get(a.targetSettlementId) : undefined;
  const STATE: Record<string, string> = { idle: 'Encamped', marching: 'Marching', sieging: 'Besieging', fighting: 'In battle', retreating: 'Retreating', raiding: 'Raiding' };
  return {
    art: pixelImg(armyIconUrl(realm?.color ?? 0x888888), 48, 48),
    title: a.name,
    subtitle: `${fmt(a.soldiers)} soldiers - ${STATE[a.state] ?? a.state}`,
    body: [
      sec(null, () => [
        kv('Realm', link(env, { type: 'realm', id: a.realmId })),
        kv('Commander', a.leaderId !== null && w.characters.has(a.leaderId) ? personLink(env, a.leaderId, { size: 32 }) : h('span', { class: 'ws-dim', text: 'leaderless' })),
        kv('War', a.warId !== null && w.wars.has(a.warId) ? link(env, { type: 'war', id: a.warId }) : h('span', { class: 'ws-dim', text: 'none' })),
        kv('Home', a.homeSettlementId !== null && w.settlements.has(a.homeSettlementId) ? link(env, { type: 'settlement', id: a.homeSettlementId }) : h('span', { class: 'ws-dim', text: 'unknown' })),
        kv('Position', `${a.x}, ${a.y}`),
        (() => {
          const bt = battleOfArmy(w, a.id);
          return bt ? kv('Fighting in', link(env, { type: 'battle', id: bt.id })) : null;
        })(),
        a.isRebel || a.embarked ? kv('Notes', h('span', {}, a.isRebel ? chip('Rebels', 'bad') : null, a.embarked ? chip('At sea') : null)) : null,
      ]),
      sec('State', () => [
        a.state === 'sieging' && target ? [h('div', { class: 'wp-line' }, 'Besieging ', link(env, { type: 'settlement', id: target.id })), meter('Siege', a.siegeProgress, 100, '#e0804f', `${Math.round(a.siegeProgress)}%`)] : null,
        a.state === 'marching' && target ? h('div', { class: 'wp-line' }, 'Marching on ', link(env, { type: 'settlement', id: target.id })) : null,
        a.state !== 'sieging' && a.state !== 'marching' ? h('div', { class: 'wp-line', text: STATE[a.state] ?? a.state }) : null,
      ].flat().filter(Boolean) as Node[]),
      sec('Strength', () => [
        meter('Morale', a.morale, 100, a.morale < 30 ? '#e0604f' : '#7fc96b', num(a.morale)),
        meter('Quality', a.quality, 2, '#e8c170', `x${a.quality.toFixed(2)}`),
        kv('Soldiers', fmt(a.soldiers)),
      ]),
      acts(env, [{ id: 'lightning', ref }]),
    ],
  };
}

export function unitView(env: Env, id: Id): View {
  const w = env.world;
  const u = w.units.get(id);
  const ref: EntityRef = { type: 'unit', id };
  if (!u) return tomb(env, ref, 'Party', 'has vanished');
  return {
    art: pixelImg(armyIconUrl(0xcfcab8), 44, 44),
    title: `${cap(nice(u.kind))} party`,
    subtitle: `${fmt(u.count)} ${u.kind === 'herd' || u.kind === 'predator' || u.kind === 'monster' ? 'creatures' : 'people'}`,
    body: [
      sec(null, () => [
        kv('Kind', nice(u.kind)),
        kv('Count', fmt(u.count)),
        u.realmId !== null && w.realms.has(u.realmId) ? kv('Realm', link(env, { type: 'realm', id: u.realmId })) : null,
        u.cultureId !== null && w.cultures.has(u.cultureId) ? kv('Culture', link(env, { type: 'culture', id: u.cultureId })) : null,
        u.religionId !== null && w.religions.has(u.religionId) ? kv('Faith', link(env, { type: 'religion', id: u.religionId })) : null,
        u.fromSettlementId !== null && w.settlements.has(u.fromSettlementId) ? kv('From', link(env, { type: 'settlement', id: u.fromSettlementId })) : null,
        u.toSettlementId !== null && w.settlements.has(u.toSettlementId) ? kv('Bound for', link(env, { type: 'settlement', id: u.toSettlementId })) : null,
        kv('Position', `${u.x}, ${u.y}`),
      ]),
    ],
  };
}
void shieldUrl;
void TIER_NAMES;
void bar;
void mods;
void yearsBetween;
void characterName;
void realmName;
void (null as unknown as Culture);
