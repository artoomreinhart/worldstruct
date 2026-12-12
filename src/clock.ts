/** Separate wall time for the performance display from the clamped animation step.
 * Only a short, bounded simulation backlog is useful after an expensive frame. */
export class FrameClock {
  private last: number | null = null;
  private frames = 0;
  private ticks = 0;
  private elapsed = 0;
  private debt = 0;
  fps = 0;
  tps = 0;

  reset(): void {
    this.last = null;
    this.frames = this.ticks = this.elapsed = this.debt = 0;
    this.fps = this.tps = 0;
  }

  clearDebt(): void {
    this.debt = 0;
  }

  advance(now: number, rate: number, step: () => void, stop?: () => boolean): number {
    const dt = this.last === null ? 0 : Math.max(0, (now - this.last) / 1000);
    this.last = now;
    if (dt && rate > 0) {
      const unlimited = rate === Infinity;
      this.debt = unlimited ? 1 : Math.min(this.debt + rate * dt, rate * 0.25 + 1);
      const deadline = performance.now() + (unlimited ? 30 : rate > 150 ? 24 : 12);
      // The tick cap also protects environments with a frozen or coarse performance timer.
      for (let n = 0; this.debt >= 1; n++) {
        if (!unlimited) this.debt--;
        step();
        this.ticks++;
        if (stop?.()) {
          this.debt = 0;
          break;
        }
        if (performance.now() >= deadline || n >= 599) {
          this.debt = Math.min(this.debt, 1);
          break;
        }
      }
    } else this.debt = 0;
    if (dt) {
      this.frames++;
      this.elapsed += dt;
      if (this.elapsed >= 1) {
        this.fps = this.frames / this.elapsed;
        this.tps = this.ticks / this.elapsed;
        this.frames = this.ticks = this.elapsed = 0;
      }
    }
    return Math.min(0.1, dt);
  }
}
