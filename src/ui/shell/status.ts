// Small status strip (bottom right): hover readout + fps/tps.

import { BIOME_NAMES, TIER_NAMES } from '../../core/constants';
import { h } from '../dom';
import type { Hud } from './env';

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
      const k = tile ? `${tile.x},${tile.y}` : '';
      if (k !== key) {
        key = k;
        if (!tile) {
          hoverEl.textContent = '';
        } else {
          const i = tile.y * world.width + tile.x;
          let text = `${tile.x}, ${tile.y} · ${BIOME_NAMES[world.biome[i]] ?? '?'}`;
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
      if (t > 0.5) {
        t = 0;
        const p = app.perf();
        perfEl.textContent = `${Math.round(p.fps)} fps · ${Math.round(p.tps)} tps`;
      }
    },
  };
}
