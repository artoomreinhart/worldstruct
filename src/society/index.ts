// Society module: settlements, population, economy, structures, territory, roads, trade, plague, migration.

import type { Ctx, SocietyApi } from '../core/api';
import { Structure, STRUCTURE_NAMES } from '../core/constants';
import { isWater, markAllDirty } from '../core/grid';
import { addMod, clamp, dominant, years } from '../core/util';
import type { Settlement } from '../core/types';
import { monthlySettlement } from './economy';
import { developmentEra } from './eras';
import {
  applyPopLoss,
  damageArea,
  destroySettlement,
  foundSettlement,
  nearestSettlement,
  settlementAt,
} from './lifecycle';
import { checkGreatPestilence, startPlague } from './plague';
import { Soc } from './state';
import { buildStructure } from './structures';
import { processRoadJob } from './trade';
import { stepUnits } from './units';

/** Unrest/devastation consequences of changing hands: [unrest points, years they last]. */
const TRANSFER_UNREST: Record<string, [number, number]> = {
  conquest: [16, 4],
  cession: [6, 2],
  inheritance: [2, 2],
  revolt: [4, 1],
  independence: [3, 1],
  partition: [3, 1],
  divine: [0, 0],
};

export function install(ctx: Ctx): void {
  const S = new Soc(ctx);
  const { world, events } = ctx;

  const api: SocietyApi = {
    foundSettlement: (opts) => foundSettlement(S, opts),
    destroySettlement: (id, cause) => destroySettlement(S, id, cause),
    applyPopLoss: (id, amount, cause) => applyPopLoss(S, id, amount, cause),
    damageArea: (x, y, radius, severity, cause) => damageArea(S, x, y, radius, severity, cause),
    startPlague: (id, virulence) => startPlague(S, id, virulence),
    settlementAt: (x, y) => settlementAt(S, x, y),
    nearestSettlement: (x, y, maxDist) => nearestSettlement(S, x, y, maxDist),
    build: (id, structure, level = 0) => {
      const s = world.settlements.get(id);
      return s ? buildStructure(S, s, structure, level, true) : -1;
    },
    placeScenery(layers) {
      const n = world.width * world.height_;
      for (let i = 0; i < n; i++) {
        if (isWater(world, i)) continue;
        const st = layers.structure?.[i] ?? 0;
        if (st > 0 && st < STRUCTURE_NAMES.length) {
          world.structure[i] = st;
          world.structureVariant[i] = Math.min(3, layers.structureVariant?.[i] ?? 0);
        }
        const rd = layers.road?.[i] ?? 0;
        if (rd > 0) world.road[i] = Math.min(2, rd);
      }
      markAllDirty(world);
    },
  };
  ctx.api.society = api;

  ctx.addSystem({
    id: 'society',
    daily(w) {
      S.ensureIndex();
      stepUnits(S);
      processRoadJob(S);
      const tick = w.tick;
      for (const s of w.settlements.values()) {
        if ((tick + s.id) % 30 === 0) monthlySettlement(S, s);
      }
    },
    monthly() {
      checkGreatPestilence(S);
    },
  });

  events.on('worldReady', () => S.rebuild());

  // a world that begins in a later age begins built and provisioned like one (later advances must be earned)
  events.on('cultureEraAdvanced', ({ cultureId, era }) => {
    if (world.tick !== 0) return;
    for (const s of world.settlements.values()) {
      if (dominant(s.cultures) !== cultureId) continue;
      s.development = Math.max(s.development, developmentEra(era));
      s.wealth += era * 60;
    }
  });

  events.on('settlementTransferred', ({ settlementId, reason }) => {
    const s = world.settlements.get(settlementId);
    if (!s) return;
    const [amount, yrs] = TRANSFER_UNREST[reason] ?? [4, 1];
    if (amount > 0) {
      addMod(s.mods, {
        id: 'recent_transfer',
        label: 'Recently changed rulers',
        untilTick: world.tick + years(yrs),
        effects: { unrest: amount },
      });
      s.unrest = clamp(s.unrest + amount * 0.6, 0, 100);
    }
    if (reason === 'conquest') {
      s.devastation = clamp(s.devastation + 8, 0, 100);
      s.ext.sackedTick = world.tick;
    }
  });

  events.on('characterDied', ({ characterId }) => {
    const c = world.characters.get(characterId);
    if (!c || (c.rulerOf === null && c.role !== 'ruler')) return;
    const realm = world.realms.get(c.rulerOf ?? c.realmId ?? -1);
    if (!realm) return;
    const capital: Settlement | undefined = world.settlements.get(realm.capitalId);
    if (!capital || capital.buildings[Structure.Tomb] >= 3) return;
    buildStructure(S, capital, Structure.Tomb, clamp(capital.tier - 1, 0, 3));
  });
}
