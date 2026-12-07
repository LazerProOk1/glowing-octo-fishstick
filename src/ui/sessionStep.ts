import { rollChoice } from '../game/choices';
import { pushEvents, stepEconomy, type Economy } from '../game/economy';
import { discoverFinds } from '../game/finds';
import { scoutEyes, stepScouts, type Scouts } from '../game/scouts';
import { stepSettlers, type Settlers } from '../game/settlers';
import { sameVisibility, updateVisibility } from '../game/visibility';
import type { World } from '../sim/world/types';

export interface DayState {
  eco: Economy;
  vis: Uint8Array;
  scouts: Scouts;
  settlers: Settlers | null;
}

/** One game day: economy, settlers, scouts, fog and finds, then a choice at a new month. */
export function stepDay(state: DayState, world: World, tick: number): DayState {
  let { eco, vis, scouts, settlers } = state;
  const month = eco.monthsRun;
  eco = stepEconomy(eco, world, tick);
  const count = eco.provinces.length;
  if (settlers !== null) {
    const settled = stepSettlers(eco, world, vis, settlers, tick);
    eco = settled.eco;
    settlers = settled.group;
  }
  if (scouts.list.length > 0) {
    const stepped = stepScouts(scouts, world, vis, tick);
    scouts = stepped.scouts;
    eco = pushEvents(eco, stepped.events);
  }
  if (scouts.list.length > 0 || eco.provinces.length !== count) {
    const seen = updateVisibility(world, vis, eco.provinces.map(({ id }) => id), scoutEyes(scouts));
    if (!sameVisibility(vis, seen)) eco = discoverFinds(eco, world, seen, tick);
    vis = seen;
  }
  if (eco.monthsRun !== month) eco = rollChoice(eco, { world, tick, scouts: scouts.list.length });
  return { eco, vis, scouts, settlers };
}
