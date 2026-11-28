// Religion module: procedural faiths, tenets and doctrines, conversion, missionaries, holy sites,
// heads of faith, fervor, schisms and the faiths' attitude to the player-god.
//
// Layout: data.ts (tenet/kind catalogue, modifier maths) · gen.ts (faith generation) · runtime.ts
// (caches, hostility) · ops.ts (conversion, schism, holy sites…) · missions.ts (missionary and pilgrim
// units) · sim.ts (the systems and event reactions).

import type { Ctx, ReligionApi } from '../core/api';
import { kindInfo, tenetInfo } from './data';
import {
  addDivineFavor,
  convertCharacter,
  convertSettlement,
  createReligion,
  refreshStats,
  schism,
} from './ops';
import { Rt } from './runtime';
import {
  dailyReligion,
  monthlyReligion,
  onCharacterDied,
  onSettlementDestroyed,
  onSettlementFounded,
  onWarEnded,
  yearlyReligion,
} from './sim';
import { addHolySite } from './ops';
import { dist } from '../core/grid';

export function install(ctx: Ctx): void {
  const rt = new Rt(ctx);

  const api: ReligionApi = {
    createReligion: (opts) => createReligion(rt, opts),
    hostility: (a, b) => rt.hostility(a, b),
    canHolyWar: (a, b) => rt.canHolyWar(a, b),
    modifier: (id, key) => rt.modifier(id, key),
    convertSettlement: (sid, rid, fraction) => convertSettlement(rt, sid, rid, fraction),
    convertCharacter: (cid, rid) => convertCharacter(rt, cid, rid),
    schism: (parentId, settlementId, founderId) => schism(rt, parentId, settlementId, founderId),
    addDivineFavor: (rid, delta) => addDivineFavor(rt, rid, delta),
    tenetInfo,
    kindInfo,
  };
  ctx.api.religion = api;

  ctx.addSystem({
    id: 'religion',
    daily: () => dailyReligion(rt),
    monthly: () => monthlyReligion(rt),
    yearly: () => yearlyReligion(rt),
  });

  ctx.events.on('worldReady', () => {
    rt.rebuild();
    refreshStats(rt);
    // reconcile persistent unit list with the units that actually exist
    const st = rt.state();
    st.unitIds = Array.from(ctx.world.units.values())
      .filter((u) => u.ownerModule === 'religion')
      .map((u) => u.id);
    // faiths created before their first settlement existed get their origin holy site now
    for (const r of ctx.world.religions.values()) {
      if (r.extinctTick !== null) continue;
      r.holySites = r.holySites.filter((id) => ctx.world.settlements.has(id));
      if (r.holySites.length > 0 || r.followers <= 0) continue;
      let best = null as import('../core/types').Settlement | null;
      let bd = Infinity;
      for (const s of rt.stats.get(r.id)?.sites ?? []) {
        const d = dist(s.x, s.y, r.originX, r.originY);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      if (best) addHolySite(rt, r, best, '', 1);
    }
  });
  ctx.events.on('religionCreated', () => rt.invalidate());
  ctx.events.on('settlementFounded', (e) => onSettlementFounded(rt, e.settlementId));
  ctx.events.on('settlementDestroyed', (e) => onSettlementDestroyed(rt, e.settlementId));
  ctx.events.on('characterDied', (e) => onCharacterDied(rt, e.characterId));
  ctx.events.on('warEnded', (e) => onWarEnded(rt, e.warId, e.result));
}
