// DEV ONLY: a synthetic tactical battle for screenshots and UI work while the real sim is being written.
//   ?fakebattle=1 (or =war to also invent a war between the realms)   inject a Battle into world.battles (two real realms, ~8 regiments a side, volleys) and
//                   animate it; every field is a pure function of the elapsed seconds `t`
//   &watch=1        enter watch mode on it (main page only)
//   &bt=<seconds>   start the animation at t seconds (fast-forward): 0-6 deploy, 6-18 skirmish, 18-42 clash,
//                   42-52 rout, 52+ over (winner decided), deleted at ~80
// Used by the main page (ui/index.ts) and by the panels dev harness (dev/panels.html).

import { BATTLE_STEPS_PER_DAY } from '../../core/constants';
import type { Ctx } from '../../core/api';
import type { Battle, Id, Realm, Regiment, RegimentKind, RegimentState } from '../../core/types';
import type { UiShell } from '../contract';

export interface FakeBattle {
  id: Id;
  update(dt: number): void;
}

const FAKE_ID = 900001;
const T_SKIRMISH = 6;
const T_CLASH = 18;
const T_ROUT = 42;
const T_OVER = 52;
const T_GONE = 82;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

interface Slot {
  kind: RegimentKind;
  lat: number;
  back: number;
  men: number;
  frontage: number;
}
const SLOTS: Slot[] = [
  { kind: 'guard', lat: 0, back: 0, men: 90, frontage: 2.2 },
  { kind: 'infantry', lat: -3.2, back: 0, men: 220, frontage: 2.8 },
  { kind: 'infantry', lat: 3.2, back: 0, men: 220, frontage: 2.8 },
  { kind: 'spearmen', lat: 0, back: 2.4, men: 180, frontage: 2.6 },
  { kind: 'archers', lat: -2.2, back: 4.2, men: 130, frontage: 2.4 },
  { kind: 'archers', lat: 2.2, back: 4.2, men: 130, frontage: 2.4 },
  { kind: 'skirmishers', lat: 0, back: -3.2, men: 80, frontage: 2.6 },
  { kind: 'cavalry', lat: 8, back: 1, men: 110, frontage: 2.4 },
];
const KIND_WORD: Record<RegimentKind, string> = {
  infantry: 'Infantry',
  spearmen: 'Spears',
  archers: 'Archers',
  skirmishers: 'Skirmishers',
  cavalry: 'Horse',
  horse_archers: 'Horse Archers',
  guard: 'Household Guard',
};
const ORD = ['1st', '2nd', '3rd', '4th', '5th'];

function pickRealms(ctx: Ctx): { a: Realm; b: Realm; warId: Id | null; ax: number; ay: number; bx: number; by: number } | null {
  const w = ctx.world;
  const alive = (r: Realm | undefined): r is Realm => !!r && r.destroyedTick === null && r.settlementIds.some((s) => w.settlements.has(s));
  const near = (ra: Realm, rb: Realm): { d: number; ax: number; ay: number; bx: number; by: number } | null => {
    let best: { d: number; ax: number; ay: number; bx: number; by: number } | null = null;
    for (const sa of ra.settlementIds) {
      const A = w.settlements.get(sa);
      if (!A) continue;
      for (const sb of rb.settlementIds) {
        const B = w.settlements.get(sb);
        if (!B) continue;
        const d = Math.hypot(A.x - B.x, A.y - B.y);
        if (!best || d < best.d) best = { d, ax: A.x, ay: A.y, bx: B.x, by: B.y };
      }
    }
    return best;
  };
  for (const war of w.wars.values()) {
    if (war.endTick !== null) continue;
    const a = w.realms.get(war.attackerId);
    const b = w.realms.get(war.defenderId);
    if (alive(a) && alive(b)) {
      const n = near(a, b);
      if (n) return { a, b, warId: war.id, ...n };
    }
  }
  // no live war: the closest pair among the biggest realms
  const big = [...w.realms.values()].filter((r) => alive(r) && r.liegeId === null).sort((p, q) => q.settlementIds.length - p.settlementIds.length).slice(0, 8);
  let best: { a: Realm; b: Realm; d: number; ax: number; ay: number; bx: number; by: number } | null = null;
  for (let i = 0; i < big.length; i++)
    for (let j = i + 1; j < big.length; j++) {
      const n = near(big[i], big[j]);
      if (n && (!best || n.d < best.d)) best = { a: big[i], b: big[j], ...n };
    }
  if (best) return { a: best.a, b: best.b, warId: null, ax: best.ax, ay: best.ay, bx: best.bx, by: best.by };
  return null;
}

export function installFakeBattle(ctx: Ctx, shell: Pick<UiShell, 'watchBattle'>): FakeBattle | null {
  const q = new URLSearchParams(location.search);
  if (!q.get('fakebattle')) return null;
  const w = ctx.world;
  const pick = pickRealms(ctx);
  if (!pick) {
    console.warn('[fakebattle] no two realms to fight');
    return null;
  }
  const { a, b: rb } = pick;
  // the field lies between the two nearest settlements, nearer to the defender
  const dx = pick.bx - pick.ax;
  const dy = pick.by - pick.ay;
  const len = Math.max(1, Math.hypot(dx, dy));
  const theta = Math.atan2(dy, dx);
  const cx = Math.max(10, Math.min(w.width - 10, pick.bx - (dx / len) * Math.min(5, len / 2)));
  const cy = Math.max(10, Math.min(w.height_ - 10, pick.by - (dy / len) * Math.min(5, len / 2)));
  const near = [...w.settlements.values()].sort((p, q2) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q2.x - cx, q2.y - cy))[0];
  const place = near?.name ?? 'the Field';

  const id = FAKE_ID;
  const regiments: Regiment[] = [];
  let rid = 910000;
  for (const side of [0, 1] as const) {
    const realm = side === 0 ? a : rb;
    const count: Record<string, number> = {};
    SLOTS.forEach((slot, i) => {
      const kind: RegimentKind = side === 1 && slot.kind === 'cavalry' ? 'horse_archers' : slot.kind;
      count[kind] = (count[kind] ?? 0) + 1;
      const scale = side === 0 ? 1.15 : 0.95;
      const men = Math.round(slot.men * scale);
      regiments.push({
        id: rid++,
        armyId: -1,
        realmId: realm.id,
        side,
        kind,
        name: `${ORD[count[kind] - 1] ?? count[kind] + 'th'} ${realm.name} ${KIND_WORD[kind]}`,
        men,
        startMen: men,
        morale: 85,
        fatigue: 0,
        x: cx,
        y: cy,
        facing: side === 0 ? theta : theta + Math.PI,
        frontage: slot.frontage,
        state: 'deploying',
        targetId: null,
        hasGeneral: i === 0,
        kills: 0,
      });
    });
  }
  const startA = regiments.filter((r) => r.side === 0).reduce((s, r) => s + r.startMen, 0);
  const startB = regiments.filter((r) => r.side === 1).reduce((s, r) => s + r.startMen, 0);
  const battle: Battle = {
    id,
    name: `Battle of ${place}`,
    warId: pick.warId,
    kind: 'field',
    settlementId: null,
    x: cx,
    y: cy,
    radius: 13,
    startTick: w.tick,
    endTick: null,
    step: 0,
    phase: 'deploy',
    sides: [
      { realmId: a.id, armyIds: [], leaderId: a.rulerId, startMen: startA, losses: 0 },
      { realmId: rb.id, armyIds: [], leaderId: rb.rulerId, startMen: startB, losses: 0 },
    ],
    regiments,
    volleys: [],
    winner: null,
  };
  w.battles.set(id, battle);
  // fakebattle=war: also invent a war between the two realms so the war inspector / ledger badge can be seen
  if (q.get('fakebattle') === 'war' && battle.warId === null) {
    battle.warId = 900002;
    w.wars.set(900002, {
      id: 900002,
      name: `The ${a.name}-${rb.name} War`,
      startTick: w.tick - 40,
      endTick: null,
      attackerId: a.id,
      defenderId: rb.id,
      attackers: [a.id],
      defenders: [rb.id],
      cb: { kind: 'conquest', targetSettlementIds: [], claimantId: null },
      warScore: 12,
      battles: [],
      attackerCasualties: 0,
      defenderCasualties: 0,
      result: null,
    });
  }

  let t = Math.max(0, Number(q.get('bt')) || 0);
  let ended = false;
  let lastVolley = -1;
  const ax = Math.cos(theta);
  const ay = Math.sin(theta);
  const px = -ay;
  const py = ax;

  function apply(): void {
    // distance of each side's front line from the centre, along the axis
    const D = t < T_SKIRMISH ? lerp(11, 9, t / T_SKIRMISH) : t < T_CLASH ? lerp(9, 4.5, smooth((t - T_SKIRMISH) / (T_CLASH - T_SKIRMISH))) : lerp(4.5, 0.9, smooth((t - T_CLASH) / 5));
    const phase: Battle['phase'] = t < T_SKIRMISH ? 'deploy' : t < T_CLASH ? 'skirmish' : t < T_ROUT ? 'clash' : t < T_OVER ? 'rout' : 'over';
    // This fixture is advanced here and has no tactical store. A world tick can
    // otherwise flag it as an orphan and immediately display a spurious draw.
    if (!ended) battle.endTick = null;
    battle.phase = phase;
    battle.step = Math.floor(t * BATTLE_STEPS_PER_DAY);
    const dmg = smooth((t - 12) / 40);
    const routP = smooth((t - T_ROUT) / 10);
    let lossA = 0;
    let lossB = 0;
    regiments.forEach((r, k) => {
      const slotIx = k % SLOTS.length;
      const slot = SLOTS[slotIx];
      const sgn = r.side === 0 ? -1 : 1;
      const loser = r.side === 1;
      const wob = Math.sin(t * 1.7 + k) * 0.12;
      let back = slot.back;
      let lat = slot.lat * (r.side === 0 ? 1 : -1);
      if (slot.kind === 'skirmishers') back = t < T_CLASH ? slot.back + (t > T_SKIRMISH ? 1.2 : 0) : lerp(slot.back, 3.5, smooth((t - T_CLASH) / 4));
      if (slot.kind === 'cavalry') {
        // wings, then a charge into the flank
        const ch = smooth((t - 22) / 6);
        lat = lerp(lat, lat * 0.35, ch);
        back = lerp(slot.back, -1.6, ch);
      }
      // routers flee to their rear, the victors push forward
      let along = D + back;
      if (loser && t >= T_ROUT) along += routP * (8 + slotIx * 0.5);
      if (!loser && t >= T_ROUT) along = Math.max(0.4, along - routP * 3.5);
      r.x = cx + ax * sgn * along + px * lat + Math.cos(t * 0.9 + k) * 0.08 + wob * px;
      r.y = cy + ay * sgn * along + py * lat + Math.sin(t * 0.9 + k) * 0.08 + wob * py;
      const fleeing = loser && t >= T_ROUT + (slotIx % 4) * 1.2;
      r.facing = (r.side === 0 ? theta : theta + Math.PI) + (fleeing ? Math.PI : 0);
      // strength and morale
      const frac = loser ? 1 - 0.78 * dmg * (0.75 + (slotIx % 3) * 0.18) : 1 - 0.32 * dmg * (0.7 + (slotIx % 4) * 0.15);
      r.men = Math.max(0, Math.round(r.startMen * Math.max(0.02, frac)));
      r.morale = Math.max(2, Math.round(loser ? lerp(88, 12, smooth((t - 14) / 34)) - (slotIx % 3) * 4 : lerp(88, 66, dmg)));
      r.fatigue = Math.round(clamp01((t - 8) / 40) * 70);
      r.kills = Math.round((1 - frac) * r.startMen * 0.8);
      // state
      let st: RegimentState = 'holding';
      const ranged = slot.kind === 'archers' || slot.kind === 'skirmishers';
      if (t < T_SKIRMISH) st = 'deploying';
      else if (t < T_CLASH) st = ranged ? 'shooting' : 'advancing';
      else if (fleeing) st = loser && t >= T_OVER + 5 && frac < 0.55 ? 'gone' : 'routing';
      else if (!loser && t >= T_ROUT) st = ranged ? 'holding' : 'pursuing';
      else if (ranged) st = t < 30 ? 'shooting' : 'melee';
      else if (slot.kind === 'cavalry') st = t < 22 ? 'holding' : t < 24 ? 'charging' : 'melee';
      else st = 'melee';
      r.state = st;
      if (st === 'gone') r.men = 0;
      if (loser) lossB += r.startMen - r.men;
      else lossA += r.startMen - r.men;
      r.targetId = st === 'melee' || st === 'shooting' || st === 'charging' ? (regiments[(k + SLOTS.length) % regiments.length]?.id ?? null) : null;
    });
    battle.sides[0].losses = lossA;
    battle.sides[1].losses = lossB;
    // volleys: a few arcs a second while the archers shoot
    if (phase === 'skirmish' || (phase === 'clash' && t < 30)) {
      const slot = Math.floor(t * 2);
      if (slot !== lastVolley) {
        lastVolley = slot;
        const shooters = regiments.filter((r) => r.state === 'shooting' && r.men > 0);
        const foes = regiments.filter((r) => r.men > 0 && r.state !== 'gone');
        if (shooters.length && foes.length) {
          const s = shooters[slot % shooters.length];
          const f = foes.filter((r) => r.side !== s.side);
          const tgt = f[(slot * 7) % Math.max(1, f.length)];
          if (tgt) {
            battle.volleys.push({ fromX: s.x, fromY: s.y, toX: tgt.x, toY: tgt.y, step: battle.step, count: Math.max(8, Math.round(s.men / 6)) });
            if (battle.volleys.length > 16) battle.volleys.shift();
          }
        }
      }
    }
    // day counter follows the animation clock (1 fake day per ~3 s)
    if (!ended) battle.startTick = w.tick - Math.floor(t / 3);
    if (t >= T_OVER && !ended) {
      ended = true;
      battle.winner = 0;
      battle.endTick = w.tick;
      ctx.events.emit('battleEnded', { battleId: id, winnerRealmId: a.id, loserRealmId: rb.id });
    }
  }

  apply();
  ctx.events.emit('battleStarted', { battleId: id, x: cx, y: cy });
  if (q.get('watch')) setTimeout(() => shell.watchBattle?.(id), 50);

  return {
    id,
    update(dt) {
      t += dt;
      if (t > T_GONE) {
        w.battles.delete(id);
        if (battle.warId === 900002) w.wars.delete(900002);
        return;
      }
      if (!w.battles.has(id)) w.battles.set(id, battle); // the real sim may have swept it away
      apply();
    },
  };
}
