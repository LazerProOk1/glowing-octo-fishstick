import { stepTribes } from '../game/ai';
import { rollChoice } from '../game/choices';
import { checkContacts, nextQueuedContact, stepAttitude } from '../game/diplomacy';
import { pushEvents, stepEconomy, type Economy } from '../game/economy';
import { discoverFinds } from '../game/finds';
import { rollNeighbourChoice } from '../game/neighbourEvents';
import { ownersArray } from '../game/owners';
import { stepRelations } from '../game/raids';
import { scoutEyes, stepScouts, type Scouts } from '../game/scouts';
import { stepSecession } from '../game/secession';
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
  const previousTribes = tribes;
  const month = eco.monthsRun;
  eco = stepEconomy(eco, world, tick);
  const newMonth = eco.monthsRun !== month;
  if (newMonth) eco = nextQueuedContact(eco, tick);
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
  if (tribes.length > 0) {
    tribes = stepTribes(tribes, world, eco, vis, settlers, tick);
    if (newMonth) tribes = stepAttitude(tribes, world, eco, ownersArray({ eco, tribes, vis }));
  }
  if (newMonth && state.tribes !== undefined) {
    const beforeProvinces = eco.provinces.length;
    const seceded = stepSecession(eco, tribes, world, tick);
    eco = seceded.eco;
    tribes = seceded.tribes;
    if (eco.provinces.length !== beforeProvinces) {
      const own = new Set(eco.provinces.map(({ id }) => id));
      settlers = settlers.filter((group) => own.has(group.home));
      vis = updateVisibility(world, vis, eco.provinces.map(({ id }) => id), scoutEyes(scouts));
    }
  }
  if (tribes.length > 0) {
    const contacted = checkContacts(eco, tribes, vis, tick, world, previousTribes);
    eco = contacted.eco;
    tribes = contacted.tribes;
    if (contacted.vis !== vis) eco = discoverFinds(eco, world, contacted.vis, tick);
    vis = contacted.vis;
  }
  if (newMonth) {
    if (tribes.length > 0) ({ eco, tribes } = stepRelations({ eco, tribes, tick }, world));
    eco = rollNeighbourChoice(eco, tribes, world, tick, settlers.map(({ target }) => target));
    eco = rollChoice(eco, { world, tick, scouts: scouts.list.length });
  }
  return { eco, vis, scouts, settlers, tribes };
}

export function stepDays(
  state: DayState, world: World, startTick: number, ticks: number,
): DayState & { tribes: Tribe[] } {
  let day = { ...state, tribes: state.tribes ?? [] };
  for (let i = 1; i <= ticks; i++) day = stepDay(day, world, startTick + i);
  return day;
}
