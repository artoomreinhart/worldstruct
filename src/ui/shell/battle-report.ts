import type { Battle, Id, RegimentState } from '../../core/types';
import { phaseCaption, regimentKindName, sideLosses, sideMen, sideMorale, sideWithdrawn } from '../battleinfo';

export type BattleCue = 'contact' | 'charge' | 'clash' | 'rally' | 'retreat' | 'victory' | 'draw';

interface RankState {
  state: RegimentState;
  general: boolean;
}

export interface ReportEntry {
  step: number;
  text: string;
  side: 0 | 1 | null;
}

/** Follow changes in the presented frame, so the report never gives away the
 * end of a simulation day before the animation has reached it. */
export class BattleReport {
  private id: Id | null = null;
  private phase: Battle['phase'] | null = null;
  private previous = new Map<Id, RankState>();
  private last = -1;
  private message: ReportEntry | null = null;
  private priority = 0;

  constructor(private readonly onCue?: (cue: BattleCue) => void) {}

  reset(): void {
    this.id = null;
    this.phase = null;
    this.previous.clear();
    this.last = -1;
    this.message = null;
    this.priority = 0;
  }

  update(b: Battle, names: [string, string]): ReportEntry {
    if (b.id !== this.id || b.step < this.last) this.reset();
    if (this.message && this.last === b.step) return this.message;
    this.id = b.id;
    const initial = this.last === -1;
    this.last = b.step;
    const fresh = !this.message || b.step - this.message.step >= 9;
    let best = fresh ? 0 : this.priority;
    let next: ReportEntry | null = null;
    let cue: BattleCue | undefined;
    const offer = (priority: number, side: 0 | 1 | null, text: string, sound?: BattleCue) => {
      if (priority <= best) return;
      best = priority;
      cue = sound;
      next = { step: b.step, text, side };
    };

    let fighting = 0;
    const fallingBack: [number, number] = [0, 0];
    for (const r of b.regiments) {
      const prior = this.previous.get(r.id);
      if (r.state === 'melee') fighting++;
      if (r.state === 'routing') fallingBack[r.side] += r.men;
      if (!prior && !initial) offer(7, r.side, names[r.side] + ' brings up reinforcements');
      if (prior) {
        if (prior.general && !r.hasGeneral) offer(9, r.side, names[r.side] + ' loses its commander');
        if (prior.state !== r.state) {
          const unit = names[r.side] + ' · ' + regimentKindName(r);
          if (r.state === 'routing') offer(5, r.side, unit + ' breaking away', 'retreat');
          else if (prior.state === 'routing' && r.state !== 'gone') offer(6, r.side, unit + ' rallying', 'rally');
          else if (r.state === 'charging') offer(3, r.side, unit + ' charging', 'charge');
          else if (r.state === 'gone' && r.men > 0) offer(4, r.side, unit + ' withdrawn');
        }
        prior.state = r.state;
        prior.general = r.hasGeneral;
      } else this.previous.set(r.id, { state: r.state, general: r.hasGeneral });
    }
    if (b.phase === 'over') {
      offer(100, b.winner, phaseCaption(b, b.winner === null ? undefined : names[b.winner]), b.winner === null ? 'draw' : 'victory');
    } else if (b.phase === 'rout' && this.phase !== 'rout') {
      const share0 = fallingBack[0] / Math.max(1, sideMen(b, 0));
      const share1 = fallingBack[1] / Math.max(1, sideMen(b, 1));
      const s = Math.max(share0, share1) < 0.75 || share0 === share1 ? null : share0 > share1 ? 0 : 1;
      offer(8, s, s === null ? 'The lines are breaking' : names[s] + ' is falling back', 'retreat');
    } else if (this.phase !== b.phase) {
      offer(4, null, b.phase === 'skirmish' ? 'The first exchanges' : phaseCaption(b),
        b.phase === 'clash' ? 'clash' : b.phase === 'skirmish' ? 'contact' : undefined);
    }
    if (fresh) {
      const weak = sideMorale(b, 0) < sideMorale(b, 1) ? 0 : 1;
      const fleeing = fallingBack[0] > fallingBack[1] ? 0 : 1;
      if (fallingBack[fleeing] > 0) offer(initial ? 5 : 2, fleeing, names[fleeing] + ' · ' + fallingBack[fleeing].toLocaleString('en-US') + ' retreating');
      if (sideMen(b, weak) > 0 && sideMorale(b, weak) < 35) offer(2, weak, names[weak] + ' is wavering');
      if (fighting > 1) offer(1, null, fighting + ' formations in close combat');
      offer(1, null, phaseCaption(b));
    }
    this.phase = b.phase;
    if (next) {
      this.message = next;
      this.priority = best;
      // Rebuilding the view on a seek must never trigger a burst of sounds.
      if (!initial && cue) this.onCue?.(cue);
    }
    return this.message!;
  }
}

export function battleOutcome(b: Battle, names: [string, string]): string {
  if (b.winner === null) return 'The armies disengaged';
  const other = b.winner === 0 ? 1 : 0;
  const safe = sideWithdrawn(b, other);
  if (safe > 0) return names[other] + ' withdrew with ' + safe.toLocaleString('en-US') + (safe === 1 ? ' survivor' : ' survivors');
  if (sideLosses(b, other) > 0) return names[other] + ' lost its entire force';
  return names[b.winner] + ' secured the field';
}
