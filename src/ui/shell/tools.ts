// Tool controller: left-mouse input on the renderer canvas.
//   * hover  -> renderer.pickTile -> renderer.setCursor (brush-sized when a power is armed)
//   * armed 'brush' power: powers.use on pointerdown (first:true), then every ~80 ms / tile change while held
//   * armed 'point' / 'entity' power: one powers.use per click (pointerup without a drag)
//   * inspect mode (nothing armed): click selects battle (inside a live battlefield) / army/unit -> settlement (second click: its realm) -> tile
// Right/middle buttons, wheel and keys are left to the renderer's camera rig.

import type { PowerDef } from '../../core/api';
import type { EntityRef, TilePos } from '../../core/types';
import { battleAt, clamp } from '../../core/util';
import type { Toasts } from './toasts';
import { CATEGORY_META, type Hud, type ToolsApi } from './env';

const DRAG_PX = 4;
const STROKE_MS = 80;
const PICK_RADIUS = 0.9;

export interface Tools extends ToolsApi {
  hover(): TilePos | null;
}

export function createTools(hud: Hud, toasts: Toasts): Tools {
  const { renderer, world, ctx, shell } = hud;
  const powers = ctx.api.powers;
  const canvas = renderer.canvas();

  let armed: string | null = null;
  const radii = new Map<string, number>();
  const subs: Array<() => void> = [];

  let mouse: { x: number; y: number } | null = null;
  let mouseDirty = false;
  let pickT = 0;
  let hoverTile: TilePos | null = null;
  let tileChanged = false;

  let pointerId = -1;
  let downAt: { x: number; y: number } | null = null;
  let moved = false;
  let stroking = false;
  let lastUse = 0;

  const notify = (): void => subs.forEach((cb) => cb());
  const defOf = (): PowerDef | undefined => (armed ? powers.get(armed) : undefined);
  const radiusOf = (def: PowerDef): number => clamp(radii.get(def.id) ?? def.radius, def.minRadius, def.maxRadius);

  function paintCursor(): void {
    if (!hoverTile) return renderer.setCursor(null);
    const def = defOf();
    if (!def) return renderer.setCursor(hoverTile, 0, 0xffffff);
    const r = def.target === 'entity' ? 0 : radiusOf(def);
    renderer.setCursor(hoverTile, r, CATEGORY_META[def.category]?.color ?? 0xffffff);
  }

  function useAt(def: PowerDef, tile: TilePos, first: boolean): void {
    let res;
    try {
      res = powers.use(def.id, { x: tile.x, y: tile.y, radius: radiusOf(def), first });
    } catch (err) {
      console.error('[ui] power threw', err);
      stroking = false;
      toasts.toast(`${def.name} failed.`, 'bad');
      return;
    }
    if (!res.ok) {
      stroking = false;
      toasts.toast(res.message ?? `${def.name} failed.`, 'bad');
      if (/power/i.test(res.message ?? '') || !powers.canAfford(def.id)) hud.flashPower();
    } else if (res.message && first) {
      toasts.toast(res.message, 'divine');
    }
    hud.refresh();
  }

  function inspectClick(clientX: number, clientY: number): void {
    const tile = renderer.pickTile(clientX, clientY);
    if (!tile) return shell.select(null);
    // a live battlefield wins over the armies/settlements around it, except a click exactly on a settlement's centre tile
    const field = battleAt(world, tile.x, tile.y);
    if (field) {
      const at = ctx.api.society.settlementAt(tile.x, tile.y);
      if (!(at && at.x === tile.x && at.y === tile.y)) return shell.select({ type: 'entity', ref: { type: 'battle', id: field.id } });
    }
    let best: EntityRef | null = null;
    let bestD = PICK_RADIUS;
    for (const a of world.armies.values()) {
      const d = Math.hypot(a.px - tile.x, a.py - tile.y) - 0.15; // armies win ties
      if (d < bestD) {
        bestD = d;
        best = { type: 'army', id: a.id };
      }
    }
    for (const u of world.units.values()) {
      const d = Math.hypot(u.px - tile.x, u.py - tile.y);
      if (d < bestD) {
        bestD = d;
        best = { type: 'unit', id: u.id };
      }
    }
    if (best) return shell.select({ type: 'entity', ref: best });
    const s = ctx.api.society.settlementAt(tile.x, tile.y);
    if (s) {
      const cur = shell.selection();
      if (cur && cur.type === 'entity' && cur.ref.type === 'settlement' && cur.ref.id === s.id && world.realms.has(s.realmId)) {
        return shell.select({ type: 'entity', ref: { type: 'realm', id: s.realmId } });
      }
      return shell.select({ type: 'entity', ref: { type: 'settlement', id: s.id } });
    }
    shell.select({ type: 'tile', x: tile.x, y: tile.y });
  }

  const endPointer = (): void => {
    if (pointerId !== -1) {
      try {
        canvas.releasePointerCapture(pointerId);
      } catch {
        /* already released */
      }
    }
    pointerId = -1;
    downAt = null;
    stroking = false;
  };

  hud.listen(canvas, 'pointerdown', (e: PointerEvent) => {
    if (e.button !== 0 || pointerId !== -1) return;
    mouse = { x: e.clientX, y: e.clientY };
    const t = renderer.pickTile(e.clientX, e.clientY);
    if (t) {
      hoverTile = t;
      paintCursor();
    }
    pointerId = e.pointerId;
    downAt = { x: e.clientX, y: e.clientY };
    moved = false;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const def = defOf();
    if (def && def.target === 'brush' && hoverTile) {
      stroking = true;
      lastUse = performance.now();
      useAt(def, hoverTile, true);
    }
  });

  hud.listen(canvas, 'pointermove', (e: PointerEvent) => {
    mouse = { x: e.clientX, y: e.clientY };
    mouseDirty = true;
    if (downAt && e.pointerId === pointerId && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > DRAG_PX) moved = true;
  });

  const up = (e: PointerEvent): void => {
    if (e.pointerId !== pointerId) return;
    const wasClick = e.type === 'pointerup' && !moved;
    const def = defOf();
    const wasStroke = stroking;
    endPointer();
    if (!wasClick || wasStroke) return;
    if (def) {
      const t = renderer.pickTile(e.clientX, e.clientY);
      if (t && def.target !== 'brush') useAt(def, t, true);
    } else {
      inspectClick(e.clientX, e.clientY);
    }
  };
  hud.listen(canvas, 'pointerup', up);
  hud.listen(canvas, 'pointercancel', up);

  hud.listen(canvas, 'pointerleave', () => {
    if (pointerId !== -1) return;
    mouse = null;
    hoverTile = null;
    renderer.setCursor(null);
  });
  hud.listen(window, 'blur', endPointer);

  hud.onDispose(() => {
    endPointer();
    renderer.setCursor(null);
    canvas.style.cursor = '';
  });

  return {
    armed: () => armed,
    arm(id) {
      if (id !== null && !powers.get(id)) return;
      if (id === armed) return;
      armed = id;
      stroking = false;
      canvas.style.cursor = armed ? 'crosshair' : '';
      paintCursor();
      notify();
    },
    radius() {
      const def = defOf();
      return def ? radiusOf(def) : 0;
    },
    setRadius(r) {
      const def = defOf();
      if (!def) return;
      radii.set(def.id, clamp(Math.round(r), def.minRadius, def.maxRadius));
      paintCursor();
      notify();
    },
    onChange: (cb) => void subs.push(cb),
    hover: () => hoverTile,
    update(dt) {
      pickT += dt;
      if (mouse && (mouseDirty || pickT > 0.12)) {
        mouseDirty = false;
        pickT = 0;
        const t = renderer.pickTile(mouse.x, mouse.y);
        const changed = (t?.x ?? -1) !== (hoverTile?.x ?? -1) || (t?.y ?? -1) !== (hoverTile?.y ?? -1);
        if (changed) {
          hoverTile = t;
          tileChanged = true;
          paintCursor();
        }
      }
      if (stroking && hoverTile) {
        const def = defOf();
        if (!def) {
          stroking = false;
        } else {
          const now = performance.now();
          if (now - lastUse >= STROKE_MS || (tileChanged && now - lastUse >= 20)) {
            lastUse = now;
            useAt(def, hoverTile, false);
          }
        }
      }
      tileChanged = false;
    },
  };
}
