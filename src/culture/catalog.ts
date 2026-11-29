// Catalogues: ethos, traditions, innovations and eras with their ModKey effects.

import { ERA_NAMES } from '../core/constants';
import type { InfoEntry, ModKey } from '../core/api';
import type { CultureValues, Ethos } from '../core/types';

export type Fx = Partial<Record<ModKey, number>>;
export type ValKey = keyof CultureValues;

export interface EthosDef extends InfoEntry {
  fx: Fx;
  values: Partial<CultureValues>;
  /** origin-environment tags that make the ethos likelier (multiplier) */
  env: Record<string, number>;
}

export interface TraditionDef extends InfoEntry {
  fx: Fx;
  ethos?: Ethos[];
  env?: string[];
  vals?: Partial<Record<ValKey, number>>;
  /** fit to recent history: war / trade / city exposure weights */
  hist?: Partial<Record<'war' | 'trade' | 'city', number>>;
  minEra?: number;
}

export interface InnovationDef extends InfoEntry {
  era: number;
  fx: Fx;
  req?: string[];
  aff?: Ethos[];
  env?: string[];
}

export { ERA_NAMES };

export const ETHOS: Record<Ethos, EthosDef> = {
  warlike: {
    id: 'warlike', name: 'Warlike', icon: '⚔️', desc: 'Glory is won on the battlefield; the young are raised to fight.',
    fx: { armyQuality: 0.1, armyMorale: 0.1, warDesire: 0.2, manpower: 0.1, expansionDesire: 0.1, techSpeed: -0.04, tradeIncome: -0.05 },
    values: { militarism: 0.6, hierarchy: 0.3, xenophobia: 0.25, mercantilism: -0.2 },
    env: { mountain: 2, steppe: 1.4, cold: 1.2 },
  },
  spiritual: {
    id: 'spiritual', name: 'Spiritual', icon: '🕯️', desc: 'The sacred suffuses daily life; priests and omens guide every decision.',
    fx: { piety: 0.15, fervor: 0.15, conversionPower: 0.1, stability: 0.05, legitimacy: 0.05, techSpeed: -0.05 },
    values: { piety: 0.65, tradition: 0.3, collectivism: 0.2 },
    env: { jungle: 2, desert: 1.5, river: 1.3 },
  },
  mercantile: {
    id: 'mercantile', name: 'Mercantile', icon: '💰', desc: 'Profit is virtue; bargains and caravans make a people rich.',
    fx: { tradeIncome: 0.2, taxIncome: 0.1, assimilationPower: 0.05, warDesire: -0.1, prestige: 0.03 },
    values: { mercantilism: 0.65, xenophobia: -0.3, militarism: -0.2, collectivism: -0.2 },
    env: { coast: 2, river: 1.6, desert: 1.1 },
  },
  communal: {
    id: 'communal', name: 'Communal', icon: '🌾', desc: 'The clan comes first; fields, feasts and burdens are shared.',
    fx: { popGrowth: 0.08, stability: 0.1, unrest: -0.3, assimilationPower: 0.1, fertility: 0.05, manpower: 0.05 },
    values: { collectivism: 0.65, hierarchy: -0.3, tradition: 0.2 },
    env: { forest: 1.6, jungle: 1.4, fertile: 1.6 },
  },
  scholarly: {
    id: 'scholarly', name: 'Scholarly', icon: '📜', desc: 'Curiosity and record-keeping are prized above all.',
    fx: { techSpeed: 0.2, buildSpeed: 0.05, taxIncome: 0.05, piety: -0.05, armyMorale: -0.03 },
    values: { tradition: -0.4, piety: -0.1, militarism: -0.25, hierarchy: 0.2 },
    env: { fertile: 1.5, river: 1.5, temperate: 1.2 },
  },
  stoic: {
    id: 'stoic', name: 'Stoic', icon: '🛡️', desc: 'Endurance, frugality and silence in the face of hardship.',
    fx: { health: 0.1, armyMorale: 0.1, fortification: 0.1, foodYield: 0.05, stability: 0.05, assimilationResist: 0.15 },
    values: { tradition: 0.45, xenophobia: 0.25, mercantilism: -0.2, militarism: 0.2 },
    env: { mountain: 2.2, cold: 2.2, desert: 1.5 },
  },
  courtly: {
    id: 'courtly', name: 'Courtly', icon: '👑', desc: 'Rank, ceremony and patronage bind the realm together.',
    fx: { legitimacy: 0.15, prestige: 0.15, stability: 0.05, taxIncome: 0.05, assimilationPower: 0.05 },
    values: { hierarchy: 0.65, tradition: 0.3, piety: 0.1, collectivism: -0.1 },
    env: { fertile: 1.6, temperate: 1.3 },
  },
  nomadic: {
    id: 'nomadic', name: 'Nomadic', icon: '🐎', desc: 'A people of the herd and the open road, swift to move and strike.',
    fx: { manpower: 0.15, armyQuality: 0.05, expansionDesire: 0.15, popGrowth: -0.05, buildSpeed: -0.1, fortification: -0.1, foodYield: -0.05 },
    values: { militarism: 0.35, hierarchy: -0.2, mercantilism: -0.1, tradition: 0.2, collectivism: 0.2 },
    env: { steppe: 5, desert: 1.8 },
  },
  seafaring: {
    id: 'seafaring', name: 'Seafaring', icon: '⛵', desc: 'The sea is a road, not a wall; fishers, raiders and explorers.',
    fx: { navalRange: 0.15, tradeIncome: 0.1, expansionDesire: 0.1, foodYield: 0.03 },
    values: { mercantilism: 0.3, xenophobia: -0.25, militarism: 0.1, collectivism: 0.1 },
    env: { coast: 5 },
  },
};

const T = (id: string, name: string, icon: string, desc: string, fx: Fx, extra: Partial<TraditionDef> = {}): TraditionDef => ({
  id, name, icon, desc, fx, tone: 'neutral', ...extra,
});

export const TRADITIONS: TraditionDef[] = [
  T('horse_lords', 'Horse Lords', '🐴', 'Riders from birth; cavalry is the pride of the people.', { armyQuality: 0.08, manpower: 0.06, expansionDesire: 0.05 }, { env: ['steppe'], ethos: ['nomadic', 'warlike'] }),
  T('seafarers', 'Seafarers', '🚢', 'Generations of sailors know the coasts and currents.', { navalRange: 0.2, tradeIncome: 0.06, foodYield: 0.03 }, { env: ['coast'], ethos: ['seafaring', 'mercantile'] }),
  T('mountain_holds', 'Mountain Holds', '⛰️', 'Fortified halls cut into the rock; none dislodge them easily.', { fortification: 0.12, armyMorale: 0.05, popGrowth: -0.02 }, { env: ['mountain'], ethos: ['stoic', 'warlike'] }),
  T('city_builders', 'City Builders', '🏛️', 'Planned streets, walls and squares rise swiftly.', { buildSpeed: 0.1, taxIncome: 0.05, popGrowth: 0.03 }, { hist: { city: 2 }, vals: { hierarchy: 0.3 } }),
  T('warrior_code', 'Warrior Code', '🗡️', 'A strict code of honour binds the fighting men.', { armyMorale: 0.1, armyQuality: 0.05, warDesire: 0.08, prestige: 0.05 }, { ethos: ['warlike'], hist: { war: 2 }, vals: { militarism: 1 } }),
  T('ancestral_farmers', 'Ancestral Farmers', '🌽', 'Soil lore handed down through a hundred harvests.', { foodYield: 0.1, popGrowth: 0.04, stability: 0.03 }, { env: ['fertile'], ethos: ['communal'], vals: { mercantilism: -0.4 } }),
  T('merchant_princes', 'Merchant Princes', '🪙', 'Wealth and wit open every door.', { tradeIncome: 0.12, taxIncome: 0.06, prestige: 0.03 }, { ethos: ['mercantile'], hist: { trade: 2 }, vals: { mercantilism: 1 } }),
  T('oral_epics', 'Oral Epics', '🎭', 'Bards keep the deeds of ancestors alive in song.', { assimilationResist: 0.08, legitimacy: 0.04, prestige: 0.03 }, { vals: { tradition: 0.6 } }),
  T('stoic_hardiness', 'Stoic Hardiness', '❄️', 'A people hardened by want; sickness and fear find little purchase.', { health: 0.08, armyMorale: 0.04, foodYield: 0.02 }, { env: ['cold', 'mountain'], ethos: ['stoic'] }),
  T('hospitality', 'Sacred Hospitality', '🍞', 'Guests are inviolable, and strangers are quickly folded into the clan.', { assimilationPower: 0.08, tradeIncome: 0.03, unrest: -0.2 }, { vals: { xenophobia: -0.8 }, hist: { trade: 1 } }),
  T('isolationists', 'Isolationists', '🚪', 'Outsiders are kept at arm\'s length; custom stays pure.', { assimilationResist: 0.15, tradeIncome: -0.06, techSpeed: -0.05, stability: 0.04 }, { vals: { xenophobia: 0.9 } }),
  T('philosophers', 'Philosophers', '🦉', 'Argument in the public square is a way of life.', { techSpeed: 0.1, stability: 0.02, piety: -0.03 }, { ethos: ['scholarly'], vals: { tradition: -0.5 }, minEra: 1 }),
  T('metalworkers', 'Metalworkers', '🔨', 'Smiths hold honoured rank and their blades are famed.', { armyQuality: 0.06, taxIncome: 0.04, buildSpeed: 0.03 }, { env: ['mountain'], hist: { war: 1 }, minEra: 1 }),
  T('siege_masters', 'Siege Masters', '🏰', 'Engineers who learned to break any wall.', { armyQuality: 0.06, buildSpeed: 0.02, fortification: 0.03 }, { hist: { war: 2 }, ethos: ['warlike'], minEra: 2 }),
  T('forest_folk', 'Forest Folk', '🌲', 'At home beneath the canopy: hunters, herbalists and ambushers.', { foodYield: 0.04, health: 0.04, fortification: 0.04 }, { env: ['forest', 'jungle'], ethos: ['communal', 'spiritual'] }),
  T('desert_wanderers', 'Desert Wanderers', '🏜️', 'Masters of wells, caravan tracks and the long dry march.', { health: 0.03, manpower: 0.06, expansionDesire: 0.05, fortification: -0.02 }, { env: ['desert'], ethos: ['nomadic', 'stoic'] }),
  T('sacred_kinship', 'Sacred Kinship', '🌿', 'Lineage is holy; bloodlines carry the right to rule.', { legitimacy: 0.08, fertility: 0.06, stability: 0.05, fervor: 0.04 }, { vals: { hierarchy: 0.6, piety: 0.4 }, ethos: ['spiritual', 'courtly'] }),
  T('law_codes', 'Law Speakers', '⚖️', 'Judges recite and refine the old laws.', { stability: 0.08, legitimacy: 0.06, unrest: -0.25, taxIncome: 0.04 }, { vals: { hierarchy: 0.4, tradition: 0.3 }, ethos: ['courtly', 'scholarly'], minEra: 1 }),
  T('monument_builders', 'Monument Builders', '🗿', 'Vast cairns, temples and statues honour gods and kings.', { prestige: 0.1, buildSpeed: 0.04, piety: 0.04, taxIncome: -0.02 }, { vals: { piety: 0.5, hierarchy: 0.4 }, ethos: ['spiritual', 'courtly'] }),
  T('river_lords', 'River Lords', '🌊', 'Floods, canals and ferries are the lifeblood of the land.', { foodYield: 0.08, tradeIncome: 0.04, popGrowth: 0.03 }, { env: ['river', 'fertile'] }),
  T('pastoralists', 'Pastoralists', '🐑', 'Herds are wealth; the pasture sets the pace of the year.', { manpower: 0.05, foodYield: 0.03, popGrowth: 0.02 }, { env: ['steppe', 'mountain'] }),
  T('blood_feud', 'Blood Feud', '🩸', 'Insults are repaid in kind, and grudges outlive men.', { warDesire: 0.06, stability: -0.03, armyMorale: 0.05 }, { vals: { militarism: 0.6, tradition: 0.4 }, hist: { war: 1 } }),
  T('festival_season', 'Festival Seasons', '🎉', 'Great gatherings at solstice and harvest knit the people.', { stability: 0.05, fertility: 0.03, unrest: -0.2 }, { vals: { collectivism: 0.6 }, ethos: ['communal'] }),
  T('healers_lore', 'Healers\' Lore', '🌱', 'Herbwives and bonesetters are honoured.', { health: 0.1, popGrowth: 0.03 }, { env: ['forest', 'jungle'], ethos: ['communal', 'spiritual'] }),
  T('clan_moots', 'Clan Moots', '🔥', 'Elders and free men settle matters by open assembly.', { stability: 0.04, legitimacy: -0.02, unrest: -0.15, manpower: 0.03 }, { vals: { hierarchy: -0.7, collectivism: 0.4 } }),
  T('proselytisers', 'Proselytisers', '📣', 'Zealous preachers carry the word wherever they go.', { conversionPower: 0.12, fervor: 0.05 }, { vals: { piety: 0.7 }, ethos: ['spiritual'] }),
  T('craft_guild_pride', 'Artisan Pride', '🏺', 'Workshops compete for the finest pots, cloth and trinkets.', { taxIncome: 0.05, tradeIncome: 0.04, buildSpeed: 0.02 }, { hist: { trade: 1, city: 1 }, minEra: 1 }),
  T('tribute_takers', 'Tribute Takers', '🦅', 'Neighbours pay to be left in peace.', { taxIncome: 0.04, prestige: 0.06, warDesire: 0.04 }, { vals: { militarism: 0.5, hierarchy: 0.4 }, hist: { war: 1 } }),
  T('star_readers', 'Star Readers', '🌟', 'Astronomer-priests keep the calendar and read omens.', { techSpeed: 0.05, foodYield: 0.03, piety: 0.03 }, { ethos: ['spiritual', 'scholarly'], minEra: 1 }),
];

const I = (
  id: string, era: number, name: string, icon: string, desc: string, fx: Fx, extra: Partial<InnovationDef> = {},
): InnovationDef => ({ id, era, name, icon, desc, fx, tone: 'good', ...extra });

export const INNOVATIONS: InnovationDef[] = [
  // ---- era 0: Stone ----
  I('stone_tools', 0, 'Stone Tools', '🪨', 'Knapped flint and polished axes.', { buildSpeed: 0.04, foodYield: 0.02 }),
  I('agriculture', 0, 'Agriculture', '🌾', 'Planting and tending crops instead of only gathering.', { foodYield: 0.1, popGrowth: 0.05 }, { aff: ['communal'], env: ['fertile'] }),
  I('animal_husbandry', 0, 'Animal Husbandry', '🐄', 'Herds kept for milk, wool and meat.', { foodYield: 0.06, manpower: 0.03 }, { aff: ['nomadic'], env: ['steppe'] }),
  I('pottery', 0, 'Pottery', '🏺', 'Fired clay vessels store grain and water.', { popGrowth: 0.02, health: 0.02, tradeIncome: 0.02 }),
  I('oral_tradition', 0, 'Oral Tradition', '🗣️', 'Genealogies and laws memorised by trained speakers.', { techSpeed: 0.03, assimilationResist: 0.05 }),
  I('herbalism', 0, 'Herbalism', '🌿', 'Knowledge of healing plants.', { health: 0.06, popGrowth: 0.02 }, { env: ['forest', 'jungle'] }),
  // ---- era 1: Bronze ----
  I('bronze_working', 1, 'Bronze Working', '🔶', 'Alloyed metal makes tougher tools and weapons.', { armyQuality: 0.08, buildSpeed: 0.02 }, { aff: ['warlike'] }),
  I('writing', 1, 'Writing', '✍️', 'Marks on clay or bark record accounts and laws.', { techSpeed: 0.1, taxIncome: 0.05, stability: 0.03 }, { aff: ['scholarly', 'mercantile'] }),
  I('the_wheel', 1, 'The Wheel', '🛞', 'Carts and potter\'s wheels.', { tradeIncome: 0.05, buildSpeed: 0.05 }),
  I('sailing', 1, 'Sailing', '⛵', 'Sails let boats cross open water.', { navalRange: 0.25, tradeIncome: 0.04 }, { aff: ['seafaring'], env: ['coast'] }),
  I('masonry', 1, 'Masonry', '🧱', 'Dressed stone for walls and halls.', { fortification: 0.1, buildSpeed: 0.06 }, { aff: ['stoic', 'courtly'], env: ['mountain'] }),
  I('irrigation', 1, 'Irrigation', '💧', 'Ditches carry river water to the fields.', { foodYield: 0.08 }, { req: ['agriculture'], env: ['desert', 'river'] }),
  I('calendar', 1, 'Calendar', '📅', 'Tracking seasons lets planting and rites be timed.', { foodYield: 0.03, techSpeed: 0.03, piety: 0.03 }, { aff: ['spiritual'] }),
  // ---- era 2: Iron ----
  I('iron_working', 2, 'Iron Working', '⚒️', 'Iron is cheap, hard and everywhere.', { armyQuality: 0.1, foodYield: 0.02 }, { req: ['bronze_working'], aff: ['warlike'] }),
  I('currency', 2, 'Currency', '🪙', 'Stamped coin replaces barter.', { taxIncome: 0.1, tradeIncome: 0.08 }, { req: ['writing'], aff: ['mercantile'] }),
  I('roads', 2, 'Roads', '🛤️', 'Graded, ditched roads knit the land together.', { tradeIncome: 0.06, expansionDesire: 0.03, assimilationPower: 0.04 }, { req: ['the_wheel'] }),
  I('horse_riding', 2, 'Cavalry', '🐎', 'Mounted warriors scout and charge.', { armyQuality: 0.06, manpower: 0.03 }, { aff: ['nomadic', 'warlike'], env: ['steppe'] }),
  I('shipbuilding', 2, 'Shipbuilding', '🚢', 'Keeled hulls survive open seas.', { navalRange: 0.15, tradeIncome: 0.03 }, { req: ['sailing'], aff: ['seafaring'], env: ['coast'] }),
  I('mining', 2, 'Deep Mining', '⛏️', 'Shafts and pumps reach richer seams.', { taxIncome: 0.04, armyQuality: 0.03 }, { env: ['mountain'] }),
  // ---- era 3: Classical ----
  I('philosophy', 3, 'Philosophy', '🦉', 'Systematic inquiry into nature and virtue.', { techSpeed: 0.08, stability: 0.02, piety: -0.03 }, { req: ['writing'], aff: ['scholarly'] }),
  I('mathematics', 3, 'Mathematics', '📐', 'Geometry and arithmetic underpin building and trade.', { techSpeed: 0.08, buildSpeed: 0.05 }, { req: ['writing'], aff: ['scholarly'] }),
  I('aqueducts', 3, 'Aqueducts', '🌉', 'Clean water piped into the cities.', { popGrowth: 0.06, health: 0.05 }, { req: ['masonry'] }),
  I('military_drill', 3, 'Military Drill', '🥁', 'Formations and discipline win battles.', { armyQuality: 0.1, armyMorale: 0.05 }, { req: ['iron_working'], aff: ['warlike'] }),
  I('engineering', 3, 'Engineering', '🏗️', 'Siege engines and great works.', { fortification: 0.06, buildSpeed: 0.06 }, { req: ['masonry'] }),
  I('codified_law', 3, 'Codified Law', '📚', 'A written code binds ruler and ruled.', { stability: 0.06, legitimacy: 0.05, taxIncome: 0.04, unrest: -0.2 }, { req: ['writing'], aff: ['courtly'] }),
  // ---- era 4: Medieval ----
  I('heavy_plough', 4, 'Heavy Plough', '🚜', 'Deep-turning ploughs open heavy northern soils.', { foodYield: 0.1, popGrowth: 0.05 }, { req: ['iron_working'], aff: ['communal'] }),
  I('stirrups', 4, 'Stirrups', '🏇', 'Shock cavalry becomes decisive.', { armyQuality: 0.08 }, { req: ['horse_riding'], aff: ['nomadic', 'warlike'] }),
  I('feudal_contracts', 4, 'Feudal Contracts', '🤝', 'Land granted for service in arms.', { manpower: 0.1, legitimacy: 0.05, stability: 0.03 }, { aff: ['courtly'] }),
  I('windmills', 4, 'Windmills', '🌬️', 'Wind and water mills grind and saw.', { foodYield: 0.05, buildSpeed: 0.04 }),
  I('guilds', 4, 'Guilds', '🔖', 'Craft and merchant associations.', { taxIncome: 0.06, tradeIncome: 0.06, techSpeed: 0.04 }, { req: ['currency'], aff: ['mercantile'] }),
  I('castles', 4, 'Castles', '🏰', 'Stone keeps dominate the countryside.', { fortification: 0.15 }, { req: ['masonry'], aff: ['stoic', 'warlike'] }),
  I('universities', 4, 'Universities', '🎓', 'Scholars organise into corporate schools.', { techSpeed: 0.1, stability: 0.02 }, { req: ['writing'], aff: ['scholarly'] }),
  // ---- era 5: Renaissance ----
  I('printing', 5, 'Printing Press', '🖨️', 'Books and pamphlets multiply.', { techSpeed: 0.1, assimilationPower: 0.08, conversionPower: 0.05 }, { req: ['writing'], aff: ['scholarly'] }),
  I('gunpowder', 5, 'Gunpowder', '💥', 'Cannon and arquebus change war forever.', { armyQuality: 0.12, fortification: -0.05 }, { req: ['iron_working'], aff: ['warlike'] }),
  I('banking', 5, 'Banking', '🏦', 'Credit and exchange fuel great enterprises.', { taxIncome: 0.1, tradeIncome: 0.08 }, { req: ['currency'], aff: ['mercantile'] }),
  I('navigation', 5, 'Navigation', '🧭', 'Compass, charts and astrolabe open the oceans.', { navalRange: 0.3, tradeIncome: 0.05, expansionDesire: 0.05 }, { req: ['sailing'], aff: ['seafaring'], env: ['coast'] }),
  I('astronomy', 5, 'Astronomy', '🔭', 'Telescopes and tables map the heavens.', { techSpeed: 0.05, navalRange: 0.05 }, { req: ['mathematics'], aff: ['scholarly', 'spiritual'] }),
  I('standing_armies', 5, 'Standing Armies', '🎖️', 'Professional soldiers drilled year-round.', { armyQuality: 0.08, manpower: 0.05, taxIncome: -0.03 }, { req: ['military_drill'], aff: ['warlike'] }),
  // ---- eras 6+: the machine ages. Effects here are deliberately small: society scales yields, housing,
  // health and trade by era directly, and modifiers are capped at 0.8 across all of history.
  // ---- era 6: Industrial ----
  I('steam_power', 6, 'Steam Power', '♨️', 'Boilers and pistons do the work of a thousand backs.', { buildSpeed: 0.05, taxIncome: 0.03 }, { req: ['mathematics'], aff: ['scholarly', 'mercantile'] }),
  I('factories', 6, 'Factories', '🏭', 'Machines gathered under one roof turn out goods by the wagonload.', { taxIncome: 0.05, buildSpeed: 0.04 }, { req: ['steam_power'], aff: ['mercantile'] }),
  I('railways', 6, 'Railways', '🚂', 'Iron rails carry freight and people faster than any horse.', { tradeIncome: 0.05, expansionDesire: 0.03, assimilationPower: 0.03 }, { req: ['steam_power'] }),
  I('mechanised_farming', 6, 'Mechanised Farming', '🌾', 'Seed drills and threshing engines multiply every harvest.', { foodYield: 0.04, popGrowth: 0.02 }, { req: ['heavy_plough'], aff: ['communal'], env: ['fertile'] }),
  I('sanitation', 6, 'Sanitation', '🚰', 'Sewers and clean water banish the old diseases of the city.', { health: 0.07, popGrowth: 0.02 }, { req: ['aqueducts'] }),
  I('rifled_arms', 6, 'Rifled Arms', '🔫', 'Grooved barrels and breech loaders reach across the whole field.', { armyQuality: 0.03 }, { req: ['gunpowder'], aff: ['warlike'] }),
  I('telegraph', 6, 'Telegraph', '📨', 'News outruns the rider along humming wires.', { stability: 0.03, techSpeed: 0.03, legitimacy: 0.02 }, { req: ['printing'], aff: ['courtly', 'scholarly'] }),
  // ---- era 7: Modern ----
  I('electricity', 7, 'Electricity', '⚡', 'Light and power flow to every street.', { techSpeed: 0.04, buildSpeed: 0.04, taxIncome: 0.03 }, { req: ['steam_power'], aff: ['scholarly'] }),
  I('combustion', 7, 'Combustion Engine', '🛢️', 'Motors put the road and the field on wheels.', { tradeIncome: 0.04, expansionDesire: 0.02 }, { req: ['factories'], aff: ['mercantile', 'nomadic'] }),
  I('modern_medicine', 7, 'Modern Medicine', '💉', 'Germ theory, vaccines and surgery that heals more than it harms.', { health: 0.08, popGrowth: 0.02 }, { req: ['sanitation'], aff: ['scholarly', 'communal'] }),
  I('synthetic_fertiliser', 7, 'Synthetic Fertiliser', '🧪', 'Bread is drawn out of the air itself.', { foodYield: 0.04 }, { req: ['mechanised_farming'], env: ['fertile'] }),
  I('flight', 7, 'Powered Flight', '✈️', 'The sky becomes another road.', { navalRange: 0.08, tradeIncome: 0.03 }, { req: ['combustion'], aff: ['seafaring'] }),
  I('mass_media', 7, 'Mass Media', '📻', 'One voice reaches a million hearths at once.', { assimilationPower: 0.05, stability: 0.02, conversionPower: 0.02 }, { req: ['telegraph'], aff: ['courtly'] }),
  I('mechanised_warfare', 7, 'Mechanised Warfare', '🛡️', 'Armour, engines and aircraft fight as one.', { armyQuality: 0.03, armyMorale: 0.02 }, { req: ['rifled_arms', 'combustion'], aff: ['warlike'] }),
  // ---- era 8: Information ----
  I('computers', 8, 'Computing', '💻', 'Thinking engines reckon in moments what took lifetimes.', { techSpeed: 0.05, taxIncome: 0.03 }, { req: ['electricity'], aff: ['scholarly'] }),
  I('global_network', 8, 'Global Network', '🌐', 'Every library and market is a heartbeat away.', { techSpeed: 0.04, tradeIncome: 0.05, assimilationPower: 0.03 }, { req: ['computers'], aff: ['mercantile'] }),
  I('nuclear_power', 8, 'Nuclear Power', '☢️', 'The binding force of matter, harnessed.', { buildSpeed: 0.03, taxIncome: 0.03, fortification: 0.02 }, { req: ['electricity'], aff: ['stoic'] }),
  I('biotechnology', 8, 'Biotechnology', '🧬', 'The code of life is read and rewritten.', { health: 0.05, foodYield: 0.03 }, { req: ['modern_medicine'], aff: ['spiritual', 'communal'] }),
  I('satellites', 8, 'Satellites', '🛰️', 'Watchful stars of human make circle the world.', { navalRange: 0.06, techSpeed: 0.02 }, { req: ['flight'], aff: ['seafaring', 'nomadic'] }),
  I('social_welfare', 8, 'Social Welfare', '🏥', 'Care in sickness and old age is owed to all.', { stability: 0.04, unrest: -0.15 }, { req: ['codified_law'], aff: ['communal'] }),
  I('precision_weapons', 8, 'Precision Weapons', '🎯', 'Guided arms that seldom miss.', { armyQuality: 0.02 }, { req: ['mechanised_warfare'], aff: ['warlike'] }),
  // ---- era 9: Fusion ----
  I('fusion_power', 9, 'Fusion Power', '🔆', 'A captive sun in every great city: power without end.', { taxIncome: 0.04, buildSpeed: 0.04 }, { req: ['nuclear_power'], aff: ['scholarly'] }),
  I('thinking_machines', 9, 'Thinking Machines', '🤖', 'Artificial minds labour beside their makers.', { techSpeed: 0.05, stability: 0.02 }, { req: ['computers'], aff: ['scholarly', 'courtly'] }),
  I('vertical_farms', 9, 'Vertical Farms', '🥬', 'Towers of green feed whole cities from a single block.', { foodYield: 0.04 }, { req: ['biotechnology'], aff: ['communal'] }),
  I('maglev_network', 9, 'Maglev Network', '🚄', 'Silent trains cross continents between breakfast and noon.', { tradeIncome: 0.05, assimilationPower: 0.03 }, { req: ['global_network'], aff: ['mercantile'] }),
  I('gene_therapy', 9, 'Gene Therapy', '🩺', 'Inherited ills are mended at the root.', { health: 0.06, fertility: 0.02 }, { req: ['biotechnology'], aff: ['spiritual'] }),
  I('arcologies', 9, 'Arcologies', '🏙️', 'Whole cities are raised as single living structures.', { popGrowth: 0.02, unrest: -0.1, buildSpeed: 0.03 }, { req: ['fusion_power'], aff: ['communal', 'courtly'] }),
  I('energy_shields', 9, 'Energy Shields', '🔰', 'Walls of force turn aside shell and flame.', { fortification: 0.06, armyMorale: 0.02 }, { req: ['fusion_power'], aff: ['stoic', 'warlike'] }),
  // ---- era 10: Stellar ----
  I('antimatter', 10, 'Antimatter Engines', '✴️', 'The fiercest fire there is, bottled and put to work.', { taxIncome: 0.04, buildSpeed: 0.02 }, { req: ['fusion_power'], aff: ['scholarly'] }),
  I('starflight', 10, 'Starflight', '🚀', 'Ships leave the cradle of the world behind.', { navalRange: 0.08, expansionDesire: 0.02, prestige: 0.06 }, { req: ['satellites', 'fusion_power'], aff: ['seafaring', 'nomadic'] }),
  I('nanotechnology', 10, 'Nanotechnology', '🔬', 'Machines too small to see build anything from anything.', { buildSpeed: 0.05, health: 0.03 }, { req: ['gene_therapy'], aff: ['scholarly'] }),
  I('matter_synthesis', 10, 'Matter Synthesis', '⚗️', 'Bread, steel and silk are woven out of bare energy.', { foodYield: 0.03, tradeIncome: 0.03 }, { req: ['nanotechnology'], aff: ['mercantile', 'communal'] }),
  I('neural_lattice', 10, 'Neural Lattice', '🧠', 'Minds touch directly; understanding needs no words.', { techSpeed: 0.03, stability: 0.03, assimilationPower: 0.03 }, { req: ['thinking_machines'], aff: ['spiritual', 'courtly'] }),
  I('longevity', 10, 'Longevity', '⏳', 'Age is treated as one more illness, and a curable one.', { health: 0.05, legitimacy: 0.03 }, { req: ['gene_therapy'], aff: ['stoic', 'spiritual'] }),
  I('orbital_defence', 10, 'Orbital Defence', '🌠', 'Guardians in the high dark watch every border.', { fortification: 0.05, armyQuality: 0.02 }, { req: ['starflight'], aff: ['warlike', 'stoic'] }),
];

export const TRADITION_BY_ID = new Map(TRADITIONS.map((t) => [t.id, t]));
export const INNOVATION_BY_ID = new Map(INNOVATIONS.map((i) => [i.id, i]));
export const INNOV_BY_ERA: InnovationDef[][] = ERA_NAMES.map((_, e) => INNOVATIONS.filter((i) => i.era === e));

/** Fraction of an era's innovations that must be known to enter the next era. */
export const ERA_COMPLETE = 0.7;
/** Research points per innovation, by the innovation's era. */
export const RESEARCH_COST = [26, 85, 140, 220, 240, 250, 235, 220, 270, 205, 220];

const pretty = (id: string): string => id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const unknown = (id: string): InfoEntry => ({ id, name: pretty(id), desc: 'Unknown.', icon: '?', tone: 'neutral' });

export const traditionInfo = (id: string): InfoEntry => {
  const t = TRADITION_BY_ID.get(id);
  return t ? { id: t.id, name: t.name, desc: t.desc, icon: t.icon, tone: t.tone } : unknown(id);
};
export const innovationInfo = (id: string): InfoEntry => {
  const t = INNOVATION_BY_ID.get(id);
  return t ? { id: t.id, name: t.name, desc: t.desc, icon: t.icon, tone: t.tone } : unknown(id);
};
export const ethosInfo = (id: string): InfoEntry => {
  const t = (ETHOS as Record<string, EthosDef | undefined>)[id];
  return t ? { id: t.id, name: t.name, desc: t.desc, icon: t.icon, tone: 'neutral' } : unknown(id);
};
export const eraName = (era: number): string => ERA_NAMES[Math.max(0, Math.min(ERA_NAMES.length - 1, Math.floor(era) || 0))];
