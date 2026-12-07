import type { World } from '../sim/world/types';
import type { Economy } from './economy';

const NEAR_RADIUS = 4;
const UPKEEP_PER_DISTANT_VILLAGE = 10; // Hundredths per month.

/** Villages outside the capital's four-step land radius, including unreachable villages. */
export function distantUpkeep({ provinces }: Pick<Economy, 'provinces'>, world: World): number {
  if (provinces.length < 2) return 0;
  const capital = provinces[0]!.id;
  const near = new Set([capital]);
  const queue = [capital];
  let head = 0;
  for (let depth = 0; depth < NEAR_RADIUS && head < queue.length; depth++) {
    const tail = queue.length;
    for (; head < tail; head++) {
      for (const id of world.provinces[queue[head]!]!.neighbors) {
        if (near.has(id) || !world.provinces[id]?.isLand) continue;
        near.add(id);
        queue.push(id);
      }
    }
  }
  return provinces.reduce((sum, { id }) => sum + (near.has(id) ? 0 : UPKEEP_PER_DISTANT_VILLAGE), 0);
}
