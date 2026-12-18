import { EXPLORED, VISIBLE } from '../game/visibility';

/** Duration of a fog fade across the full range, ms. */
export const FOG_FADE_MS = 1500;
export const EXPLORED_LEVEL = 150;

/**
 * Render-only smooth fog: each province moves toward its target at a constant rate.
 * Levels stay fractional internally; `step` reports only changes to the rounded bytes.
 */
export class FogFade {
  private readonly to: Uint8Array;
  private readonly cur: Float64Array;
  private readonly active: number[] = [];

  constructor(
    readonly count: number,
    private readonly durationMs = FOG_FADE_MS,
  ) {
    this.to = new Uint8Array(count);
    this.cur = new Float64Array(count);
  }

  /** Updates the targets without resetting the current levels. */
  setTarget(vis: Uint8Array): void {
    if (vis.length !== this.count) throw new Error(`visibility length ${vis.length} != ${this.count} provinces`);
    this.active.length = 0;
    for (let id = 0; id < this.count; id++) {
      const target = vis[id] === VISIBLE ? 255 : vis[id] === EXPLORED ? EXPLORED_LEVEL : 0;
      this.to[id] = target;
      if (this.cur[id] !== target) this.active.push(id);
    }
  }

  /** Advances time; calls write(id, level) for changed provinces. Returns whether anything changed. */
  step(dtMs: number, write: (id: number, level: number) => void): boolean {
    if (this.active.length === 0) return false;
    const distance = Math.max(0, dtMs) * 255 / this.durationMs;
    let remaining = 0;
    let changed = false;
    for (const id of this.active) {
      const current = this.cur[id]!;
      const target = this.to[id]!;
      const next = current < target ? Math.min(target, current + distance) : Math.max(target, current - distance);
      this.cur[id] = next;
      if (next !== target) this.active[remaining++] = id;
      const level = Math.round(next);
      if (level === Math.round(current)) continue;
      write(id, level);
      changed = true;
    }
    this.active.length = remaining;
    return changed;
  }

  /** Use existing knowledge immediately on load; never animate it as a new discovery. */
  settle(write: (id: number, level: number) => void): void {
    this.step(this.durationMs, write);
  }

  /** Whether an animation is in progress. */
  get busy(): boolean {
    return this.active.length > 0;
  }
}
