// Small status strip (bottom right): hover readout + fps/tps.

import { Biome, BIOME_NAMES, RESOURCE_NAMES, SEA_LEVEL, STRUCTURE_NAMES, TIER_NAMES } from '../../core/constants';
import { formatLatLon, tileAddress, tileToLatLon, type VoxelData } from '../../core/terrain';
import { h } from '../dom';
import type { Hud } from './env';

/** "gray_concrete[type=top]" -> "Gray concrete" */
const pretty = (block: string): string => {
  const name = block.split('[')[0].replace(/_/g, ' ');
  return name ? name[0].toUpperCase() + name.slice(1) : '';
};

export interface Status {
  update(dt: number): void;
}

export function createStatus(hud: Hud): Status {
  const { world, app, tools } = hud;
  const hoverEl = h('span', { class: 'ws-status-hover' });
  const perfEl = h('span', { class: 'ws-status-perf ws-dim' });
  const el = h('div', { class: 'ws-status' }, hoverEl, perfEl);
  hud.root.appendChild(el);
  hud.onDispose(() => el.remove());
  hud.shell.tooltip(perfEl, 'Frames per second / simulation ticks (days) per second');

  let key = '';
  let t = 0;
  return {
    update(dt) {
      const tile = tools.hover();
      const index = tile ? tile.y * world.width + tile.x : -1;
      const k = tile ? [index, world.height[index], world.biome[index], world.owner[index], world.structure[index],
        world.structureVariant[index], world.resource[index], world.fire[index]].join('/') : '';
      if (k !== key) {
        key = k;
        if (!tile) {
          hoverEl.textContent = '';
        } else {
          const i = tile.y * world.width + tile.x;
          // in a block world the ground is whatever block lies there, not a biome
          const vox = world.ext.voxels as VoxelData | undefined;
          const groundName = vox && world.biome[i] > Biome.Lake ? pretty(vox.palette[vox.surface[i]] ?? '') : '';
          let text = `${tile.x}, ${tile.y} · ${groundName || (BIOME_NAMES[world.biome[i]] ?? '?')}`;
          // on real-Earth maps: where this is, and (in a real place) what stands here
          const geo = tileToLatLon(world, tile.x + 0.5, tile.y + 0.5);
          if (geo) {
            const local = world.geo?.kind === 'local';
            const st = world.structure[i];
            if (local && st && world.owner[i] < 0) text += ` · ${vox ? 'Building' : (STRUCTURE_NAMES[st] ?? '')}`;
            const address = local ? tileAddress(world, tile.x, tile.y) : null;
            if (address) text += ` · ${address}`;
            text += ` · ${formatLatLon(geo, local ? 5 : 1)}`;
          }
          if (!vox && (!geo || world.geo?.kind !== 'local' || world.owner[i] >= 0)) {
            const st = world.structure[i];
            if (st) text += ' · ' + STRUCTURE_NAMES[st] + ' Lv ' + (world.structureVariant[i] + 1);
            else if (world.resource[i]) text += ' · ' + RESOURCE_NAMES[world.resource[i]];
            else if (!geo) text += ' · Elev. ' + (world.height[i] - SEA_LEVEL);
            if (world.fire[i]) text += ' · Burning';
          }
          const sid = world.owner[i];
          const s = sid >= 0 ? world.settlements.get(sid) : undefined;
          if (s) {
            const realm = world.realms.get(s.realmId);
            text += ` · ${s.name} (${TIER_NAMES[s.tier] ?? 'Camp'})${realm ? ' · ' + realm.name : ''}`;
          }
          hoverEl.textContent = text;
        }
      }
      t += dt;
      if (t > 0.5 && hud.root.classList.contains('with-performance')) {
        t = 0;
        const p = app.perf();
        perfEl.textContent = `${Math.round(p.fps)} fps · ${Math.round(p.tps)} tps`;
      }
    },
  };
}
