import type { BattleReviewDay, BattleTimeline } from '../core/api';
import { battleDay, BATTLE_STEPS_PER_DAY } from '../core/constants';
import type { Battle, BattleSide, Id, World } from '../core/types';

const MAX_FRAMES = 30 * BATTLE_STEPS_PER_DAY + 1;
const MAX_LIVE_RATE = 12;

function copySide(side: BattleSide): BattleSide {
  return { ...side, armyIds: side.armyIds.slice() };
}

function snapshot(b: Battle): Battle {
  // Volley records are append-only. Regiments and side totals, in contrast, mutate every step.
  return {
    ...b,
    sides: [copySide(b.sides[0]), copySide(b.sides[1])],
    volleys: b.volleys.slice(),
    regiments: b.regiments.map(r => ({ ...r })),
  };
}

/** One field's snapshots, shared by the live map, Watch and sandbox playback. */
class BattleTrack {
  private frames: Battle[];
  private tick: number;
  visible = false;
  private cursor = 0;
  private replaying = false;
  private source: Battle | null = null;
  private sample: Battle | null = null;
  current: Battle | null = null;

  constructor(b: Battle, tick: number) {
    this.frames = [snapshot(b)];
    this.tick = tick;
  }

  record(b: Battle, tick: number, watched: boolean): void {
    const last = this.frames[this.frames.length - 1];
    if (last?.step === b.step && b.endTick !== null) {
      // Ending a war between steps can close the field without another movement.
      this.frames[this.frames.length - 1] = snapshot(b);
      return;
    }
    if (!last || last.step + 1 !== b.step) {
      this.frames.length = 0;
      this.cursor = 0;
    } else if (this.tick !== tick) {
      // Live playback stays within a single day, even if several ticks were run.
      if (!watched) this.frames = [last];
      this.cursor = this.frames.length - 1;
    }
    this.tick = tick;
    this.frames.push(snapshot(b));
    if (this.frames.length > MAX_FRAMES) {
      this.frames.shift();
      this.cursor = Math.max(0, this.cursor - 1);
    }
  }

  timeline(): BattleTimeline | null {
    const last = this.frames.length - 1;
    if (last < 1 || this.frames[last].endTick === null) return null;
    return { last, position: Math.min(last, this.cursor), replaying: this.replaying };
  }

  review(): BattleReviewDay[] {
    if (!this.timeline()) return [];
    // A campaign can join on any day. Start at the recorded totals, so earlier
    // losses never appear as a spike at the left edge of the replay.
    const days: BattleReviewDay[] = [];
    for (let i = 1; i < this.frames.length; i++) {
      const previous = this.frames[i - 1], current = this.frames[i];
      const day = battleDay(current.step);
      let entry = days[days.length - 1];
      if (!entry || entry.day !== day) {
        entry = { day, position: i - 1, losses: [0, 0] };
        days.push(entry);
      }
      for (const side of [0, 1] as const) {
        entry.losses[side] += Math.max(0, current.sides[side].losses - previous.sides[side].losses);
      }
    }
    return days;
  }

  seek(position: number): void {
    const timeline = this.timeline();
    if (!timeline || !Number.isFinite(position)) return;
    this.cursor = Math.max(0, Math.min(timeline.last, position));
    this.replaying = this.cursor < timeline.last;
    this.present();
  }

  advance(live: Battle, dt: number, daysPerSecond: number): void {
    const last = this.frames[this.frames.length - 1];
    if (!last || live.step !== last.step || live.endTick !== last.endTick || this.frames.length < 2) {
      this.current = null;
      return;
    }
    // Fast-forward skips old live frames. Reviewing never advances the simulation.
    if (this.replaying) daysPerSecond = Math.min(daysPerSecond, 3);
    if (daysPerSecond > MAX_LIVE_RATE) this.cursor = this.frames.length - 1;
    else this.cursor = Math.min(this.frames.length - 1, this.cursor + Math.max(0, dt * daysPerSecond * BATTLE_STEPS_PER_DAY));
    this.present();
  }

  private present(): void {
    const i = Math.floor(this.cursor);
    if (i >= this.frames.length - 1) {
      this.replaying = false;
      this.current = null;
      return;
    }
    const a = this.frames[i], b = this.frames[i + 1];
    if (a !== this.source || !this.sample) {
      this.source = a;
      this.sample = snapshot(a);
    }
    const t = this.cursor - i;
    this.current = this.sample;
    for (let j = 0; j < a.regiments.length; j++) {
      const p = a.regiments[j];
      const q = b.regiments[j]?.id === p.id ? b.regiments[j] : b.regiments.find(r => r.id === p.id);
      if (!q || p.state === 'gone') continue;
      const out = this.sample.regiments[j];
      out.x = p.x + (q.x - p.x) * t;
      out.y = p.y + (q.y - p.y) * t;
      const turn = q.facing - p.facing;
      out.facing = p.facing + Math.atan2(Math.sin(turn), Math.cos(turn)) * t;
      out.frontage = p.frontage + (q.frontage - p.frontage) * t;
      out.morale = p.morale + (q.morale - p.morale) * t;
      out.fatigue = p.fatigue + (q.fatigue - p.fatigue) * t;
    }
  }

  releaseHistory(): void {
    const drop = this.frames.length - BATTLE_STEPS_PER_DAY - 1;
    if (drop > 0) {
      this.frames.splice(0, drop);
      this.cursor = Math.max(0, this.cursor - drop);
    }
  }
}

/** Only Watch keeps a reviewable history. Other close-up fights buffer the next
 * day's motion while visible, without ever putting the world in replay mode. */
export class BattlePlayback {
  private id: Id | null = null;
  private tracks = new Map<Id, BattleTrack>();
  private rate = 0;
  /** At a day boundary the exact pose can be the live world object. Keep
   * the same motion model there as on the surrounding fractional frames. */
  get usesSteps(): boolean { return this.rate <= MAX_LIVE_RATE; }
  /** The exact fields to draw, including the final moments of a live engagement. */
  readonly fields: Battle[] = [];
  /** Sites whose post-battle fires must wait for the last displayed step. */
  readonly finishing: Battle[] = [];

  constructor(private world: World) {}

  watch(id: Id | null): void {
    if (id === this.id) return;
    // Retain a visible field's current sub-step when switching into Watch.
    // Leaving a finished replay must immediately release its historical pose.
    if (this.id !== null) {
      const previous = this.selected;
      if (!previous?.visible || this.world.battles.get(this.id)?.endTick !== null) this.tracks.delete(this.id);
      else previous.releaseHistory();
    }
    this.id = id;
    if (id === null || this.tracks.has(id)) return;
    const b = this.world.battles.get(id);
    if (b) this.tracks.set(id, new BattleTrack(b, this.world.tick));
  }

  /** The battlefield already culls by camera and zoom. Reuse its visible set
   * rather than projecting every formation a second time to decide what to cache. */
  visible(drawn: readonly { battle: Battle }[], detailed: boolean): void {
    const animate = detailed && this.usesSteps;
    for (const track of this.tracks.values()) track.visible = false;
    if (animate) for (const { battle } of drawn) {
      if (battle.endTick !== null) continue;
      let track = this.tracks.get(battle.id);
      if (!track) {
        track = new BattleTrack(battle, this.world.tick);
        this.tracks.set(battle.id, track);
      }
      track.visible = true;
    }
    for (const [id, track] of this.tracks) {
      if (id !== this.id && !track.visible) this.tracks.delete(id);
    }
  }

  record(b: Battle): void {
    this.tracks.get(b.id)?.record(b, this.world.tick, b.id === this.id);
  }

  advance(dt: number, daysPerSecond: number): void {
    this.rate = daysPerSecond;
    this.fields.length = this.finishing.length = 0;
    for (const raw of this.world.battles.values()) {
      const track = this.tracks.get(raw.id);
      track?.advance(raw, dt, daysPerSecond);
      const b = track?.current ?? raw;
      if (b.endTick === null || raw.id === this.id) this.fields.push(b);
      if (raw.endTick !== null && b.endTick === null) this.finishing.push(b);
    }
    if (this.id !== null && !this.world.battles.has(this.id)) this.watch(null);
  }

  private get selected(): BattleTrack | undefined {
    return this.id === null ? undefined : this.tracks.get(this.id);
  }

  timeline(): BattleTimeline | null { return this.selected?.timeline() ?? null; }
  review(): BattleReviewDay[] { return this.selected?.review() ?? []; }
  seek(position: number): void { this.selected?.seek(position); }

  get current(): Battle | null { return this.selected?.current ?? null; }
  get watching(): Battle | undefined { return this.id === null ? undefined : this.view(this.id); }

  view(id: Id): Battle | undefined {
    const b = this.world.battles.get(id);
    return b && (this.tracks.get(id)?.current ?? b);
  }
}
