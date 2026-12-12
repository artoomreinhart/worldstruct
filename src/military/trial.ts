import { MAX_ERA } from '../core/constants';
import { BANNERS, TRIAL_LIMITS, type TrialSettings } from '../core/trial';
import type { Ctx } from '../core/api';
import { buildHash, createMil } from './mil';
import { startFieldBattle, tacticalTick } from './tactical';

/** Run the campaign battle rules on a separate world. No economy, politics, or additional
 * armies can intervene. We use the normal step events so every frame is reviewable. */
export function prepareBattleTrial(ctx: Ctx, settings: TrialSettings) {
  const w = ctx.world, x = w.width / 2, y = w.height_ / 2;
  const homes = settings.armies.map((force, side) => {
    // Casualties are also deducted from the home town by campaign rules. Keep the
    // population well above each army so losing a town cannot abort a trial mid-step.
    const home = ctx.spawnTribe(x + (side ? 21 : -21), y, { pop: TRIAL_LIMITS.max * 3 });
    if (!home) throw new Error('Could not place the home towns.');
    const realm = w.realms.get(home.realmId)!;
    realm.name = BANNERS[side].name;
    realm.color = BANNERS[side].color;
    const era = Math.max(0, Math.min(MAX_ERA, Math.floor(force.era)));
    if (era) ctx.api.culture.advanceToEra(realm.cultureId, era);
    return home;
  });
  ctx.events.emit('worldReady', {});
  const war = ctx.api.military.declareWar(homes[0].realmId, homes[1].realmId,
    { kind: 'conquest', targetSettlementIds: [homes[1].id], claimantId: null });
  if (!war) throw new Error('Could not start the encounter.');
  const armies = homes.map((home, side) => {
    const soldiers = Math.min(TRIAL_LIMITS.max, Math.max(TRIAL_LIMITS.min, Math.round(settings.armies[side].size)));
    const army = ctx.api.military.spawnArmy({
      realmId: home.realmId, homeSettlementId: home.id, warId: war.id, soldiers,
      x: x + (side ? 1 : -1), y,
    });
    if (!side) army.state = 'marching';
    return army;
  });
  const mil = createMil(ctx);
  buildHash(mil);
  const battle = startFieldBattle(mil, armies[0], armies[1], war);
  if (!battle) throw new Error('Could not deploy the two sides.');
  return {
    battle,
    run() {
      for (let day = 0; day < 30 && battle.endTick === null; day++) {
        w.tick++;
        buildHash(mil);
        tacticalTick(mil);
      }
      if (battle.endTick === null) throw new Error('Battle did not reach an outcome.');
    },
  };
}
