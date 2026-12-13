import { DIRECTIONS, TECHNOLOGIES, techDef, type DirectionId, type TechId } from '../../content/technologies';
import { effectiveCost } from './speed';
import { canResearch, selectResearch, type ResearchState } from './state';

export function autoContinuationEnabled(state: ResearchState): boolean {
  return state.autoContinue !== false;
}

/** Prefer unfinished work, then the least remaining cost; catalog order breaks ties. */
export function nextResearchCandidate(state: ResearchState, direction: DirectionId): TechId | null {
  let best: TechId | null = null;
  let bestProgress = false;
  let bestWork = Infinity;
  for (const def of TECHNOLOGIES) {
    if (def.direction !== direction || !canResearch(state, def.id)) continue;
    const progress = state.progress[def.id] ?? 0;
    const work = Math.max(0, effectiveCost(state, def.id) - progress);
    const started = progress > 0;
    if (best === null || (started && !bestProgress) || (started === bestProgress && work < bestWork)) {
      best = def.id; bestProgress = started; bestWork = work;
    }
  }
  return best;
}

/** Only completed orders continue: an initial empty or explicitly paused slot is not restarted.
 * Like AI orders, these choices are made AFTER the monthly research step, without extra points.
 */
export function continueResearch(state: ResearchState, completed: readonly TechId[]): ResearchState {
  if (!autoContinuationEnabled(state)) return state;
  if (!completed.length && !state.autoWaiting?.length) return state;
  let next = state;
  const waiting = new Set([...(state.autoWaiting ?? []), ...completed.map(id => techDef(id).direction)]);
  for (const direction of DIRECTIONS) {
    if (!waiting.has(direction)) continue;
    if (next.active[direction] !== null) { waiting.delete(direction); continue; }
    const candidate = nextResearchCandidate(next, direction);
    if (candidate) {
      next = selectResearch(next, direction, candidate) ?? next;
      waiting.delete(direction);
    } else if (TECHNOLOGIES.every(t => t.direction !== direction || next.completed[t.id] !== undefined)) {
      waiting.delete(direction);
    }
  }
  const result = { ...next };
  if (waiting.size) result.autoWaiting = DIRECTIONS.filter(d => waiting.has(d));
  else delete result.autoWaiting;
  return result;
}
