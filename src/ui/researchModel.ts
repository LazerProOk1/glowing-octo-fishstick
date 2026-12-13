import { DIRECTIONS, type DirectionId } from '../content/technologies';
import { allocateCapacity } from '../game/tech/speed';
import type { Effort } from '../game/tech/state';

/** Adjust in five-percent units, using proportional redistribution and stable ties. */
export function adjustResearchEffort(effort: Effort, direction: DirectionId, delta: number): Effort {
  const target = Math.max(0, Math.min(100, effort[direction] + delta));
  const others = DIRECTIONS.filter((d) => d !== direction);
  const weights: Effort = { ...effort, [direction]: 0 };
  if (others.every((d) => weights[d] === 0)) for (const d of others) weights[d] = 1;
  const allocation = allocateCapacity((100 - target) / 5, weights);
  return { economy: allocation.economy * 5, society: allocation.society * 5, warfare: allocation.warfare * 5, [direction]: target };
}
