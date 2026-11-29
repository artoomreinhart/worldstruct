// Plague: outbreaks, mortality, spread along trade links and proximity, burn-out and immunity.

import { clamp, years } from '../core/util';
import type { Id, Settlement } from '../core/types';
import { plagueEra } from './eras';
import { applyPopLoss } from './lifecycle';
import type { Soc } from './state';

const PLAGUE_A = ['Grey', 'Red', 'Black', 'Weeping', 'Pale', 'Burning', 'Yellow', 'Crimson', 'Sweating', 'Silent'];
const PLAGUE_B = ['Fever', 'Pox', 'Death', 'Cough', 'Blight', 'Wasting', 'Sickness', 'Plague', 'Rot', 'Chills'];

export const isImmune = (s: Settlement, tick: number): boolean => (s.ext.immuneUntil ?? 0) > tick;

/** Contagion classes of a strain: most outbreaks stay local, a few become epidemics, very rarely a pandemic. */
const LOCAL_CONTAGION = 0.3;
const EPIDEMIC_CONTAGION = 1.0;
const PANDEMIC_CONTAGION = 2.2;
/** A great pestilence is chronicled at most once per this many years. */
const GREAT_COOLDOWN_YEARS = 120;

function pickContagion(S: Soc): number {
  const roll = S.ctx.rng.next();
  return roll < 0.025 ? PANDEMIC_CONTAGION : roll < 0.12 ? EPIDEMIC_CONTAGION : LOCAL_CONTAGION;
}

function infect(S: Soc, s: Settlement, name: string, severity: number, durationYears: number, contagion: number): void {
  const { world: w, ctx } = S;
  s.plague = { name, severity: clamp(severity, 0.03, 1), untilTick: w.tick + years(durationYears) };
  s.ext.plagueC = contagion;
  ctx.events.emit('effect', { kind: 'plague', x: s.x, y: s.y, radius: 3 });
  const realm = w.realms.get(s.realmId);
  const important = s.tier >= 3 || (realm && realm.capitalId === s.id && s.tier >= 2);
  const log = S.ext.plagueLog;
  if (important && (log[name] ?? 0) < 2) {
    log[name] = (log[name] ?? 0) + 1;
    ctx.chronicle({
      category: 'disaster',
      importance: s.tier >= 3 ? 2 : 1,
      text: `The ${name} strikes ${s.name}.`,
      x: s.x,
      y: s.y,
      refs: [{ type: 'settlement', id: s.id }],
    });
  }
}

/** API entry: start (or intensify) an epidemic regardless of immunity. */
export function startPlague(S: Soc, id: Id, virulence: number): void {
  const { world: w, ctx } = S;
  const s = w.settlements.get(id);
  if (!s) return;
  const sev = clamp(virulence, 0.05, 1);
  if (s.plague) {
    s.plague.severity = Math.max(s.plague.severity, sev);
    s.plague.untilTick = Math.max(s.plague.untilTick, w.tick + years(1));
    return;
  }
  const name = `${ctx.rng.pick(PLAGUE_A)} ${ctx.rng.pick(PLAGUE_B)}`;
  // the player's plague is always a proper epidemic; its reach scales with the virulence asked for
  infect(S, s, name, sev, ctx.rng.range(1, 3), sev >= 0.8 ? PANDEMIC_CONTAGION : EPIDEMIC_CONTAGION);
}

/** Per-settlement monthly plague processing (call once a month). May destroy the settlement. */
export function plagueMonthly(S: Soc, s: Settlement, healthMod: number, era = 0): void {
  const { world: w, ctx } = S;
  const { rng } = ctx;
  const p = s.plague;
  if (!p) {
    // natural outbreaks in dense places
    if (s.pop >= 700 && !isImmune(s, w.tick)) {
      const chance =
        plagueEra(era) * 0.00011 * Math.pow(s.pop / 1000, 0.7) * (1 + s.tradeLinks.length * 0.25) * (1 + s.devastation / 50) * clamp(1 - healthMod, 0.3, 1.7);
      if (rng.chance(chance)) {
        const contagion = pickContagion(S);
        const name = `${rng.pick(PLAGUE_A)} ${rng.pick(PLAGUE_B)}`;
        const sev = contagion === LOCAL_CONTAGION ? rng.range(0.2, 0.55) : rng.range(0.35, 0.75);
        const dur = contagion === LOCAL_CONTAGION ? rng.range(0.4, 1.1) : rng.range(1, 2.5);
        infect(S, s, name, sev, dur, contagion);
      }
    }
    return;
  }
  if (w.tick >= p.untilTick) {
    s.plague = null;
    s.ext.immuneUntil = w.tick + years(rng.range(8, 15));
    return;
  }
  // mortality
  // later medicine saves many of the sick even when a plague does break out
  const mult = clamp(1 - healthMod, 0.4, 1.6) * (1 + 0.1 * s.tier) * (0.4 + 0.6 * plagueEra(era));
  const deaths = Math.min(s.pop * 0.05, s.pop * p.severity * 0.025 * mult);
  const rounded = Math.floor(deaths) + (rng.chance(deaths - Math.floor(deaths)) ? 1 : 0);
  // spread (local strains die out quickly, epidemics and pandemics travel far)
  const c: number = s.ext.plagueC ?? EPIDEMIC_CONTAGION;
  const spreadDur = (): number => (c <= LOCAL_CONTAGION ? rng.range(0.4, 1) : rng.range(0.8, 2));
  for (const oid of s.tradeLinks) {
    const o = w.settlements.get(oid);
    if (!o || o.plague || isImmune(o, w.tick)) continue;
    if (rng.chance(p.severity * 0.16 * c)) infect(S, o, p.name, p.severity * rng.range(0.7, 1), spreadDur(), c);
  }
  for (const o of S.nearSettlements(s.x, s.y, 8)) {
    if (o === s || o.plague || isImmune(o, w.tick)) continue;
    if (rng.chance(p.severity * 0.05 * c)) infect(S, o, p.name, p.severity * rng.range(0.6, 0.95), spreadDur(), c);
  }
  if (rounded > 0) applyPopLoss(S, s.id, rounded, 'plague');
}

/** Global monthly check for the "great pestilence" chronicle: a genuine world event, at most once a century or two. */
export function checkGreatPestilence(S: Soc): void {
  const { world: w, ctx } = S;
  if (w.tick - S.ext.lastGreatPlague <= years(GREAT_COOLDOWN_YEARS)) return;
  const total = w.settlements.size;
  const need = Math.max(10, Math.ceil(total * 0.2));
  let infected = 0;
  const byName = new Map<string, number>();
  for (const s of w.settlements.values()) {
    if (!s.plague) continue;
    infected++;
    byName.set(s.plague.name, (byName.get(s.plague.name) ?? 0) + 1);
  }
  if (infected < need) return;
  let name = '';
  let best = 0;
  for (const [n, k] of byName) {
    if (k > best) {
      best = k;
      name = n;
    }
  }
  if (best < need * 0.8) return;
  S.ext.lastGreatPlague = w.tick;
  ctx.chronicle({
    category: 'disaster',
    importance: 3,
    text: `A great pestilence, the ${name}, sweeps across the land.`,
  });
}
