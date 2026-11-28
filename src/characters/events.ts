// Personal events (yearly), epithets, and reactions to wars and battles.

import type { GameEvents, Character, Id, Realm } from '../core/types';
import { addMod, clamp } from '../core/util';
import { DAYS_PER_YEAR } from '../core/constants';
import { ADULT_AGE, addBio, addOpinion, ageYears, getLiving, personalityOf, recalc } from './core';
import { courtOf, wandererYear, yearlyMarriage } from './court';
import { bond, neighbourRulerBonds } from './opinion';
import type { M } from './state';

// ---------------------------------------------------------------------------
// epithets
// ---------------------------------------------------------------------------

const num = (c: Character, k: string): number => (c.ext[k] as number | undefined) ?? 0;

function reignYears(m: M, c: Character): number {
  const reign = c.ext.reign as { start: number } | undefined;
  return reign ? (m.world.tick - reign.start) / DAYS_PER_YEAR : 0;
}

/** The epithet a character has earned so far, or null. `final` also allows soft, character-based epithets. */
function earnedEpithet(m: M, c: Character, final: boolean): string | null {
  const t = (x: string): boolean => c.traits.includes(x);
  const ruled = c.ext.ruled === true || c.rulerOf !== null;
  const ry = ruled ? reignYears(m, c) : 0;
  const realm = c.rulerOf !== null ? m.world.realms.get(c.rulerOf) : undefined;
  const rank = realm?.rank ?? (c.ext.reign ? 2 : 0);
  if (t('kinslayer')) return 'the Kinslayer';
  if (t('mad') && ruled) return 'the Mad';
  if (t('saintly')) return 'the Saint';
  if (!ruled && !final) return null;
  if (t('conqueror') && (num(c, 'conquests') >= 4 || rank >= 3)) return 'the Great';
  if (t('conqueror')) return 'the Conqueror';
  if (ruled && ry >= 25 && c.prestige >= 220 && rank >= 3) return 'the Great';
  if (t('sadistic') && ruled) return 'the Cruel';
  if (t('callous') && num(c, 'executions') >= 2) return 'the Cruel';
  if (t('peacemaker')) return 'the Peacemaker';
  if (t('zealous') && c.piety >= 160) return 'the Pious';
  if (t('genius') || c.skills.learning >= 17) return 'the Wise';
  if (t('just') && ry >= 8) return 'the Just';
  if (!final) return null;
  if (num(c, 'defeats') >= 2 || (ruled && (t('lazy') || t('slow')) && num(c, 'defeats') >= 1)) return 'the Unready';
  if (t('generous') && num(c, 'feasts') >= 2) return 'the Magnificent';
  if (t('brave') && num(c, 'battles') >= 3) return 'the Bold';
  if (t('poet')) return 'the Poet';
  if (t('maimed')) return 'the Lame';
  if (t('drunkard')) return 'the Drunkard';
  if (t('gluttonous')) return 'the Fat';
  if (t('lustful') && ruled) return 'the Lustful';
  if (c.skills.learning >= 14) return 'the Learned';
  if (t('comely')) return 'the Fair';
  if (t('giant')) return 'the Tall';
  if (t('strong')) return 'the Strong';
  return null;
}

function assignEpithet(m: M, c: Character, e: string): void {
  c.epithet = e;
  addBio(m, c.id, `Becomes known as ${e}.`);
}

/** Called at death: rulers who earned a name get it posthumously. */
export function finalEpithet(m: M, c: Character): void {
  if (c.epithet) return;
  if (c.ext.ruled !== true && c.rulerOf === null && !c.traits.includes('kinslayer')) return;
  const e = earnedEpithet(m, c, true);
  if (e) assignEpithet(m, c, e);
}

// ---------------------------------------------------------------------------
// yearly per-character routine
// ---------------------------------------------------------------------------

export function yearlyChar(m: M, c: Character): void {
  const { rng } = m;
  const age = ageYears(m, c);
  if (age < ADULT_AGE) return;
  if (c.realmId === null && c.rulerOf === null) {
    wandererYear(m, c);
    return;
  }
  const realm = c.realmId !== null ? m.world.realms.get(c.realmId) : undefined;
  const p = personalityOf(m, c);
  // prestige and piety
  const rank = c.rulerOf !== null && realm ? realm.rank : -1;
  c.prestige = c.prestige * 0.97 + (rank >= 0 ? 2 + (rank + 1) * 2 : 0.4);
  c.piety = clamp(c.piety * 0.98 + (p.zeal > 0.2 ? 1.6 : 0.4) + (c.traits.includes('pilgrim') ? 0.5 : 0), -50, 300);
  // claims on vanished realms lapse
  if (c.claims.length) c.claims = c.claims.filter((id) => m.world.realms.get(id)?.destroyedTick === null && id !== c.rulerOf);

  yearlyMarriage(m, c);
  if (c.deathTick !== null) return;
  neighbourRulerBonds(m, c);
  if (rng.chance(0.2)) personalEvent(m, c, p);
  if (c.deathTick !== null) return;
  if (!c.epithet) {
    const e = earnedEpithet(m, c, false);
    if (e) assignEpithet(m, c, e);
  }
}

// ---------------------------------------------------------------------------
// personal events
// ---------------------------------------------------------------------------

interface PersonalEvent {
  id: string;
  weight(m: M, c: Character, p: ReturnType<typeof personalityOf>, age: number): number;
  run(m: M, c: Character, realm: Realm | undefined): void;
}

function rivalInCourt(m: M, c: Character): Character | null {
  if (c.realmId === null) return null;
  for (const k in c.relations) {
    const r = c.relations[k];
    if (r.kind !== 'rival' && r.kind !== 'nemesis') continue;
    const o = getLiving(m, +k);
    if (o && o.realmId === c.realmId) return o;
  }
  return null;
}

function hurt(m: M, c: Character, chanceMaim = 0.1): void {
  m.api.addTrait(c.id, 'wounded');
  if (m.rng.chance(chanceMaim)) m.api.addTrait(c.id, 'scarred');
}

const EVENTS: PersonalEvent[] = [
  {
    id: 'duel',
    weight: (m, c, p) => (rivalInCourt(m, c) ? 0.8 * (1 + (c.traits.includes('wrathful') ? 1 : 0) + Math.max(0, p.boldness)) : 0),
    run(m, c, realm) {
      const b = rivalInCourt(m, c);
      if (!b) return;
      const { rng } = m;
      const sa = c.skills.prowess + rng.gauss() * 3;
      const sb = b.skills.prowess + rng.gauss() * 3;
      const [win, lose] = sa >= sb ? [c, b] : [b, c];
      win.prestige += 20;
      addOpinion(m, lose.id, win.id, -20);
      addOpinion(m, win.id, lose.id, -10);
      const fatal = rng.chance(lose.rulerOf !== null ? 0.02 : 0.08);
      if (fatal) {
        addBio(m, win.id, `Slays ${lose.name} in a duel.`);
        if (lose.rulerOf !== null || lose.role === 'heir' || win.rulerOf !== null) {
          m.ctx.chronicle({
            category: 'character',
            importance: realm && realm.rank >= 3 ? 2 : 1,
            text: `${m.api.fullName(win.id)} kills ${m.api.fullName(lose.id)} in a duel.`,
            refs: [{ type: 'character', id: win.id }, { type: 'character', id: lose.id }],
          });
        }
        m.api.kill(lose.id, 'duel', win.id);
      } else {
        addBio(m, win.id, `Defeats ${lose.name} in a duel.`);
        addBio(m, lose.id, `Is bested by ${win.name} in a duel.`);
        if (rng.chance(0.5)) hurt(m, lose, 0.3);
      }
    },
  },
  {
    id: 'hunt',
    weight: (_m, c, p) => (c.traits.includes('hunter') ? 1.4 : 0.6) * (0.6 + Math.max(0, p.boldness)),
    run(m, c) {
      const { rng } = m;
      const r = rng.next();
      if (r < 0.006) {
        addBio(m, c.id, 'Is killed in a hunting accident.');
        m.api.kill(c.id, 'accident');
      } else if (r < 0.07) {
        addBio(m, c.id, 'Is gored while hunting.');
        hurt(m, c, 0.25);
      } else {
        c.prestige += 6;
        if (c.skills.prowess >= 10 && !c.traits.includes('hunter') && rng.chance(0.2)) {
          m.api.addTrait(c.id, 'hunter');
          addBio(m, c.id, 'Becomes a renowned hunter.');
        }
      }
    },
  },
  {
    id: 'pilgrimage',
    weight: (_m, c, p) => (c.traits.includes('pilgrim') ? 0.2 : Math.max(0.05, p.zeal * 1.6)),
    run(m, c) {
      const { rng } = m;
      c.piety += 25;
      c.stress = clamp(c.stress - 12, 0, 100);
      if (rng.chance(0.03)) {
        addBio(m, c.id, 'Dies on pilgrimage.');
        m.api.kill(c.id, rng.chance(0.5) ? 'illness' : 'accident');
        return;
      }
      if (!c.traits.includes('pilgrim')) {
        m.api.addTrait(c.id, 'pilgrim');
        addBio(m, c.id, 'Returns from a long pilgrimage to the holy places.');
      } else addBio(m, c.id, 'Undertakes another pilgrimage.');
    },
  },
  {
    id: 'faith_crisis',
    weight: (_m, c, p) => (c.traits.includes('cynical') ? 1.1 : c.skills.learning >= 12 ? 0.5 : 0) + (p.zeal < 0 ? 0.3 : 0),
    run(m, c) {
      c.piety -= 20;
      c.stress = clamp(c.stress + 12, 0, 100);
      if (m.rng.chance(0.35) && !c.traits.includes('zealous')) {
        m.api.addTrait(c.id, 'cynical');
        addBio(m, c.id, 'Suffers a crisis of faith and comes to doubt the gods.');
      } else addBio(m, c.id, 'Wrestles with doubts about the faith.');
    },
  },
  {
    id: 'madness',
    weight: (_m, c) => (c.stress > 60 ? (c.stress - 55) / 15 : 0),
    run(m, c) {
      if (m.rng.chance(0.3)) {
        m.api.addTrait(c.id, 'mad');
        addBio(m, c.id, 'Descends into madness.');
        c.stress = clamp(c.stress - 30, 0, 100);
      } else if (!c.traits.includes('drunkard')) {
        m.api.addTrait(c.id, 'drunkard');
        addBio(m, c.id, 'Takes refuge in drink.');
      }
    },
  },
  {
    id: 'feast',
    weight: (_m, c, p) => (c.rulerOf !== null ? 0.8 + Math.max(0, p.sociability) + Math.max(0, -p.greed) : c.prestige > 100 ? 0.25 : 0),
    run(m, c, realm) {
      c.prestige += 15;
      c.ext.feasts = num(c, 'feasts') + 1;
      addBio(m, c.id, 'Hosts a great feast that is talked of for years.');
      if (c.realmId !== null) for (const o of courtOf(m, c.realmId)) if (o.id !== c.id) addOpinion(m, o.id, c.id, 5);
      if (c.rulerOf !== null && realm) {
        addMod(realm.mods, { id: 'great_feast', label: 'Great Feast', untilTick: m.world.tick + DAYS_PER_YEAR, effects: { stability: 2 } });
      }
    },
  },
  {
    id: 'epic',
    weight: (_m, c) => (c.skills.learning >= 11 && !c.traits.includes('poet') ? (c.skills.learning - 9) * 0.25 : 0),
    run(m, c) {
      m.api.addTrait(c.id, 'poet');
      c.prestige += 25;
      addBio(m, c.id, 'Composes an epic poem recited across the land.');
    },
  },
  {
    id: 'heroic',
    weight: (_m, c, p) => (p.boldness > 0.3 && c.skills.prowess >= 8 ? 1 : 0),
    run(m, c) {
      c.prestige += 15;
      addBio(m, c.id, 'Performs a heroic deed that wins wide renown.');
      if (m.rng.chance(0.25)) m.api.addTrait(c.id, 'scarred');
    },
  },
  {
    id: 'feud',
    weight: (_m, c, p) => (c.realmId !== null ? 0.3 + Math.max(0, p.vengefulness) + Math.max(0, -p.rationality) * 0.5 : 0),
    run(m, c) {
      if (c.realmId === null) return;
      const court = courtOf(m, c.realmId).filter((o) => o.id !== c.id && ageYears(m, o) >= ADULT_AGE && c.relations[o.id]?.kind !== 'rival');
      if (!court.length) return;
      const b = m.rng.pick(court);
      addOpinion(m, c.id, b.id, -25);
      addOpinion(m, b.id, c.id, -20);
      if (bond(m, c, b, 'rival', -10)) {
        addBio(m, c.id, `Quarrels bitterly with ${b.name}.`);
        addBio(m, b.id, `Quarrels bitterly with ${c.name}.`);
      }
    },
  },
  {
    id: 'reconcile',
    weight: (m, c, p) => {
      const r = rivalInCourt(m, c);
      return r ? 0.4 + Math.max(0, -p.vengefulness) + Math.max(0, p.compassion) + (r.dynastyId === c.dynastyId ? 0.6 : 0) : 0;
    },
    run(m, c) {
      const b = rivalInCourt(m, c);
      if (!b) return;
      for (const [x, y] of [[c, b], [b, c]] as [Character, Character][]) {
        const r = x.relations[y.id];
        if (r) r.kind = 'none';
        addOpinion(m, x.id, y.id, 30);
      }
      addBio(m, c.id, `Reconciles with ${b.name}.`);
      addBio(m, b.id, `Reconciles with ${c.name}.`);
    },
  },
  {
    id: 'scandal',
    weight: (_m, c) => (c.traits.includes('lustful') && c.spouseIds.length > 0 ? 1 : 0),
    run(m, c) {
      for (const sid of c.spouseIds) addOpinion(m, sid, c.id, -20);
      c.stress = clamp(c.stress + 5, 0, 100);
      c.prestige -= 5;
      addBio(m, c.id, 'Is at the centre of a scandalous affair.');
    },
  },
  {
    id: 'insight',
    weight: (_m, c) => (c.skills.learning >= 8 ? 0.4 : 0.15),
    run(m, c) {
      const base = c.ext.base as Record<string, number> | undefined;
      if (base) {
        const keys = ['diplomacy', 'martial', 'stewardship', 'intrigue', 'learning'];
        const k = m.rng.pick(keys);
        base[k] = Math.min(17, base[k] + 1);
        recalc(m, c);
      }
      addBio(m, c.id, 'Has a moment of profound insight.');
    },
  },
  {
    id: 'drink',
    weight: (_m, c) => (c.stress > 45 && !c.traits.includes('drunkard') && !c.traits.includes('temperate') ? 0.5 : 0),
    run(m, c) {
      m.api.addTrait(c.id, 'drunkard');
      addBio(m, c.id, 'Takes to heavy drinking.');
    },
  },
];

function personalEvent(m: M, c: Character, p: ReturnType<typeof personalityOf>): void {
  const age = ageYears(m, c);
  const realm = c.realmId !== null ? m.world.realms.get(c.realmId) : undefined;
  const weights = EVENTS.map((e) => Math.max(0, e.weight(m, c, p, age)));
  const ev = m.rng.weighted(EVENTS, weights);
  if (!ev) return;
  ev.run(m, c, realm);
}

// ---------------------------------------------------------------------------
// war and battle reactions
// ---------------------------------------------------------------------------

function commandersOf(m: M, realmId: Id): Character[] {
  return courtOf(m, realmId).filter((c) => c.armyId !== null);
}

export function onBattle(m: M, e: GameEvents['battleFought']): void {
  const { rng } = m;
  for (const c of commandersOf(m, e.winnerRealmId)) {
    c.prestige += 8;
    c.ext.battles = num(c, 'battles') + 1;
    if (num(c, 'battles') >= 4 && !c.traits.includes('veteran')) {
      m.api.addTrait(c.id, 'veteran');
      addBio(m, c.id, 'Is hardened into a veteran of many battles.');
    }
    if (rng.chance(0.05)) hurt(m, c);
  }
  for (const c of commandersOf(m, e.loserRealmId)) {
    c.stress = clamp(c.stress + 8, 0, 100);
    c.ext.defeats = num(c, 'defeats') + 1;
    c.ext.battles = num(c, 'battles') + 1;
    if (rng.chance(0.09)) {
      hurt(m, c, 0.2);
      addBio(m, c.id, 'Is wounded in defeat.');
    }
  }
}

export function onWarEnded(m: M, e: GameEvents['warEnded']): void {
  const war = m.world.wars.get(e.warId);
  if (!war) return;
  const realms = (id: Id): { realm: Realm; ruler: Character } | null => {
    const realm = m.world.realms.get(id);
    const ruler = realm ? getLiving(m, realm.rulerId) : undefined;
    return realm && ruler ? { realm, ruler } : null;
  };
  if (e.result === 'white_peace') {
    for (const id of [war.attackerId, war.defenderId]) {
      const r = realms(id);
      if (!r) continue;
      r.ruler.prestige += 5;
      r.ruler.ext.peaces = num(r.ruler, 'peaces') + 1;
      if (num(r.ruler, 'peaces') >= 3 && r.ruler.skills.diplomacy >= 9 && !r.ruler.traits.includes('peacemaker')) {
        m.api.addTrait(r.ruler.id, 'peacemaker');
        addBio(m, r.ruler.id, 'Earns a name as a peacemaker.');
      }
    }
    return;
  }
  const winnerId = e.result === 'attacker' ? war.attackerId : war.defenderId;
  const loserId = e.result === 'attacker' ? war.defenderId : war.attackerId;
  const w = realms(winnerId);
  if (w) {
    w.ruler.prestige += 30 + 6 * w.realm.rank;
    w.ruler.ext.victories = num(w.ruler, 'victories') + 1;
    const territorial = e.result === 'attacker' && ['conquest', 'claim', 'holy_war', 'subjugation'].includes(war.cb.kind);
    if (territorial) w.ruler.ext.conquests = num(w.ruler, 'conquests') + 1;
    addBio(m, w.ruler.id, `Triumphs in the ${war.name}.`);
    if (num(w.ruler, 'conquests') >= 3 && !w.ruler.traits.includes('conqueror')) {
      m.api.addTrait(w.ruler.id, 'conqueror');
      addBio(m, w.ruler.id, 'Is hailed as a conqueror.');
    }
    for (const c of commandersOf(m, winnerId)) c.prestige += 10;
  }
  const l = realms(loserId);
  if (l) {
    l.ruler.prestige -= 10;
    l.ruler.stress = clamp(l.ruler.stress + 10, 0, 100);
    l.ruler.ext.defeats = num(l.ruler, 'defeats') + 1;
    addBio(m, l.ruler.id, `Is defeated in the ${war.name}.`);
  }
}
