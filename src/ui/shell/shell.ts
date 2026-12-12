// The UiShell object handed to the panels: selection, locate/focus, usePower, toast, tooltip, ledger.

import type { EntityRef, TilePos } from '../../core/types';
import type { Selection, ToastTone, UiShell } from '../contract';
import type { Hud } from './env';
import type { Tooltips } from './tooltip';
import type { Toasts } from './toasts';

export function createShell(hud: Hud, toasts: Toasts, tips: Tooltips): UiShell {
  const { world, ctx } = hud;
  let current: Selection = null;
  const subs = new Set<(s: Selection) => void>();

  const capitalOf = (realmId: number): TilePos | null => {
    const r = world.realms.get(realmId);
    if (!r) return null;
    const s = world.settlements.get(r.capitalId) ?? world.settlements.get(r.settlementIds[0]);
    return s ? { x: s.x, y: s.y } : null;
  };

  const locate = (ref: EntityRef): TilePos | null => {
    switch (ref.type) {
      case 'settlement': {
        const s = world.settlements.get(ref.id);
        return s ? { x: s.x, y: s.y } : null;
      }
      case 'realm':
        return capitalOf(ref.id);
      case 'character': {
        const c = world.characters.get(ref.id);
        if (!c) return null;
        if (c.armyId !== null && c.deathTick === null) {
          const a = world.armies.get(c.armyId);
          if (a) return { x: a.x, y: a.y };
        }
        const realmId = c.rulerOf ?? c.realmId;
        return realmId !== null ? capitalOf(realmId) : null;
      }
      case 'dynasty': {
        const d = world.dynasties.get(ref.id);
        if (!d) return null;
        for (const id of d.memberIds) {
          const c = world.characters.get(id);
          if (c && c.deathTick === null) {
            const p = locate({ type: 'character', id });
            if (p) return p;
          }
        }
        return d.founderId !== null ? locate({ type: 'character', id: d.founderId }) : null;
      }
      case 'army': {
        const a = world.armies.get(ref.id);
        return a ? { x: a.x, y: a.y } : null;
      }
      case 'unit': {
        const u = world.units.get(ref.id);
        return u ? { x: u.x, y: u.y } : null;
      }
      case 'culture': {
        let best: TilePos | null = null;
        let bestPop = 0;
        for (const s of world.settlements.values()) {
          const p = s.pop * (s.cultures[ref.id] ?? 0);
          if (p > bestPop) {
            bestPop = p;
            best = { x: s.x, y: s.y };
          }
        }
        const c = world.cultures.get(ref.id);
        return best ?? (c ? { x: c.originX, y: c.originY } : null);
      }
      case 'religion': {
        let best: TilePos | null = null;
        let bestPop = 0;
        for (const s of world.settlements.values()) {
          const p = s.pop * (s.religions[ref.id] ?? 0);
          if (p > bestPop) {
            bestPop = p;
            best = { x: s.x, y: s.y };
          }
        }
        const r = world.religions.get(ref.id);
        return best ?? (r ? { x: r.originX, y: r.originY } : null);
      }
      case 'battle': {
        const b = world.battles.get(ref.id);
        return b ? { x: Math.round(b.x), y: Math.round(b.y) } : null;
      }
      case 'war': {
        const w = world.wars.get(ref.id);
        if (!w) return null;
        for (const live of world.battles.values()) if (live.warId === w.id && live.endTick === null) return { x: Math.round(live.x), y: Math.round(live.y) };
        const b = w.battles[w.battles.length - 1];
        if (b) return { x: b.x, y: b.y };
        return capitalOf(w.defenderId) ?? capitalOf(w.attackerId);
      }
    }
    return null;
  };

  const shell: UiShell = {
    app: hud.app,
    ctx,
    selection: () => current,
    select(sel, opts) {
      current = sel;
      hud.renderer.setSelection(sel && sel.type === 'entity' ? sel.ref : null);
      if (opts?.focus && sel) {
        if (sel.type === 'tile') hud.renderer.focus(sel.x, sel.y);
        else shell.focus(sel.ref);
      }
      for (const cb of Array.from(subs)) {
        try {
          cb(sel);
        } catch (err) {
          console.error('[ui] selection subscriber threw', err);
        }
      }
    },
    onSelection(cb) {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    locate,
    focus(ref) {
      const p = locate(ref);
      if (p) hud.renderer.focus(p.x, p.y);
    },
    usePower(powerId, ref, ref2) {
      const def = ctx.api.powers.get(powerId);
      const at = locate(ref) ?? (ref2 ? locate(ref2) : null);
      if (!def) {
        toasts.toast('Unknown power.', 'bad');
        return false;
      }
      if (!at) {
        toasts.toast('Cannot find that on the map.', 'bad');
        return false;
      }
      try {
        const res = ctx.api.powers.use(powerId, { x: at.x, y: at.y, radius: def.radius, first: true, ref, ref2 });
        if (!res.ok) {
          toasts.toast(res.message ?? `${def.name} failed.`, 'bad');
          if (!ctx.api.powers.canAfford(powerId)) hud.flashPower();
        } else {
          toasts.toast(res.message ?? def.name, 'divine');
        }
        hud.refresh();
        return res.ok;
      } catch (err) {
        console.error('[ui] power threw', err);
        toasts.toast(`${def.name} failed.`, 'bad');
        return false;
      }
    },
    toast: (text: string, tone?: ToastTone) => toasts.toast(text, tone),
    openLedger: (tab) => hud.ledger.open(tab),
    tooltip: (el, content) => tips.attach(el, content),
    watchBattle: (id) => hud.battles?.watch(id),
    followRegiment: (id) => hud.battles?.track(id),
    stopWatching: () => hud.battles?.stop(),
    watchingBattle: () => hud.battles?.watching() ?? null,
  };
  return shell;
}
