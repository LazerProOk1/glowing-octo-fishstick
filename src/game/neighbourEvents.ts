import { createRng } from '../sim/rng';
import type { World } from '../sim/world/types';
import { slotCount } from './buildings';
import { civilianChoiceReady, choiceOptions, isNeighbourChoiceId, type NeighbourChoiceId, type PendingChoice } from './choices';
import { defaultWay, FOOD_PER_PERSON, foodCap, totalPop, type Economy } from './economy';
import { SETTLER_POP } from './settlers';
import type { Tribe } from './tribes';

export { NEIGHBOUR_CHOICE_IDS, isNeighbourChoiceId, type NeighbourChoiceId } from './choices';

const MAX_DISTANCE = 6;
const REPEAT_MONTHS = 12;

interface Reach {
  distance: number;
  home: number;
}

/** Nearest player settlement within six land borders; sorted sources break equal-distance ties. */
function nearbyLand(eco: Economy, world: World): ReadonlyMap<number, Reach> {
  const queue = eco.provinces.map(({ id }) => id).sort((a, b) => a - b);
  const reach = new Map(queue.map((home) => [home, { distance: 0, home }]));
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    const { distance, home } = reach.get(id)!;
    if (distance === MAX_DISTANCE) break;
    for (const next of world.provinces[id]?.neighbors ?? []) {
      if (!world.provinces[next]?.isLand || reach.has(next)) continue;
      reach.set(next, { distance: distance + 1, home });
      queue.push(next);
    }
  }
  return reach;
}

function nearestHome(tribe: Tribe, land: ReadonlyMap<number, Reach>): number | undefined {
  let best: Reach | undefined;
  for (const { id } of tribe.eco.provinces) {
    const candidate = land.get(id);
    if (candidate && (!best || candidate.distance < best.distance
      || (candidate.distance === best.distance && candidate.home < best.home))) best = candidate;
  }
  return best?.home;
}

function disputeSite(world: World, tribe: Tribe, land: ReadonlyMap<number, Reach>, busy: ReadonlySet<number>): number | undefined {
  let site: number | undefined;
  for (const { id } of tribe.eco.provinces) {
    for (const target of world.provinces[id]?.neighbors ?? []) {
      if (land.get(target)?.distance !== 1 || busy.has(target) || (site !== undefined && target >= site)) continue;
      const province = world.provinces[target];
      if (!province?.isLand || !world.biomes.some(({ id, economy }) => id === province.biome && (economy?.capacity ?? 0) > 0)) {
        continue;
      }
      site = target;
    }
  }
  return site;
}

/** Roll once per player month, after settling and contacts, before the ordinary choice roll. */
export function rollNeighbourChoice(
  eco: Economy, tribes: readonly Tribe[], world: World, tick: number, busyTargets: Iterable<number> = [],
): Economy {
  if (eco.pending !== null || (eco.pendingContacts?.length ?? 0) > 0 || !civilianChoiceReady(eco) || !tribes.some(({ met }) => met)) return eco;
  const rng = createRng(`${eco.seed}#neighbour#${eco.monthsRun}`);
  if (rng.int(0, 8) !== 0) return eco;

  const land = nearbyLand(eco, world);
  const busy = new Set(busyTargets);
  for (const { eco: tribeEco, settlers, reservations } of tribes) {
    for (const { id } of tribeEco.provinces) busy.add(id);
    for (const { target } of settlers) busy.add(target);
    for (const [id, expires] of Object.entries(reservations ?? {})) {
      if (expires > eco.monthsRun) busy.add(Number(id));
    }
  }

  const pending: PendingChoice[] = [];
  for (const tribe of tribes) {
    if (!tribe.met) continue;
    const home = nearestHome(tribe, land);
    if (home === undefined) continue;
    const history = tribe.neighbourMonths ?? {};
    const eligible = (id: NeighbourChoiceId): boolean => {
      const last = history[id];
      return last === undefined || (id !== 'marriage' && eco.monthsRun - last >= REPEAT_MONTHS);
    };
    const common = { tick, tribe: tribe.id, month: eco.monthsRun };
    if (eligible('famineRequest') && (eco.season === 'winter' || eco.season === 'spring')
      && tribe.eco.food < 2 * FOOD_PER_PERSON * totalPop(tribe.eco)) {
      pending.push({ ...common, id: 'famineRequest', province: null });
    }
    if (eligible('borderDispute')) {
      const province = disputeSite(world, tribe, land, busy);
      if (province !== undefined) pending.push({
        ...common, id: 'borderDispute', province, settleWay: defaultWay(world, province),
        settleSlots: slotCount(world.provinces[province]!.cellCount, SETTLER_POP),
      });
    }
    if (eligible('defectors') && (tribe.attitude <= -10 || tribe.eco.unrest)) {
      pending.push({ ...common, id: 'defectors', province: home, people: rng.int(8, 16) });
    }
    if (!tribe.kin && eligible('marriage') && tribe.attitude >= 30) {
      pending.push({ ...common, id: 'marriage', province: null });
    }
  }
  return pending.length === 0 ? eco : { ...eco, pending: pending[rng.int(0, pending.length)]! };
}

/** Call only after resolveChoice succeeds; the session applies the economy and tribe changes together. */
export function applyNeighbourChoice(tribes: readonly Tribe[], pending: PendingChoice, index: number): Tribe[] {
  const { id, month, province, settleWay, settleSlots } = pending;
  if (!isNeighbourChoiceId(id) || month === undefined) return tribes as Tribe[];
  const effect = choiceOptions(pending)[index];
  if (effect === undefined || !tribes.some((tribe) => tribe.id === pending.tribe && tribe.met)) return tribes as Tribe[];
  return tribes.map((tribe) => {
    if (tribe.id !== pending.tribe) return tribe;
    const { eco } = tribe;
    const next: Tribe = {
      ...tribe,
      attitude: Math.max(-100, Math.min(100, tribe.attitude + (effect.attitude ?? 0))),
      neighbourMonths: { ...tribe.neighbourMonths, [id]: month },
    };
    if (effect.grudge !== undefined) next.grudge = Math.max(0, (tribe.grudge ?? 0) + effect.grudge);
    if (effect.kin) {
      next.kin = true;
      next.grudge = 0;
    }
    if (id === 'famineRequest' && effect.food !== undefined) {
      next.eco = { ...eco, food: Math.max(eco.food, Math.min(foodCap(eco), eco.food - effect.food * 100)) };
    }
    if (province !== null && effect.reserve !== undefined) {
      next.reservations = { ...tribe.reservations, [province]: month + effect.reserve };
    }
    if (province !== null && effect.cede && settleWay !== undefined && settleSlots !== undefined) {
      next.eco = { ...eco, provinces: [...eco.provinces, {
        id: province, pop: SETTLER_POP, carry: 0, control: 75, settling: 6, way: settleWay,
        slots: Array.from({ length: settleSlots }, () => null),
      }] };
    }
    return next;
  });
}
