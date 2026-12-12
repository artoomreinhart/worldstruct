import { ERA_NAMES, STRUCTURE_NAMES, TIER_NAMES, BIOME_NAMES, RESOURCE_NAMES, SEA_LEVEL } from '../../../core/constants';
import type { Id } from '../../../core/types';
import { dominant, formatDate } from '../../../core/util';
import { fmt, h } from '../../dom';
import { bannerSrc } from '../links';
import { Env, fmtSpan, fmtYear, num, safe, yearsBetween, nice } from '../core';
import { link, linkList, pixelImg, realmName } from '../links';
import { settlementIconUrl } from '../art/symbols';
import { tileIconUrl } from '../art/symbols';
import { acts, chip, kv, kvBlock, meter, mods, sec, shares } from '../widgets';
import { tomb, type View } from './common';

export function settlementView(env: Env, id: Id): View {
  const w = env.world;
  const s = w.settlements.get(id);
  if (!s) return tomb(env, { type: 'settlement', id }, 'Settlement', 'was razed');
  const realm = w.realms.get(s.realmId);
  const capital = realm?.capitalId === s.id;
  const culture = w.cultures.get(dominant(s.cultures));
  const col = (rid: Id): number | undefined => w.religions.get(rid)?.color;
  const ccol = (cid: Id): number | undefined => w.cultures.get(cid)?.color;

  const status: HTMLElement[] = [];
  if (s.occupiedBy !== null) status.push(h('div', { class: 'wp-banner is-bad' }, 'Occupied by ', link(env, { type: 'realm', id: s.occupiedBy })));
  if (s.siegedBy !== null) status.push(h('div', { class: 'wp-banner is-bad' }, 'Under siege by ', link(env, { type: 'army', id: s.siegedBy })));
  if (s.plague) status.push(h('div', { class: 'wp-banner is-bad', text: `Plague: ${s.plague.name} (severity ${Math.round(s.plague.severity * 100)}%, ${fmtSpan(s.plague.untilTick - env.tick)} left)` }));

  const body: (HTMLElement | null)[] = [
    status.length ? h('div', { class: 'wp-statuses' }, ...status) : null,
    sec(null, () => [
      kv('Realm', [realm ? link(env, { type: 'realm', id: s.realmId }) : 'none', capital ? chip('Capital', 'gold') : null]),
      culture ? kv('Architecture', ERA_NAMES[culture.era] + ' · ' + nice(culture.archStyle)) : null,
      kv('Founded', `${formatDate(s.foundedTick)} (${yearsBetween(s.foundedTick, env.tick)}y ago)`),
      kv('Location', `${s.x}, ${s.y}`),
    ]),
    sec('People', () => [
      kv('Population', h('b', { text: fmt(s.pop) })),
      h('div', { class: 'ws-label wp-mini', text: 'Cultures' }),
      shares(env, s.cultures, 'culture', ccol),
      h('div', { class: 'ws-label wp-mini', text: 'Faiths' }),
      shares(env, s.religions, 'religion', col),
    ]),
    sec('Condition', () => [
      meter('Prosperity', s.prosperity, 100, '#7fc96b', num(s.prosperity)),
      meter('Unrest', s.unrest, 100, '#e0604f', num(s.unrest), { env, text: 'High unrest leads to revolts against the realm.' }),
      meter('Devastation', s.devastation, 100, '#e08a4f', num(s.devastation)),
      meter('Development', s.development, 100, '#8fd3ff', num(s.development)),
    ]),
    sec('Economy & arms', () => [
      h('div', { class: 'wp-grid2' }, kv('Food', fmt(s.food)), kv('Wealth', fmt(s.wealth)), kv('Tax / month', num(s.taxIncome, 1)), kv('Manpower', `${fmt(s.manpower)} / ${fmt(s.manpowerMax)}`), kv('Fort level', `${s.fortLevel} of 4`), kv('Garrison', fmt(s.garrison))),
    ]),
    sec('Buildings', () => {
      const wrap = h('div', { class: 'wp-chips' });
      s.buildings.forEach((n, i) => {
        if (!n || !i) return;
        const kind = STRUCTURE_NAMES[i] ?? 'Structure ' + i;
        const visit = h('button', { class: 'ws-btn wp-visit', text: kind + ' ×' + n, on: { click: () => {
          let best = -1;
          for (const j of s.tiles) {
            if (w.structure[j] === i && (best < 0 || w.structureVariant[j] > w.structureVariant[best])) best = j;
          }
          if (best < 0) return;
          const view = env.ctx.renderer;
          if (view && view.getCamera().zoom < 7) view.setCamera({ zoom: 7 });
          env.selectSel({ type: 'tile', x: best % w.width, y: Math.floor(best / w.width) }, true);
        } } });
        env.shell.tooltip(visit, 'Visit the most developed ' + kind.toLowerCase() + ' in ' + s.name);
        wrap.append(visit);
      });
      return wrap.childNodes.length ? wrap : h('span', { class: 'ws-dim', text: 'No structures' });
    }),
    sec('Connections', () => [
      kvBlock('Trade partners', linkList(env, s.tradeLinks.filter((t) => w.settlements.has(t)).map((t) => ({ type: 'settlement' as const, id: t })), 8)),
      s.isHolySiteOf.length ? kvBlock('Holy site of', linkList(env, s.isHolySiteOf.map((r) => ({ type: 'religion' as const, id: r })), 6)) : null,
    ]),
    sec('Modifiers', () => mods(env, s.mods)),
    acts(env, [
      { id: 'bless_settlement', ref: { type: 'settlement', id } },
      { id: 'heal', ref: { type: 'settlement', id } },
      { id: 'sanctify', ref: { type: 'settlement', id } },
      { id: 'enlighten', ref: { type: 'settlement', id } },
      { id: 'convert', ref: { type: 'settlement', id } },
      { id: 'inspire_prophet', ref: { type: 'settlement', id } },
      { id: 'crown_champion', ref: { type: 'settlement', id } },
      { id: 'incite_revolt', ref: { type: 'settlement', id } },
      { id: 'curse', ref: { type: 'settlement', id } },
      { id: 'plague', ref: { type: 'settlement', id } },
      { id: 'lightning', ref: { type: 'settlement', id } },
    ]),
  ];
  return {
    art: realm ? pixelImg(bannerSrc(env, realm), 44, 60) : pixelImg(settlementIconUrl(s.tier, 0x888888), 48, 42),
    title: s.name,
    subtitle: `${TIER_NAMES[s.tier] ?? 'Settlement'}${realm ? ' of ' + realmName(env, realm.id) : ''}`,
    body,
  };
}

const FLORA = ['No trees', 'Sparse trees', 'Woodland', 'Dense forest'];
const RIVER = ['None', 'Stream', 'River', 'Great river'];
const ROAD = ['None', 'Path', 'Paved road'];

export function tileView(env: Env, x: number, y: number): View {
  const w = env.world;
  if (x < 0 || y < 0 || x >= w.width || y >= w.height_) return { title: 'Off the map', body: [] };
  const i = y * w.width + x;
  const biome = w.biome[i];
  const owner = w.owner[i];
  const settle = owner >= 0 ? w.settlements.get(owner) : safe(() => env.api.society.settlementAt(x, y), null);
  const realm = settle ? w.realms.get(settle.realmId) : undefined;
  const hgt = w.height[i];
  const struct = w.structure[i];
  const body: (HTMLElement | null)[] = [
    w.fire[i] > 0 ? h('div', { class: 'wp-statuses' }, h('div', { class: 'wp-banner is-bad', text: `Burning (intensity ${w.fire[i]})` })) : null,
    sec('Terrain', () => [
      kv('Biome', BIOME_NAMES[biome] ?? '?'),
      kv('Elevation', hgt < SEA_LEVEL ? `${hgt} (${SEA_LEVEL - hgt} below sea level)` : `${hgt} (${hgt - SEA_LEVEL} above sea level)`),
      meter('Temperature', w.temperature[i], 255, '#e0804f', w.temperature[i] < 64 ? 'frozen' : w.temperature[i] < 110 ? 'cold' : w.temperature[i] < 170 ? 'mild' : w.temperature[i] < 215 ? 'warm' : 'scorching'),
      meter('Moisture', w.moisture[i], 255, '#5aa8e8', w.moisture[i] < 60 ? 'arid' : w.moisture[i] < 130 ? 'dry' : w.moisture[i] < 190 ? 'moist' : 'soaked'),
      meter('Fertility', w.fertility[i], 255, '#7fc96b', String(Math.round((w.fertility[i] / 255) * 100)) + '%'),
      kv('Vegetation', FLORA[w.flora[i]] ?? '-'),
    ]),
    sec('Features', () => [
      kv('Resource', RESOURCE_NAMES[w.resource[i]] ?? 'None'),
      kv('River', RIVER[w.river[i]] ?? 'None'),
      kv('Road', ROAD[w.road[i]] ?? 'None'),
      kv('Structure', struct ? (STRUCTURE_NAMES[struct] ?? '?') + ' · Level ' + (w.structureVariant[i] + 1) : 'None'),
    ]),
    sec('Ownership', () => [
      kv('Settlement', settle ? link(env, { type: 'settlement', id: settle.id }) : h('span', { class: 'ws-dim', text: 'Unclaimed land' })),
      realm ? kv('Realm', link(env, { type: 'realm', id: realm.id })) : null,
    ]),
  ];
  return {
    art: pixelImg(tileIconUrl(biome), 48, 48),
    title: `${(struct && STRUCTURE_NAMES[struct]) || BIOME_NAMES[biome] || 'Tile'} (${x}, ${y})`,
    subtitle: fmtYear(env.tick) === '' ? '' : settle ? `Territory of ${settle.name}` : 'Wilderness',
    body,
  };
}
