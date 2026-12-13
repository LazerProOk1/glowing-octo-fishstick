import type { World } from '../sim/world/types';
import { MinHeap } from '../sim/world/minHeap';
import { settlerDays } from './settlers';

/** Cheapest owned route, with the same destination-based step cost as ordinary settlers. */
export function relocationRoute(world: World, from: number, safe: ReadonlySet<number>, goal: (id: number) => boolean): number[] | null {
  if (!world.provinces[from]?.isLand) return null;
  const distance = new Map<number, number>([[from, 0]]);
  const previous = new Map<number, number>();
  const heap = new MinHeap(16);
  heap.push(0, from);
  while (heap.size > 0) {
    const id = heap.pop();
    const cost = heap.lastKey;
    if (cost !== distance.get(id)) continue;
    if (safe.has(id) && goal(id)) {
      const path: number[] = [];
      for (let step = id; step !== from; step = previous.get(step)!) path.push(step);
      return path.reverse();
    }
    for (const n of world.provinces[id]?.neighbors ?? []) {
      if (!safe.has(n) || !world.provinces[n]?.isLand) continue;
      const next = cost + settlerDays(world, n);
      if (next >= (distance.get(n) ?? Infinity)) continue;
      distance.set(n, next);
      previous.set(n, id);
      heap.push(next, n);
    }
  }
  return null;
}
