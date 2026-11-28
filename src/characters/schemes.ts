// Schemes: murder, seduce, befriend, claim, overthrow. One at a time per character, progressed monthly.

import type { Character, Id, Realm, Scheme } from '../core/types';
import { clamp } from '../core/util';
import { ADULT_AGE, addBio, addOpinion, ageYears, closeKin, createCharacter, getChar, getLiving, personalityOf } from './core';
import { courtOf, neighbours, setRoleSoft } from './court';
import { bond, opinion } from './opinion';
import { st, type M } from './state';
import { heirs } from './succession';

/** Probability gate on considering a murder plot at all when a plot is started (global dampener). */
export const MURDER_RATE = 0.3;

const chronImportance = (realm: Realm | undefined): 1 | 2 => (realm && realm.rank >= 3 ? 2 : 1);

function chronicleChar(m: M, text: string, realm: Realm | undefined, ids: Id[]): void {
  for (const id of ids) {
    const c = m.world.characters.get(id);
    if (c) c.ext.noted = true;
  }
  m.ctx.chronicle({
    category: 'character',
    importance: chronImportance(realm),
    text,
    refs: ids.map((id) => ({ type: 'character' as const, id })),
  });
}

// ---------------------------------------------------------------------------
// starting schemes
// ---------------------------------------------------------------------------

function murderTarget(m: M, c: Character, realm: Realm): Character | null {
  const court = courtOf(m, realm.id);
  // rivals and nemeses within reach
  let best: Character | null = null;
  let bestOp = -20;
  for (const k in c.relations) {
    const r = c.relations[k];
    if (r.kind !== 'rival' && r.kind !== 'nemesis') continue;
    const t = court.find((x) => x.id === +k);
    if (!t) continue;
    const o = opinion(m, c.id, t.id);
    if (o < bestOp) {
      bestOp = o;
      best = t;
    }
  }
  if (best) return best;
  // whoever stands between an ambitious, callous plotter and the throne
  const p = personalityOf(m, c);
  if (c.rulerOf === null && p.ambition > 0.3 && p.compassion < 0.1) {
    const ruler = getLiving(m, realm.rulerId);
    if (!ruler || ruler.id === c.id) return null;
    const list = heirs(m, ruler.id, realm.succession, realm.genderLaw);
    const pos = list.indexOf(c.id);
    if (pos < 0) return null;
    if (pos === 0) return opinion(m, c.id, ruler.id) < 5 || p.ambition > 0.5 ? ruler : null;
    const t = getLiving(m, list[pos - 1]);
    if (t && !c.spouseIds.includes(t.id)) return t;
  }
  return null;
}

function seduceTarget(m: M, c: Character, realm: Realm): Character | null {
  const age = ageYears(m, c);
  const court = courtOf(m, realm.id).filter(
    (t) => t.id !== c.id && t.sex !== c.sex && ageYears(m, t) >= ADULT_AGE && !closeKin(m, c, t) && !c.spouseIds.includes(t.id) && t.relations[c.id]?.kind !== 'lover',
  );
  if (!court.length) return null;
  const scored = court.map((t) => ({ t, w: Math.max(0.1, 1 + (t.traits.includes('comely') ? 1 : 0) - Math.abs(ageYears(m, t) - age) / 15 + opinion(m, c.id, t.id) / 80) }));
  return m.rng.weighted(scored, scored.map((x) => x.w))?.t ?? null;
}

function befriendTarget(m: M, c: Character, realm: Realm): Character | null {
  const court = courtOf(m, realm.id).filter((t) => t.id !== c.id && ageYears(m, t) >= ADULT_AGE && t.relations[c.id]?.kind !== 'friend' && c.relations[t.id]?.kind !== 'friend');
  if (!court.length) return null;
  const scored = court.map((t) => ({ t, w: Math.max(0.05, 1 + opinion(m, c.id, t.id) / 40) }));
  return m.rng.weighted(scored, scored.map((x) => x.w))?.t ?? null;
}

function claimTarget(m: M, c: Character, realm: Realm): Id | null {
  if (c.claims.length >= 4) return null;
  if (c.rulerOf !== null) {
    const ns = neighbours(m, realm.id).filter((id) => {
      const r = m.world.realms.get(id);
      return r && r.destroyedTick === null && !c.claims.includes(id) && r.id !== realm.liegeId;
    });
    return ns.length ? m.rng.pick(ns) : null;
  }
  // a pretender to the realm they live in
  if (!c.claims.includes(realm.id) && c.dynastyId !== null) return realm.id;
  return null;
}

function overthrowTarget(m: M, c: Character, realm: Realm): Id | null {
  const ruler = getLiving(m, realm.rulerId);
  if (!ruler || ruler.id === c.id || c.rulerOf !== null) return null;
  const powerful = c.role === 'councillor' || c.role === 'commander' || c.role === 'heir' || c.role === 'priest' || c.skills.martial >= 12;
  if (!powerful) return null;
  const weak = realm.legitimacy < 45 || realm.stability < 40 || ruler.traits.includes('craven') || ruler.traits.includes('mad') || ruler.traits.includes('lazy');
  if (!weak) return null;
  if (opinion(m, c.id, ruler.id) > -15) return null;
  return realm.id;
}

export function schemeStep(m: M, c: Character): void {
  if (c.scheme) progress(m, c);
  else maybeStart(m, c);
}

function maybeStart(m: M, c: Character): void {
  const { rng, world } = m;
  if (c.realmId === null || ageYears(m, c) < ADULT_AGE || !rng.chance(0.014)) return;
  const realm = world.realms.get(c.realmId);
  if (!realm || realm.destroyedTick !== null) return;
  const p = personalityOf(m, c);
  const opts: { kind: Scheme['kind']; target: Id; w: number }[] = [];

  if (p.compassion < 0.2 && (p.ambition > 0.2 || p.vengefulness > 0.3 || c.traits.includes('wrathful')) && rng.chance(MURDER_RATE)) {
    const t = murderTarget(m, c, realm);
    if (t) opts.push({ kind: 'murder', target: t.id, w: 0.8 * (1 + Math.max(0, -p.compassion)) * (1 + Math.max(0, p.ambition)) * (1 + Math.max(0, p.vengefulness)) * (1 - Math.max(0, p.honor) * 0.6) });
  }
  if (c.traits.includes('lustful') || (p.sociability > 0.3 && p.honor < 0) || p.sociability > 0.5) {
    const t = seduceTarget(m, c, realm);
    if (t) opts.push({ kind: 'seduce', target: t.id, w: c.traits.includes('lustful') ? 1.6 : 0.5 });
  }
  if (p.sociability > 0) {
    const t = befriendTarget(m, c, realm);
    if (t) opts.push({ kind: 'befriend', target: t.id, w: 0.6 + p.sociability });
  }
  if (p.ambition > 0.2) {
    const t = claimTarget(m, c, realm);
    if (t !== null) opts.push({ kind: 'claim', target: t, w: 1.2 * p.ambition });
  }
  if (p.ambition > 0.3) {
    const t = overthrowTarget(m, c, realm);
    if (t !== null) opts.push({ kind: 'overthrow', target: t, w: 0.5 + p.ambition });
  }
  if (!opts.length) return;
  const pick = rng.weighted(opts, opts.map((o) => o.w));
  if (!pick) return;
  c.scheme = { kind: pick.kind, targetId: pick.target, progress: 0, secrecy: clamp(60 + c.skills.intrigue * 2, 0, 100), startTick: world.tick };
}

// ---------------------------------------------------------------------------
// progress and resolution
// ---------------------------------------------------------------------------

function progress(m: M, c: Character): void {
  const s = c.scheme!;
  const { rng } = m;
  const realm = c.realmId !== null ? m.world.realms.get(c.realmId) : undefined;
  if (!realm || realm.destroyedTick !== null) {
    c.scheme = null;
    return;
  }
  const personal = s.kind === 'murder' || s.kind === 'seduce' || s.kind === 'befriend';
  const target = personal ? getLiving(m, s.targetId) : undefined;
  if (personal && (!target || target.realmId !== c.realmId)) {
    c.scheme = null;
    return;
  }
  if (s.kind === 'overthrow' && (s.targetId !== c.realmId || !getLiving(m, realm.rulerId))) {
    c.scheme = null;
    return;
  }
  if (s.kind === 'claim' && (!m.world.realms.has(s.targetId) || c.claims.includes(s.targetId))) {
    c.scheme = null;
    return;
  }
  const skill = c.skills.intrigue;
  let gain: number;
  switch (s.kind) {
    case 'murder':
      gain = 3 + skill * 0.35 - (target ? target.skills.intrigue * 0.12 : 0);
      break;
    case 'seduce':
      gain = 4 + skill * 0.25 + c.skills.diplomacy * 0.2 + (c.traits.includes('comely') ? 2 : 0);
      break;
    case 'befriend':
      gain = 6 + c.skills.diplomacy * 0.4;
      break;
    case 'claim':
      gain = 3 + c.skills.learning * 0.3 + skill * 0.15;
      break;
    default:
      gain = 2.2 + skill * 0.2 + c.skills.martial * 0.15;
  }
  s.progress += Math.max(1, gain);

  // discovery
  if (s.kind === 'murder' || s.kind === 'overthrow' || s.kind === 'seduce') {
    const watcher = s.kind === 'overthrow' ? getLiving(m, realm.rulerId) : target;
    const spy = realm.council.spymaster !== undefined ? getChar(m, realm.council.spymaster)?.skills.intrigue ?? 0 : 0;
    let p = 0.008 + ((watcher?.skills.intrigue ?? 5) + spy * 0.5) / 1100;
    if (watcher?.traits.includes('paranoid')) p *= 1.6;
    p *= clamp(1.4 - s.secrecy / 100, 0.3, 1.2);
    if (rng.chance(p)) {
      exposed(m, c, s, realm, target);
      return;
    }
  }
  if (s.progress >= 100) resolve(m, c, s, realm, target);
}

function resolve(m: M, c: Character, s: Scheme, realm: Realm, target: Character | undefined): void {
  const { rng } = m;
  c.scheme = null;
  switch (s.kind) {
    case 'murder': {
      if (!target) return;
      const kin = closeKin(m, c, target) || (target.dynastyId !== null && target.dynastyId === c.dynastyId);
      const ruled = target.rulerOf !== null;
      const text = `${m.api.fullName(c.id)} murders ${m.api.fullName(target.id)}${ruled ? `, ruler of ${realm.name}` : ` at the court of ${realm.name}`}.`;
      m.api.kill(target.id, 'murder', c.id);
      st(m).stats.murders++;
      c.stress = clamp(c.stress + 20, 0, 100);
      if (kin) m.api.addTrait(c.id, 'kinslayer');
      if (target.rulerOf !== null || target.role === 'heir' || kin) chronicleChar(m, text, realm, [c.id, target.id]);
      addBio(m, c.id, `Murders ${target.name}.`);
      if (rng.chance(0.3 + (kin ? 0.15 : 0))) {
        // the deed comes to light after the fact
        c.ext.exposedMurder = true;
        punish(m, c, realm, target);
      }
      return;
    }
    case 'seduce': {
      if (!target) return;
      if (bond(m, c, target, 'lover', 20)) {
        addBio(m, c.id, `Becomes the lover of ${target.name}.`);
        addBio(m, target.id, `Becomes the lover of ${c.name}.`);
        for (const [x, y] of [[c, target], [target, c]] as [Character, Character][]) {
          for (const sid of x.spouseIds) if (rng.chance(0.3)) addOpinion(m, sid, y.id, -30);
        }
        const woman = c.sex === 'f' ? c : target;
        const man = c.sex === 'f' ? target : c;
        if (woman.fertility > 0.3 && ageYears(m, woman) <= 42 && rng.chance(0.12) && m.living.size < 1500) {
          const b = createCharacter(m, {
            cultureId: woman.cultureId,
            religionId: woman.religionId,
            age: 0,
            fatherId: man.id,
            motherId: woman.id,
            dynastyId: woman.dynastyId,
            realmId: woman.realmId,
          });
          addBio(m, woman.id, `Bears ${b.name}, a child born out of wedlock.`);
        }
      } else {
        addOpinion(m, target.id, c.id, -10);
      }
      return;
    }
    case 'befriend': {
      if (!target) return;
      if (bond(m, c, target, 'friend', 25)) {
        addBio(m, c.id, `Befriends ${target.name}.`);
        addBio(m, target.id, `Befriends ${c.name}.`);
      } else {
        addOpinion(m, target.id, c.id, 15);
      }
      return;
    }
    case 'claim': {
      const tr = m.world.realms.get(s.targetId);
      if (!tr) return;
      if (!c.claims.includes(s.targetId)) c.claims.push(s.targetId);
      addBio(m, c.id, `Fabricates a claim to ${tr.name}.`);
      if (c.rulerOf !== null) m.ctx.chronicle({ category: 'politics', importance: 1, text: `${m.api.fullName(c.id)} presses a claim on ${tr.name}.`, refs: [{ type: 'character', id: c.id }, { type: 'realm', id: tr.id }] });
      return;
    }
    case 'overthrow': {
      const old = getLiving(m, realm.rulerId);
      if (!old) return;
      const power = c.skills.martial * 0.5 + c.skills.intrigue * 0.5 + (c.role === 'commander' ? 3 : 0) + (c.role === 'heir' ? 2 : 0);
      const defence = (realm.legitimacy / 100) * 8 + old.skills.martial * 0.3;
      if (rng.next() < clamp(0.45 + (power - defence) / 25, 0.15, 0.85)) {
        const text = `${m.api.fullName(c.id)} overthrows ${m.api.fullName(old.id)} and seizes the throne of ${realm.name}.`;
        st(m).stats.coups++;
        m.ctx.api.politics.setRuler(realm.id, c.id, 'coup');
        addBio(m, c.id, `Seizes the throne of ${realm.name}.`);
        addBio(m, old.id, `Is overthrown by ${c.name}.`);
        if (old.deathTick === null) {
          if (rng.chance(0.5)) m.api.kill(old.id, 'murder', c.id);
          else {
            old.ext.household = true;
            if (old.rulerOf !== null) old.rulerOf = null;
            m.api.moveToRealm(old.id, null);
          }
        }
        setRoleSoft(c, 'courtier');
        chronicleChar(m, text, realm, [c.id, old.id]);
      } else {
        addBio(m, c.id, `Fails in a plot against ${old.name}.`);
        punish(m, c, realm, old);
      }
      return;
    }
    default:
      return;
  }
}

function exposed(m: M, c: Character, s: Scheme, realm: Realm, target: Character | undefined): void {
  c.scheme = null;
  c.stress = clamp(c.stress + 15, 0, 100);
  const victim = target ?? getLiving(m, realm.rulerId);
  if (s.kind === 'seduce') {
    if (target) {
      for (const [x, y] of [[c, target], [target, c]] as [Character, Character][]) for (const sid of x.spouseIds) addOpinion(m, sid, y.id, -25);
      addOpinion(m, target.id, c.id, -12);
    }
    return;
  }
  if (!victim) return;
  addBio(m, victim.id, `Uncovers a plot by ${c.name}.`);
  addOpinion(m, victim.id, c.id, -60);
  bond(m, victim, c, 'nemesis', -25);
  for (const kid of [...victim.childIds, ...victim.spouseIds]) if (kid !== c.id) addOpinion(m, kid, c.id, -35);
  punish(m, c, realm, victim);
}

/** The ruler (or victim) decides what to do with a discovered plotter. */
function punish(m: M, c: Character, realm: Realm, victim: Character): void {
  const { rng } = m;
  const ruler = getLiving(m, realm.rulerId);
  if (c.deathTick !== null) return;
  if (!ruler || ruler.id === c.id) return;
  const p = personalityOf(m, ruler);
  const grave = victim.rulerOf !== null || victim.role === 'heir' || ruler.spouseIds.includes(victim.id) || ruler.childIds.includes(victim.id) || victim.id === ruler.id;
  const pExec = clamp((grave ? 0.55 : 0.2) - p.compassion * 0.3 + (ruler.traits.includes('sadistic') ? 0.2 : 0), 0.03, 0.9);
  if (rng.chance(pExec)) {
    const text = `${m.api.fullName(ruler.id)} has ${m.api.fullName(c.id)} executed for treachery.`;
    addBio(m, ruler.id, `Executes ${c.name} for treachery.`);
    if (grave) chronicleChar(m, text, realm, [ruler.id, c.id]);
    m.api.kill(c.id, 'execution', ruler.id);
    if (p.compassion < -0.3) ruler.prestige -= 5;
  } else if (rng.chance(0.5)) {
    addBio(m, c.id, `Is banished from the court of ${realm.name}.`);
    m.api.moveToRealm(c.id, null);
  } else {
    addBio(m, c.id, 'Is forgiven, but never trusted again.');
    addOpinion(m, ruler.id, c.id, -40);
  }
}
