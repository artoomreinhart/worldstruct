import { RANK_NAMES, TIER_NAMES } from '../../../core/constants';
import type { EntityRef, Id, Realm } from '../../../core/types';
import { formatDate, isAlive, realmPop, yearOf } from '../../../core/util';
import { fmt, h } from '../../dom';
import { Env, cap, fmtSpan, nice, num, pct, safe, signed } from '../core';
import { bannerSrc, characterName, lastMention, link, linkList, pixelImg, realmName } from '../links';
import { acts, bar, chip, empty, kv, meter, mods, personLink, sec } from '../widgets';
import { tomb, type View } from './common';

const GENDER: Record<string, string> = {
  male_only: 'Male only',
  male_preference: 'Male preference',
  equal: 'Equal',
  female_preference: 'Female preference',
  female_only: 'Female only',
};
const FACTION: Record<string, string> = {
  independence: 'Independence',
  claimant: 'Claimant',
  liberty: 'Liberty',
  religious: 'Religious',
  cultural: 'Cultural',
  populist: 'Populist',
};
const TOLERANCE = ['Persecutes other faiths', 'Wary of other faiths', 'Fully tolerant'];
const CENTRAL = ['Loose', 'Light', 'Moderate', 'Strong', 'Absolute'];

// local UI state
let inciteFrom: Id | null = null;
let setlSort = { key: 'pop', dir: -1 };

function neighbours(env: Env, r: Realm): Realm[] {
  const w = env.world;
  const mine = r.settlementIds.map((i) => w.settlements.get(i)).filter((s) => !!s);
  const out = new Set<Id>(Object.keys(r.relations).map(Number));
  for (const s of w.settlements.values()) {
    if (s.realmId === r.id) continue;
    for (const m of mine) {
      if (Math.abs(m!.x - s.x) <= 14 && Math.abs(m!.y - s.y) <= 14) {
        out.add(s.realmId);
        break;
      }
    }
  }
  const list: Realm[] = [];
  for (const id of out) {
    const o = w.realms.get(id);
    if (o && o.destroyedTick === null && o.id !== r.id && !o.landless) list.push(o);
  }
  return list.sort((a, b) => b.settlementIds.length - a.settlementIds.length);
}

export function realmView(env: Env, id: Id, tab: string): View {
  const w = env.world;
  const r = w.realms.get(id);
  const ref: EntityRef = { type: 'realm', id };
  if (!r) return tomb(env, ref, 'Realm', 'has vanished');
  const dead = r.destroyedTick !== null;
  const ruler = r.rulerId !== null ? w.characters.get(r.rulerId) : undefined;
  const info = safe(() => env.api.politics.governmentInfo(r.government), { id: r.government, name: nice(r.government), desc: '' });
  const succ = safe(() => env.api.politics.successionInfo(r.succession), { id: r.succession, name: nice(r.succession), desc: '' });
  const titleOf = ruler ? safe(() => env.api.politics.rulerTitle(r.id, ruler.sex), 'Ruler') : 'Ruler';

  let subtitle: string;
  if (dead) {
    subtitle = `Dissolved in Year ${yearOf(r.destroyedTick!)} (lasted ${fmtSpan(r.destroyedTick! - r.foundedTick)})`;
  } else subtitle = `${RANK_NAMES[r.rank] ?? 'Realm'} - ${info.name}${r.liegeId !== null ? ' (vassal)' : ''}`;

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'diplomacy', label: 'Diplomacy' },
    { id: 'lands', label: 'Lands' },
    { id: 'politics', label: 'Politics' },
  ];
  let body: (HTMLElement | null)[] = [];

  if (tab === 'overview') {
    const settlements = r.settlementIds.map((i) => w.settlements.get(i)).filter((s) => !!s);
    const pop = realmPop(w, r.id, false);
    const popAll = realmPop(w, r.id, true);
    const manpower = settlements.reduce((a, s) => a + s!.manpower, 0);
    const strength = safe(() => env.api.military.strength(r.id), 0);
    const dyn = ruler?.dynastyId !== null && ruler?.dynastyId !== undefined ? ruler.dynastyId : null;
    const myWars = dead ? [] : safe(() => env.api.military.warsOf(r.id), []);
    body = [
      sec(null, () => [
        ruler ? h('div', { class: 'wp-rulercard' }, personLink(env, ruler.id, { size: 48, sub: `${cap(titleOf)}${isAlive(ruler) ? '' : ' (deceased)'}` })) : h('div', { class: 'ws-dim', text: dead ? 'No ruler' : 'The throne is empty' }),
      ]),
      sec(null, () => {
        const gov = h('span', { text: info.name });
        env.shell.tooltip(gov, `${info.name}\n${info.desc}`);
        const sc = h('span', { text: succ.name });
        env.shell.tooltip(sc, `${succ.name}\n${succ.desc}`);
        return [
          kv('Government', gov),
          kv('Succession', sc),
          kv('Gender law', GENDER[r.genderLaw] ?? nice(r.genderLaw)),
          kv('Dynasty', dyn !== null ? link(env, { type: 'dynasty', id: dyn }) : h('span', { class: 'ws-dim', text: 'none' })),
          kv('Capital', r.capitalId >= 0 && w.settlements.has(r.capitalId) ? link(env, { type: 'settlement', id: r.capitalId }) : h('span', { class: 'ws-dim', text: 'none' })),
          kv('Liege', r.liegeId !== null ? link(env, { type: 'realm', id: r.liegeId }) : h('span', { class: 'ws-dim', text: 'independent' })),
          kv('Culture', link(env, { type: 'culture', id: r.cultureId })),
          kv('Faith', link(env, { type: 'religion', id: r.religionId })),
          kv('Founded', `${formatDate(r.foundedTick)}`),
        ];
      }),
      sec('Realm', () => [
        h('div', { class: 'wp-grid2' }, kv('Settlements', String(settlements.length)), kv('Population', fmt(popAll)), popAll !== pop ? kv('Own lands', fmt(pop)) : null, kv('Treasury', fmt(r.treasury)), kv('Income', h('span', { class: r.income >= 0 ? 'ws-good' : 'ws-bad', text: signed(r.income, 1) + '/mo' })), kv('Manpower', fmt(manpower)), kv('Strength', fmt(strength))),
        meter('Stability', r.stability, 100, r.stability < 30 ? '#e0604f' : '#7fc96b', num(r.stability)),
        meter('Legitimacy', r.legitimacy, 100, '#e8c170', num(r.legitimacy)),
        meter('Prestige', Math.min(1000, Math.max(0, r.prestige)), 1000, '#c69cf0', num(r.prestige)),
        meter('Centralisation', r.centralization, 4, '#7fa8e8', CENTRAL[Math.round(r.centralization)] ?? num(r.centralization, 1)),
        kv('Tolerance', TOLERANCE[Math.round(r.tolerance)] ?? String(r.tolerance)),
      ]),
      r.vassalIds.length
        ? sec(`Vassals (${r.vassalIds.length})`, () => linkList(env, r.vassalIds.filter((v) => w.realms.get(v)?.destroyedTick === null).map((v) => ({ type: 'realm' as const, id: v })), 14))
        : null,
      sec('Council', () => {
        const seats = Object.entries(r.council).filter(([, cid]) => w.characters.has(cid));
        if (!seats.length) return empty('No council seated');
        return h('div', { class: 'wp-council' }, ...seats.map(([seat, cid]) => personLink(env, cid, { size: 32, sub: cap(seat) })));
      }),
      myWars.length
        ? sec('At war', () =>
            myWars.map((war) => {
              const side = safe(() => env.api.military.sideOf(war.id, r.id), null);
              return h('div', { class: 'wp-line' }, link(env, { type: 'war', id: war.id }), h('span', { class: 'ws-dim', text: side ? ` (${side})` : '' }));
            }),
          )
        : null,
      sec('Modifiers', () => mods(env, r.mods)),
    ];
  } else if (tab === 'diplomacy') {
    body = diplomacyTab(env, r, dead);
  } else if (tab === 'lands') {
    body = [sec(null, () => settlementTable(env, r))];
  } else {
    body = [
      sec('Claims', () =>
        r.claims.length
          ? linkList(
              env,
              r.claims.filter((c) => w.settlements.has(c)).map((c) => ({ type: 'settlement' as const, id: c })),
              12,
            )
          : empty('No standing claims'),
      ),
      sec('Factions', () => {
        if (!r.factions.length) return empty('No factions stir');
        return r.factions.map((f) =>
          h(
            'div',
            { class: 'wp-faction' },
            h('div', { class: 'wp-faction-h' }, chip(FACTION[f.kind] ?? nice(f.kind), f.discontent > 70 ? 'bad' : undefined), h('span', { class: 'ws-dim', text: `${f.realmIds.length} realms, ${f.settlementIds.length} settlements` }), f.claimantId !== null && w.characters.has(f.claimantId) ? link(env, { type: 'character', id: f.claimantId }) : null),
            meter('Strength', f.strength, 2, '#7fa8e8', num(f.strength, 2)),
            meter('Discontent', f.discontent, 100, '#e0604f', num(f.discontent)),
          ),
        );
      }),
      dead
        ? sec('End of the realm', () => {
            const m = lastMention(env, { type: 'realm', id });
            return [kv('Dissolved', formatDate(r.destroyedTick!)), kv('Lasted', fmtSpan(r.destroyedTick! - r.foundedTick)), m ? h('div', { class: 'ws-dim', text: m.text }) : null];
          })
        : null,
      sec('Modifiers', () => mods(env, r.mods) ?? empty('None')),
    ];
  }

  // actions
  const rulerRef: EntityRef | null = ruler && isAlive(ruler) ? { type: 'character', id: ruler.id } : null;
  const actions = dead
    ? null
    : inciteFrom === id
      ? incitePicker(env, r)
      : acts(env, [
          { id: 'golden_age', ref },
          { id: 'divine_mandate', ref },
          { id: 'anoint', ref },
          { id: 'sow_discord', ref },
          { id: 'curse', ref },
          { id: 'force_peace', ref },
          {
            id: 'incite_war',
            ref,
            label: 'Incite war...',
            onClick: () => {
              inciteFrom = id;
              env.rerender();
            },
          },
          ...(rulerRef ? [{ id: 'smite', ref: rulerRef, label: 'Smite ruler' }] : []),
        ]);
  body.push(actions);

  return {
    art: pixelImg(bannerSrc(env, r), 44, 60),
    title: realmName(env, id),
    subtitle,
    tabs,
    body,
    tomb: dead,
  };
}

function incitePicker(env: Env, r: Realm): HTMLElement {
  const list = neighbours(env, r).slice(0, 14);
  const wrap = h('section', { class: 'wp-sec wp-actsec' }, h('div', { class: 'ws-label wp-sec-title', text: 'Incite war against...' }));
  if (!list.length) wrap.appendChild(empty('No known realms nearby'));
  for (const o of list) {
    const row = h(
      'div',
      {
        class: 'ws-list-item wp-pick',
        on: {
          click: () => {
            inciteFrom = null;
            env.shell.usePower('incite_war', { type: 'realm', id: r.id }, { type: 'realm', id: o.id });
            env.rerender();
          },
        },
      },
      link(env, { type: 'realm', id: o.id }, { cls: 'wp-nolink' }),
      h('span', { class: 'ws-dim', text: `${o.settlementIds.length} settl.` }),
    );
    wrap.appendChild(row);
  }
  wrap.appendChild(
    h('button', { class: 'ws-btn', text: 'Cancel', on: { click: () => { inciteFrom = null; env.rerender(); } } }),
  );
  return wrap;
}

function diplomacyTab(env: Env, r: Realm, dead: boolean): (HTMLElement | null)[] {
  const w = env.world;
  const out: (HTMLElement | null)[] = [];
  const wars = dead ? [] : safe(() => env.api.military.warsOf(r.id), []);
  out.push(
    sec(`Wars (${wars.length})`, () => {
      if (!wars.length) return empty('At peace');
      return wars.map((war) => {
        const side = safe(() => env.api.military.sideOf(war.id, r.id), null);
        const score = side === 'attacker' ? war.warScore : -war.warScore;
        return h(
          'div',
          { class: 'wp-line' },
          link(env, { type: 'war', id: war.id }),
          h('span', { class: 'ws-dim', text: ` ${side ?? '?'}, ` }),
          h('span', { class: score >= 0 ? 'ws-good' : 'ws-bad', text: `score ${signed(score)}` }),
        );
      });
    }),
  );
  const rels = Object.entries(r.relations)
    .map(([k, rel]) => ({ id: +k, rel }))
    .filter((e) => {
      const o = w.realms.get(e.id);
      return o && o.destroyedTick === null;
    })
    .map((e) => ({ ...e, op: safe(() => env.api.politics.opinion(r.id, e.id), e.rel.opinion) }))
    .sort((a, b) => Number(b.rel.alliance) - Number(a.rel.alliance) || Math.abs(b.op) - Math.abs(a.op))
    .slice(0, 30);
  out.push(
    sec(`Known realms (${rels.length})`, () => {
      if (!rels.length) return empty('No diplomatic contacts');
      return rels.map((e) => {
        const tags: HTMLElement[] = [];
        if (e.rel.alliance) tags.push(chip('Allied', 'good'));
        if (env.world.realms.get(e.id)?.liegeId === r.id) tags.push(chip('Vassal'));
        if (r.liegeId === e.id) tags.push(chip('Liege'));
        if (e.rel.truceUntil > env.tick) tags.push(chip(`Truce ${fmtSpan(e.rel.truceUntil - env.tick)}`, undefined, env, 'Neither side may declare war until the truce ends.'));
        if (e.rel.tradePact) tags.push(chip('Trade'));
        if (e.rel.paysTributeTo) tags.push(chip('Pays tribute', 'bad'));
        else if (w.realms.get(e.id)?.relations[r.id]?.paysTributeTo) tags.push(chip('Tributary', 'good'));
        if (e.rel.rivalry) tags.push(chip('Rival', 'bad'));
        if (e.rel.marriageTies > 0) tags.push(chip(`Marriage x${e.rel.marriageTies}`, 'gold'));
        if (safe(() => env.api.military.areAtWar(r.id, e.id), false)) tags.unshift(chip('At war', 'bad'));
        return h(
          'div',
          { class: 'wp-dip' },
          h('div', { class: 'wp-dip-h' }, link(env, { type: 'realm', id: e.id }), h('span', { class: e.op >= 0 ? 'ws-good' : 'ws-bad', text: signed(e.op) })),
          tags.length ? h('div', { class: 'wp-chips' }, ...tags) : null,
        );
      });
    }),
  );
  return out;
}

function settlementTable(env: Env, r: Realm): HTMLElement {
  const w = env.world;
  const rows = r.settlementIds.map((i) => w.settlements.get(i)).filter((s) => !!s) as NonNullable<ReturnType<typeof w.settlements.get>>[];
  if (!rows.length) return empty('No settlements');
  const key = setlSort.key;
  const get = (s: (typeof rows)[number]): number | string => (key === 'name' ? s.name : key === 'tier' ? s.tier : key === 'prosperity' ? s.prosperity : key === 'unrest' ? s.unrest : s.pop);
  rows.sort((a, b) => {
    const x = get(a);
    const y = get(b);
    return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * setlSort.dir * (key === 'name' ? -1 : 1);
  });
  const th = (k: string, label: string): HTMLElement =>
    h('th', { text: label + (setlSort.key === k ? (setlSort.dir < 0 ? ' v' : ' ^') : ''), on: { click: () => { setlSort = { key: k, dir: setlSort.key === k ? -setlSort.dir : -1 }; env.rerender(); } } });
  const tb = h('tbody');
  for (const s of rows)
    tb.appendChild(
      h(
        'tr',
        { on: { click: () => env.select({ type: 'settlement', id: s.id }) } },
        h('td', { class: 'wp-ell' }, s.id === r.capitalId ? '♛ ' : '', s.name),
        h('td', { text: TIER_NAMES[s.tier] ?? '' }),
        h('td', { text: fmt(s.pop) }),
        h('td', { text: String(Math.round(s.prosperity)) }),
        h('td', { class: s.unrest > 50 ? 'ws-bad' : '', text: String(Math.round(s.unrest)) }),
      ),
    );
  return h('div', { class: 'wp-tablewrap' }, h('table', { class: 'ws-table wp-table' }, h('thead', {}, h('tr', {}, th('name', 'Name'), th('tier', 'Tier'), th('pop', 'Pop'), th('prosperity', 'Pros'), th('unrest', 'Unr'))), tb));
}
void bar;
void pct;
void characterName;
