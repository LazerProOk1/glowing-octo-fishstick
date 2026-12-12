import { MinHeap } from '../sim/world/minHeap';
import type { World } from '../sim/world/types';
import { pushEvents, type Economy } from './economy';
import type { GameEvent } from './events';
import { isVisible, updateVisibility } from './visibility';

export const SCOUT_FOOD = 3000, SCOUT_POP = 1, MAX_SCOUTS = 2;

export interface Scout {
  id: number;
  province: number;
  next: number | null;
  progress: number;
  path: number[];
  target: number | null;
  auto: boolean;
  /** Last automatic search found no reachable unknown land. Absent in older saves. */
  exhausted?: boolean;
}

export interface Scouts { list: Scout[]; nextId: number }
export type HireError = 'notOwn' | 'noFood' | 'noPeople' | 'limit';

export function newScouts(): Scouts {
  return { list: [], nextId: 1 };
}

export function travelDays(world: World, province: number): number {
  const land = world.provinces[province];
  if (!land?.isLand) return Infinity;
  return world.biomes.find((biome) => biome.id === land.biome)?.economy?.travelDays ?? 3;
}

/** Dijkstra, stopping at the cheapest matching province (then the lowest id). */
function searchPath(world: World, from: number, goal: (id: number) => boolean, vis?: Uint8Array): number[] | null {
  if (!world.provinces[from]?.isLand) return null;
  const distance = new Float64Array(world.provinces.length).fill(Infinity);
  const previous = new Int32Array(world.provinces.length);
  const frontier = new MinHeap(16);
  distance[from] = 0;
  frontier.push(0, from);
  while (frontier.size) {
    const id = frontier.pop();
    const cost = frontier.lastKey;
    if (cost !== distance[id]) continue;
    if (goal(id)) {
      const path: number[] = [];
      for (let step = id; step !== from; step = previous[step]!) path.push(step);
      return path.reverse();
    }
    for (const neighbor of world.provinces[id]!.neighbors) {
      if (vis && !isVisible(vis, neighbor)) continue;
      const candidate = cost + travelDays(world, neighbor);
      // Equal-cost predecessors have equal distances, so the heap visits the lower id first.
      if (candidate >= distance[neighbor]! || !Number.isFinite(candidate)) continue;
      distance[neighbor] = candidate;
      previous[neighbor] = id;
      frontier.push(candidate, neighbor);
    }
  }
  return null;
}

export function findPath(world: World, from: number, to: number, vis?: Uint8Array): number[] | null {
  if ((vis && !isVisible(vis, to)) || !world.provinces[to]?.isLand) return null;
  return searchPath(world, from, (id) => id === to, vis);
}

export function hireScout(eco: Economy, scouts: Scouts, province: number, tick: number): { eco: Economy; scouts: Scouts } | HireError {
  const owned = eco.provinces.find((entry) => entry.id === province);
  if (!owned) return 'notOwn';
  if (eco.food < SCOUT_FOOD) return 'noFood';
  if (owned.pop - SCOUT_POP < 2) return 'noPeople';
  if (scouts.list.length >= MAX_SCOUTS) return 'limit';

  const scout: Scout = { id: scouts.nextId, province, next: null, progress: 0, path: [], target: null, auto: false };
  const nextEco = {
    ...eco,
    food: eco.food - SCOUT_FOOD,
    provinces: eco.provinces.map((entry) => entry === owned ? { ...entry, pop: entry.pop - SCOUT_POP } : entry),
  };
  return {
    eco: pushEvents(nextEco, [{ kind: 'scoutHired', province, tick }]),
    scouts: { list: [...scouts.list, scout], nextId: scouts.nextId + 1 },
  };
}

function withRoute(scout: Scout, route: readonly number[], auto: boolean): Scout {
  return {
    ...scout,
    next: route[0] ?? null,
    progress: route[0] === scout.next ? scout.progress : 0,
    path: route.slice(1),
    target: route[route.length - 1] ?? null,
    auto,
  };
}

export function orderScout(scouts: Scouts, world: World, id: number, target: number, vis?: Uint8Array): Scouts | null {
  const scout = scouts.list.find((entry) => entry.id === id);
  if (!scout) return null;
  const route = findPath(world, scout.province, target, vis);
  if (route === null) return null;
  return { ...scouts, list: scouts.list.map((entry) => entry === scout ? withRoute(scout, route, false) : entry) };
}

export function setScoutAuto(scouts: Scouts, id: number, on: boolean): Scouts {
  const scout = scouts.list.find((entry) => entry.id === id);
  if (!scout || scout.auto === on) return scouts;
  return { ...scouts, list: scouts.list.map((entry) => entry === scout ? withRoute(scout, [], on) : entry) };
}

export function scoutNeedsOrder({ auto, next, exhausted }: Scout): boolean {
  return !auto && next === null && exhausted !== true;
}

/** One game day: plan idle routes, move, then retarget with all of today's discoveries. */
export function stepScouts(scouts: Scouts, world: World, vis: Uint8Array, tick: number): { scouts: Scouts; events: GameEvent[] } {
  const events: GameEvent[] = [];
  let exhausted = false;
  // Auto scouts spread out: a province another scout is already heading for is not a goal.
  const pickRoute = (scout: Scout, known: Uint8Array, others: readonly Scout[]): Scout => {
    const claimed = new Set(others.filter((o) => o.id !== scout.id && o.target !== null).map((o) => o.target!));
    let reachableClaim = false;
    const route = searchPath(world, scout.province, (id) => {
      if (isVisible(known, id)) return false;
      if (!claimed.has(id)) return true;
      reachableClaim = true;
      return false;
    });
    if (route) return { ...withRoute(scout, route, true), exhausted: false };
    // Keep auto enabled if another scout is covering the last reachable unknown land.
    if (reachableClaim) {
      return scout.next === null && scout.exhausted !== true ? scout : { ...withRoute(scout, [], true), exhausted: false };
    }
    exhausted ||= scout.exhausted !== true;
    return { ...withRoute(scout, [], false), exhausted: true };
  };

  // Only known/unknown matters here; vis already includes old sightings and owned provinces.
  const knownFrom = (list: Scout[]): Uint8Array =>
    updateVisibility(world, vis, [], list.map(({ province }) => province));
  const isIdleAuto = (scout: Scout): boolean => scout.auto && scout.next === null;
  let ready = scouts.list;
  if (ready.some(isIdleAuto)) {
    const known = knownFrom(ready);
    for (const [index, scout] of ready.entries()) {
      if (isIdleAuto(scout)) ready = ready.map((entry, i) => (i === index ? pickRoute(scout, known, ready) : entry));
    }
  }

  const moved = ready.map((scout): Scout => {
    const { next, path, target } = scout;
    if (next === null) return scout;
    const progress = scout.progress + 1;
    if (progress < travelDays(world, next)) return { ...scout, progress };
    if (!scout.auto && next === target) events.push({ kind: 'scoutArrived', province: next, tick });
    return { ...scout, province: next, next: path[0] ?? null, progress: 0, path: path.slice(1), target: path.length ? target : null };
  });

  const arrivedAuto = (scout: Scout, index: number): boolean =>
    scout.auto && scout.province !== ready[index]!.province;
  let list = moved;
  if (moved.some(arrivedAuto)) {
    const known = knownFrom(moved);
    list = moved;
    for (const [index, scout] of moved.entries()) {
      if (arrivedAuto(scout, index) && (scout.target === null || isVisible(known, scout.target))) {
        list = list.map((entry, i) => (i === index ? pickRoute(scout, known, list) : entry));
      }
    }
  }
  if (exhausted && !list.some(({ auto }) => auto)) events.push({ kind: 'mapExplored', tick });
  return { scouts: { ...scouts, list }, events };
}

export function scoutEyes(scouts: Scouts): number[] {
  return scouts.list.map(({ province }) => province);
}

export function daysLeft(scouts: Scouts, world: World, id: number): number {
  const scout = scouts.list.find((entry) => entry.id === id);
  if (!scout || scout.next === null) return 0;
  return scout.path.reduce((days, step) => days + travelDays(world, step), travelDays(world, scout.next) - scout.progress);
}
