// Resolve the same oriented footprints used for contact. Separating by centre distance alone
// lets thin ranks stack on top of one another, especially as a line bends around a corner.
import type { Regiment } from '../../core/types';
import { depthFor, standable } from './field';
import { dryPath } from './route';
import { footprintGap } from './resolve';
import { inMelee, isFlier, isRouting, live, type Ctx } from './steer';
import { rext } from './types';

interface Body {
  r: Regiment;
  radius: number;
  weight: number;
  wall: boolean;
  air: boolean;
  loose: boolean;
}

function nudge(s: Ctx, r: Regiment, dx: number, dy: number): boolean {
  const x = r.x + dx, y = r.y + dy;
  if (!standable(s.w, s.b, x, y) || !dryPath(s.w, r.x, r.y, x, y)) return false;
  r.x = x;
  r.y = y;
  return true;
}

/** The pre-contact and post-turn passes share the same list. Neither
 * the sizes nor the participating regiments change until damage is applied. */
export function formationBodies(s: Ctx): Body[] {
  const bodies: Body[] = [];
  for (const r of s.live) {
    if (!live(r) || isRouting(r)) continue;
    const e = rext(s.be, r);
    const d = depthFor(r.kind, r.men, r.age);
    bodies.push({
      r,
      radius: 0.5 * Math.sqrt(r.frontage * r.frontage + d * d),
      wall: e.wall, weight: 1,
      air: s.ranged && isFlier(r),
      loose: e.role === 'screen' || e.role === 'kite',
    });
  }

  return bodies;
}

export function separateFormations(s: Ctx, bodies: Body[], afterTurn = false): void {
  for (const body of bodies) {
    body.weight = body.wall ? 0.1 : inMelee(s, body.r) ? 0.34 : 1;
  }
  const axis = { x: 0, y: 0 };
  // Alternate the visit order to avoid pushing the same end of a crowded row every step.
  const n = bodies.length;
  const passes = afterTurn ? 2 : n > 12 ? 4 : 3;
  for (let pass = 0; pass < passes; pass++) {
    const reverse = (s.b.step + pass + (afterTurn ? 1 : 0)) % 2;
    let changed = false;
    for (let i = 0; i < n; i++) {
      const a = bodies[reverse ? n - 1 - i : i];
      for (let j = i + 1; j < n; j++) {
        const b = bodies[reverse ? n - 1 - j : j];
        const dx = a.r.x - b.r.x, dy = a.r.y - b.r.y;
        const reach = a.radius + b.radius + 0.04;
        if (dx * dx + dy * dy > reach * reach || a.air !== b.air) continue;
        // A loose formation can pass through friendly ranks, but should not stop inside them.
        const allies = a.r.side === b.r.side;
        const through = allies && ((a.loose && a.r.state === 'advancing') || (b.loose && b.r.state === 'advancing'));
        const gap = through ? -0.06 : afterTurn ? -0.014 : allies ? 0.035 : 0.01;
        const overlap = gap - footprintGap(a.r, b.r, gap, axis);
        if (overlap < 0.001) continue;
        const correction = Math.min(afterTurn ? 0.125 : 0.22, overlap * (through ? 0.45 : 0.94));
        const x = axis.x * correction, y = axis.y * correction;
        const share = a.weight / (a.weight + b.weight);
        const moved = nudge(s, a.r, -x * share, -y * share);
        const rest = moved ? 1 - share : 1;
        if (!nudge(s, b.r, x * rest, y * rest) && moved) nudge(s, a.r, -x * rest, -y * rest);
        changed = true;
      }
    }
    if (!changed) break;
  }
}
