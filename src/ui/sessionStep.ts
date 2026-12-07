import { stepTribes } from '../game/ai';
import { rollChoice } from '../game/choices';
import { pushEvents, stepEconomy, type Economy } from '../game/economy';
import { discoverFinds } from '../game/finds';
import { ownersArray } from '../game/owners';
import { scoutEyes, stepScouts, type Scouts } from '../game/scouts';
import { stepSettlers, type Settlers } from '../game/settlers';
import type { Tribe } from '../game/tribes';
import { sameVisibility, updateVisibility } from '../game/visibility';
import type { World } from '../sim/world/types';

export interface DayState {
  eco: Economy;
  vis: Uint8Array;
  scouts: Scouts;
  settlers: Settlers[];
  /** Simulations that only exercise the player may omit neighbours. */
  tribes?: Tribe[];
}

/** One game day: process the player first, then advance the neighbours. */
export function stepDay(state: DayState, world: World, tick: number): DayState & { tribes: Tribe[] } {
  let { eco, vis, scouts, settlers, tribes = [] } = state;
  const month = eco.monthsRun;
  eco = stepEconomy(eco, world, tick);
  const count = eco.provinces.length;
  if (settlers.length > 0) {
    const owners = tribes.length > 0 ? ownersArray({ eco, tribes, vis }) : undefined;
    const settled = stepSettlers(eco, world, vis, settlers, tick, owners);
    eco = settled.eco;
    settlers = settled.groups;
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
  if (tribes.length > 0) tribes = stepTribes(tribes, world, eco, vis, settlers, tick);
  return { eco, vis, scouts, settlers, tribes };
}
