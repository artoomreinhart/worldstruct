import type { Character, EntityRef, Id, Personality, Skills } from '../../../core/types';
import { ageOf, formatDate, isAlive, yearOf } from '../../../core/util';
import { h } from '../../dom';
import { Env, cap, fmtSpan, nice, num, safe, signed } from '../core';
import { armsSrc, characterName, link, linkList, pixelImg, portraitSrc, realmName } from '../links';
import { acts, bar, chip, empty, kv, meter, mods, personLink, polar, sec } from '../widgets';
import { tomb, type View } from './common';
import { familyTree } from './familytree';

const SKILLS: [keyof Skills, string, string][] = [
  ['diplomacy', 'Diplomacy', '#8fd3ff'],
  ['martial', 'Martial', '#e0604f'],
  ['stewardship', 'Stewardship', '#e8c170'],
  ['intrigue', 'Intrigue', '#c69cf0'],
  ['learning', 'Learning', '#7fd6c8'],
  ['prowess', 'Prowess', '#f0a35a'],
];
const AXES: [keyof Personality, string, string][] = [
  ['boldness', 'craven', 'brave'],
  ['ambition', 'content', 'ambitious'],
  ['greed', 'generous', 'greedy'],
  ['honor', 'deceitful', 'honest'],
  ['compassion', 'cruel', 'kind'],
  ['zeal', 'cynical', 'zealous'],
  ['rationality', 'impulsive', 'calm'],
  ['sociability', 'shy', 'gregarious'],
  ['vengefulness', 'forgiving', 'vengeful'],
];
const CAUSE: Record<string, string> = {
  old_age: 'of old age',
  illness: 'of illness',
  plague: 'of plague',
  battle: 'in battle',
  murder: 'murdered',
  execution: 'executed',
  childbirth: 'in childbirth',
  accident: 'in an accident',
  duel: 'in a duel',
  divine: 'smitten by the gods',
  disaster: 'in a disaster',
  starvation: 'of starvation',
  unknown: 'of unknown causes',
};
const SCHEME: Record<string, string> = {
  murder: 'plots to murder',
  seduce: 'tries to seduce',
  befriend: 'seeks to befriend',
  claim: 'presses a claim on',
  convert: 'seeks to convert',
  overthrow: 'plots to overthrow',
};
const ROLE: Record<string, string> = { ruler: 'Ruler', consort: 'Consort', heir: 'Heir', courtier: 'Courtier', councillor: 'Councillor', commander: 'Commander', priest: 'Priest', prophet: 'Prophet', wanderer: 'Wanderer' };

export function characterView(env: Env, id: Id, tab: string): View {
  const w = env.world;
  const c = w.characters.get(id);
  const ref: EntityRef = { type: 'character', id };
  if (!c) return tomb(env, ref, 'Person', 'is lost to history');
  const alive = c.deathTick === null;
  const age = ageOf(w, c);
  const realm = c.realmId !== null ? w.realms.get(c.realmId) : undefined;
  const ruled = c.rulerOf !== null ? w.realms.get(c.rulerOf) : undefined;
  const dyn = c.dynastyId !== null ? w.dynasties.get(c.dynastyId) : undefined;
  const name = characterName(env, id);

  const place = ruled
    ? `${safe(() => env.api.politics.rulerTitle(ruled.id, c.sex), 'Ruler')} of ${realmName(env, ruled.id)}`
    : realm
      ? `${ROLE[c.role] ?? nice(c.role)} at the court of ${realmName(env, realm.id)}`
      : ROLE[c.role] ?? nice(c.role);
  const subtitle = alive
    ? `${age} years old - ${place}`
    : `${yearOf(c.birthTick)} - ${yearOf(c.deathTick!)} (aged ${age}), died ${CAUSE[c.deathCause ?? 'unknown'] ?? ''}`;

  const star = h('button', {
    class: `ws-btn ws-btn-icon wp-star${c.favorite ? ' is-active' : ''}`,
    text: c.favorite ? '★' : '☆',
    on: {
      click: () => {
        c.favorite = !c.favorite;
        env.rerender();
      },
    },
  });
  env.shell.tooltip(star, 'Bookmark this person');

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'family', label: 'Family' },
    { id: 'relations', label: 'Ties' },
    { id: 'bio', label: 'Life' },
  ];
  let body: (HTMLElement | null)[] = [];

  if (tab === 'overview') {
    const pers = safe(() => env.api.characters.personality(id), null as Personality | null);
    body = [
      sec(null, () => [
        kv('Realm', ruled ?? realm ? link(env, { type: 'realm', id: (ruled ?? realm)!.id }) : h('span', { class: 'ws-dim', text: 'none' })),
        kv('Role', ruled ? safe(() => env.api.politics.rulerTitle(ruled.id, c.sex), 'Ruler') : ROLE[c.role] ?? nice(c.role)),
        dyn ? kv('Dynasty', link(env, { type: 'dynasty', id: dyn.id })) : null,
        kv('Culture', link(env, { type: 'culture', id: c.cultureId })),
        kv('Faith', link(env, { type: 'religion', id: c.religionId })),
        c.armyId !== null && w.armies.has(c.armyId) ? kv('Leads', link(env, { type: 'army', id: c.armyId })) : null,
      ]),
      sec('Traits', () => {
        if (!c.traits.length) return empty('No notable traits');
        const wrap = h('div', { class: 'wp-chips' });
        for (const t of c.traits) {
          const info = safe(() => env.api.characters.traitInfo(t), { id: t, name: nice(t), desc: '', icon: '', tone: 'neutral' as const });
          const el = chip(info.name, info.tone === 'good' ? 'good' : info.tone === 'bad' ? 'bad' : undefined, env, `${info.name}\n${info.desc}`, info.icon);
          wrap.appendChild(el);
        }
        return wrap;
      }),
      sec('Skills', () =>
        SKILLS.map(([k, label, col]) => meter(label, c.skills[k], 20, col, String(c.skills[k]))),
      ),
      sec('Condition', () => [
        meter('Health', c.health, 10, c.health < 3 ? '#e0604f' : '#7fc96b', num(c.health, 1)),
        meter('Stress', c.stress, 100, '#e0804f', num(c.stress)),
        h('div', { class: 'wp-grid2' }, kv('Piety', num(c.piety)), kv('Prestige', num(c.prestige))),
      ]),
      pers
        ? sec('Temperament', () => AXES.map(([k, l, r]) => polar(pers[k], l, r)))
        : null,
      c.scheme && alive
        ? sec('Secret scheme', () => {
            const t = c.scheme!;
            const target: EntityRef = { type: t.kind === 'claim' || t.kind === 'overthrow' ? 'realm' : 'character', id: t.targetId };
            return [
              h('div', { class: 'wp-line' }, `${cap(SCHEME[t.kind] ?? t.kind)} `, link(env, target), h('span', { class: 'ws-dim', text: ` for ${fmtSpan(env.tick - t.startTick)}` })),
              meter('Progress', t.progress, 100, '#c69cf0', num(t.progress)),
              meter('Secrecy', t.secrecy, 100, '#8fd3ff', num(t.secrecy)),
            ];
          })
        : null,
      c.claims.length ? sec('Claims', () => linkList(env, c.claims.filter((x) => w.realms.has(x)).map((x) => ({ type: 'realm' as const, id: x })), 8)) : null,
      sec('Modifiers', () => mods(env, c.mods)),
    ];
  } else if (tab === 'family') {
    body = familyTab(env, c);
  } else if (tab === 'relations') {
    body = relationsTab(env, c);
  } else {
    body = [
      sec('Biography', () => {
        const lines = [...c.bio].reverse();
        const first = h('div', { class: 'wp-bio' }, h('span', { class: 'wp-bio-d', text: formatDate(c.birthTick) }), h('span', { text: `Born${dyn ? ' into House ' + dyn.name : ''}.` }));
        const rows = lines.map((b) => h('div', { class: 'wp-bio' }, h('span', { class: 'wp-bio-d', text: formatDate(b.tick) }), h('span', { text: b.text })));
        const end = !alive ? [h('div', { class: 'wp-bio is-death' }, h('span', { class: 'wp-bio-d', text: formatDate(c.deathTick!) }), h('span', { text: `Died ${CAUSE[c.deathCause ?? 'unknown'] ?? ''}.` }))] : [];
        return [...end, ...rows, first];
      }),
    ];
  }

  if (alive)
    body.push(
      acts(env, [
        { id: 'divine_inspiration', ref },
        { id: 'anoint', ref },
        { id: 'smite', ref },
        { id: 'lightning', ref },
      ]),
    );

  return {
    art: h('div', { class: 'wp-headart' }, pixelImg(portraitSrc(env, c), 96, 96, 'wp-portrait-big'), dyn ? pixelImg(armsSrc(dyn), 26, 30, 'wp-headarms') : null),
    title: name,
    subtitle,
    headExtra: [star],
    tabs,
    body,
  };
}

function famRow(env: Env, label: string, ids: Id[]): HTMLElement | null {
  const list = ids.filter((i) => env.world.characters.has(i));
  if (!list.length) return null;
  return h('div', { class: 'wp-fam' }, h('div', { class: 'ws-label wp-mini', text: label }), h('div', { class: 'wp-fam-list' }, ...list.slice(0, 12).map((i) => personLink(env, i, { size: 32, sub: `${ageOf(env.world, env.world.characters.get(i)!)}${isAlive(env.world.characters.get(i)) ? '' : ' (dead)'}` }))));
}

function familyTab(env: Env, c: Character): (HTMLElement | null)[] {
  const w = env.world;
  const sibs = new Set<Id>();
  for (const pid of [c.fatherId, c.motherId]) {
    const p = pid !== null ? w.characters.get(pid) : undefined;
    if (p) for (const k of p.childIds) if (k !== c.id) sibs.add(k);
  }
  return [
    sec('Family tree', () => familyTree(env, c)),
    sec(null, () => [
      famRow(env, 'Parents', [c.fatherId, c.motherId].filter((x): x is Id => x !== null)),
      famRow(env, c.spouseIds.length > 1 ? 'Spouses' : 'Spouse', c.spouseIds),
      famRow(env, 'Children', c.childIds),
      famRow(env, 'Siblings', [...sibs]),
    ].filter((x): x is HTMLElement => !!x).concat(h('div', { class: 'ws-dim', text: '' }) as never)),
  ];
}

function relationsTab(env: Env, c: Character): (HTMLElement | null)[] {
  const w = env.world;
  const rels = Object.entries(c.relations)
    .map(([k, r]) => ({ id: +k, ...r }))
    .filter((r) => w.characters.has(r.id));
  const kind = (k: string, label: string): HTMLElement | null => {
    const l = rels.filter((r) => r.kind === k);
    if (!l.length) return null;
    return sec(label, () => l.slice(0, 8).map((r) => h('div', { class: 'wp-line wp-between' }, personLink(env, r.id, { size: 24 }), h('span', { class: r.opinion >= 0 ? 'ws-good' : 'ws-bad', text: signed(r.opinion) }))));
  };
  const top = [...rels].sort((a, b) => Math.abs(b.opinion) - Math.abs(a.opinion)).slice(0, 8);
  const out = [kind('lover', 'Lovers'), kind('friend', 'Friends'), kind('rival', 'Rivals'), kind('nemesis', 'Nemeses')];
  out.push(
    sec('Strongest feelings', () => {
      if (!top.length) return empty('Keeps to themselves');
      return top.map((r) => {
        const back = safe(() => env.api.characters.opinion(r.id, c.id), 0);
        return h('div', { class: 'wp-line wp-between' }, personLink(env, r.id, { size: 24 }), h('span', { title: 'Their view of this person', class: back >= 0 ? 'ws-good' : 'ws-bad', text: `${signed(r.opinion)} / ${signed(back)}` }));
      });
    }),
  );
  void bar;
  return out;
}
