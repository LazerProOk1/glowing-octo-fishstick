import { MinHeap } from '../sim/world/minHeap';
import { BucketQueue } from './bucketQueue';
import { provinceOwnership } from './owners';
import type { World } from '../sim/world/types';
import type { Economy } from './economy';
import type { Tribe } from './tribes';

const BASE_STEP_DAYS = 4;
const RIVER_CROSSING_DAYS = 2;

// Reusable scratch buffers for Dijkstra so 4000-province pathfinding allocates zero large typed arrays.
let stampCounter = 1;
let stampBuf = new Uint32Array(0);
let distBuf = new Float64Array(0);
let prevBuf = new Int32Array(0);
/** Popped provinces of the current priority search (each settled once), copied out only when it runs out. */
let poppedBuf = new Int32Array(0);
const heap = new MinHeap(64);
const buckets = new BucketQueue();

/** The pop order of both queues is (days, id); buckets are faster when every step is a whole number of days. */
function startQueue(world: World): MinHeap | BucketQueue {
  if (stepTables.get(world)?.integral === true) {
    buckets.clear();
    return buckets;
  }
  heap.size = 0;
  return heap;
}

function ensureBuffers(size: number): void {
  if (stampBuf.length < size) {
    stampBuf = new Uint32Array(size);
    distBuf = new Float64Array(size);
    prevBuf = new Int32Array(size);
    poppedBuf = new Int32Array(size);
    stampCounter = 1;
    return;
  }
  stampCounter++;
  if (stampCounter === 0) {
    stampBuf.fill(0);
    stampCounter = 1;
  }
}

export function buildWarCheck(tribes: readonly Tribe[]): (a: number, b: number) => boolean {
  const playerWars = new Set<number>();
  const tribeWars = new Map<number, ReadonlySet<number>>();
  for (const tribe of tribes) {
    if (tribe.relation === 'war') playerWars.add(tribe.id);
    if (tribe.wars && tribe.wars.length > 0) tribeWars.set(tribe.id, new Set(tribe.wars));
  }
  return (a: number, b: number): boolean => {
    if (a === b || a === 0 || b === 0) return false;
    if (a === 1) return playerWars.has(b);
    if (b === 1) return playerWars.has(a);
    return tribeWars.get(a)?.has(b) === true;
  };
}

export function buildAllyCheck(tribes: readonly Tribe[]): (a: number, b: number) => boolean {
  const allyMap = new Map<number, ReadonlySet<number>>();
  for (const tribe of tribes) {
    if (tribe.allies && tribe.allies.length > 0) allyMap.set(tribe.id, new Set(tribe.allies));
  }
  return (a: number, b: number): boolean => {
    if (a === b || a === 0 || b === 0) return false;
    return allyMap.get(a)?.has(b) === true;
  };
}

export function areAtWar(a: number, b: number, tribes: readonly Tribe[]): boolean {
  if (a === b || a === 0 || b === 0) return false;
  if (a === 1) return tribes.some((tribe) => tribe.id === b && tribe.relation === 'war');
  if (b === 1) return tribes.some((tribe) => tribe.id === a && tribe.relation === 'war');
  const tribeA = tribes.find((tribe) => tribe.id === a);
  return tribeA?.wars?.includes(b) === true;
}

type ProvinceList = Economy['provinces'];

// Province lists are replaced, never edited in place, so a list's id set can be shared between days.
const idSets = new WeakMap<ProvinceList, Set<number>>();
const sharedIdSets = new WeakSet<ReadonlySet<number>>();

/** Cached id set of a province list (shared: read only). */
export function idSetOf(provinces: ProvinceList): Set<number> {
  let set = idSets.get(provinces);
  if (!set) {
    set = new Set(provinces.map(({ id }) => id));
    idSets.set(provinces, set);
    sharedIdSets.add(set);
  }
  return set;
}

/** Province id sets per owner. The sets are shared between calls for the same province list: read them only. */
export function buildOwnSets(
  eco: Pick<Economy, 'provinces'>,
  tribes: readonly Pick<Tribe, 'id' | 'eco'>[],
): Map<number, Set<number>> {
  const sets = new Map<number, Set<number>>();
  sets.set(1, idSetOf(eco.provinces));
  for (const tribe of tribes) sets.set(tribe.id, idSetOf(tribe.eco.provinces));
  return sets;
}

export function ownersFromState(
  eco: Pick<Economy, 'provinces'>,
  tribes: readonly Pick<Tribe, 'id' | 'eco'>[],
  provinceCount: number,
): Int16Array {
  return provinceOwnership(eco, tribes, provinceCount).owners.slice();
}

export function canEnterWith(
  owner: number,
  provinceId: number,
  world: World,
  owners: Int16Array,
  warCheck: (a: number, b: number) => boolean,
  allyCheck?: (a: number, b: number) => boolean,
): boolean {
  if (!world.provinces[provinceId]?.isLand) return false;
  const provOwner = owners[provinceId] ?? 0;
  return provOwner === 0 || provOwner === owner || warCheck(owner, provOwner)
    || (allyCheck ? allyCheck(owner, provOwner) : false);
}

export function canArmyEnter(
  owner: number,
  provinceId: number,
  world: World,
  owners: Int16Array,
  tribes: readonly Tribe[],
): boolean {
  return canEnterWith(owner, provinceId, world, owners, (a, b) => areAtWar(a, b, tribes));
}

/** True when the land border between `a` and `b` runs along a major river. */
export function isRiverEdge(world: World, a: number, b: number): boolean {
  const edges = world.edgesOf?.[a];
  if (!edges || !world.adjacency) return false;
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  for (const idx of edges) {
    const edge = world.adjacency[idx];
    if (edge && edge.a === lo && edge.b === hi) return edge.river;
  }
  return false;
}

/** Days needed for an army to step from `from` into `to` (exact integers). */
export function armyStepDays(world: World, from: number, to: number): number {
  const province = world.provinces[to];
  if (!province?.isLand) return Infinity;
  const biome = world.biomes.find((entry) => entry.id === province.biome);
  let days = BASE_STEP_DAYS;
  if (province.biome === 'mountains' || biome?.tags?.includes('mountain')) {
    days = 8;
  } else if (province.biome === 'hills' || biome?.tags?.includes('hill')) {
    days = 6;
  } else if (
    province.biome === 'forest'
    || province.biome === 'jungle'
    || province.biome === 'swamp'
    || province.biome === 'mushroom_forest'
    || province.biome === 'magic_forest'
  ) {
    days = 5;
  }
  return days + (isRiverEdge(world, from, to) ? RIVER_CROSSING_DAYS : 0);
}

interface StepTable {
  provinces: World['provinces'];
  biomes: World['biomes'];
  adjacency: World['adjacency'];
  edgesOf: World['edgesOf'];
  /** `armyStepDays(world, id, neighbors[k])` per province, aligned with its `neighbors`. */
  days: Float64Array[];
  /** Every finite step is a whole number of days, at least 1. */
  integral: boolean;
}

const stepTables = new WeakMap<World, StepTable>();

/** Step days to every neighbour, computed once per world by `armyStepDays` itself (rebuilt if the world's arrays are replaced). */
function stepTable(world: World): Float64Array[] {
  const cached = stepTables.get(world);
  if (
    cached && cached.provinces === world.provinces && cached.biomes === world.biomes
    && cached.adjacency === world.adjacency && cached.edgesOf === world.edgesOf
  ) return cached.days;
  const days = world.provinces.map((province, id) => (
    Float64Array.from(province.neighbors, (neighbor) => armyStepDays(world, id, neighbor))
  ));
  const integral = days.every(row => row.every(d => !Number.isFinite(d) || (Number.isInteger(d) && d >= 1)));
  stepTables.set(world, {
    provinces: world.provinces, biomes: world.biomes, adjacency: world.adjacency, edgesOf: world.edgesOf, days, integral,
  });
  return days;
}

/** Dijkstra shortest-days path over `neighbors` from `from` to the nearest province matching `goal`. */
export function findArmyPath(
  world: World,
  from: number,
  goal: number | ((id: number) => boolean),
  canEnter: (id: number) => boolean,
): number[] | null {
  if (!world.provinces[from]?.isLand) return null;
  const isGoal = typeof goal === 'number' ? (id: number) => id === goal : goal;
  if (typeof goal === 'number' && !world.provinces[goal]?.isLand) return null;
  if (isGoal(from)) return [];

  const days = stepTable(world);
  ensureBuffers(world.provinces.length);
  const stamp = stampCounter;
  const queue = startQueue(world);
  stampBuf[from] = stamp;
  distBuf[from] = 0;
  queue.push(0, from);

  while (queue.size > 0) {
    const id = queue.pop();
    const cost = queue.lastKey;
    if (stampBuf[id] !== stamp || cost !== distBuf[id]) continue;
    if (isGoal(id)) {
      const path: number[] = [];
      for (let step = id; step !== from; step = prevBuf[step]!) path.push(step);
      return path.reverse();
    }
    const neighbors = world.provinces[id]?.neighbors;
    if (!neighbors) continue;
    const stepDays = days[id]!;
    for (let k = 0; k < neighbors.length; k++) {
      const neighbor = neighbors[k]!;
      if (!canEnter(neighbor)) continue;
      const stepCost = stepDays[k]!;
      if (!Number.isFinite(stepCost)) continue;
      const candidate = cost + stepCost;
      if (stampBuf[neighbor] === stamp && candidate >= distBuf[neighbor]!) continue;
      stampBuf[neighbor] = stamp;
      distBuf[neighbor] = candidate;
      prevBuf[neighbor] = id;
      queue.push(candidate, neighbor);
    }
  }
  return null;
}

/**
 * One Dijkstra for several goals in priority order: goal `g` holds where `goalBits[id] & goalMasks[g]` is set
 * (index 0 is best). Pops follow exactly the order of `findArmyPath`, so the path for each goal is the one a
 * separate `findArmyPath` call would return; the result is the path of the best goal reachable at all.
 * `enterKnown` memoises `canEnter` (0 unknown, 1 yes, 2 no) and may be shared by searches with the same `canEnter`.
 * When the search runs out without reaching goal 0, `popped` (if given) holds every province reached from `from`.
 */
export function findArmyPathByPriority(
  world: World,
  from: number,
  goalBits: Uint8Array,
  goalMasks: readonly number[],
  canEnter: (id: number) => boolean,
  enterKnown: Uint8Array,
  popped?: number[],
): { path: number[]; goal: number } | null {
  if (goalMasks.length === 0 || !world.provinces[from]?.isLand) return null;
  const days = stepTable(world);
  ensureBuffers(world.provinces.length);
  const stamp = stampCounter;
  const queue = startQueue(world);
  stampBuf[from] = stamp;
  distBuf[from] = 0;
  queue.push(0, from);
  let best: { path: number[]; goal: number } | null = null;
  let limit = goalMasks.length;
  let poppedCount = 0;

  while (queue.size > 0) {
    const id = queue.pop();
    const cost = queue.lastKey;
    if (stampBuf[id] !== stamp || cost !== distBuf[id]) continue;
    poppedBuf[poppedCount++] = id;
    const bits = goalBits[id] ?? 0;
    if (bits !== 0) {
      for (let g = 0; g < limit; g++) {
        if ((bits & goalMasks[g]!) === 0) continue;
        const path: number[] = [];
        for (let step = id; step !== from; step = prevBuf[step]!) path.push(step);
        best = { path: path.reverse(), goal: g };
        limit = g;
        break;
      }
      if (limit === 0) return best;
    }
    const neighbors = world.provinces[id]?.neighbors;
    if (!neighbors) continue;
    const stepDays = days[id]!;
    for (let k = 0; k < neighbors.length; k++) {
      const neighbor = neighbors[k]!;
      let enter = enterKnown[neighbor];
      if (enter === 0) {
        enter = canEnter(neighbor) ? 1 : 2;
        enterKnown[neighbor] = enter;
      } else if (enter === undefined) {
        enter = canEnter(neighbor) ? 1 : 2;
      }
      if (enter !== 1) continue;
      const stepCost = stepDays[k]!;
      if (!Number.isFinite(stepCost)) continue;
      const candidate = cost + stepCost;
      if (stampBuf[neighbor] === stamp && candidate >= distBuf[neighbor]!) continue;
      stampBuf[neighbor] = stamp;
      distBuf[neighbor] = candidate;
      prevBuf[neighbor] = id;
      queue.push(candidate, neighbor);
    }
  }
  if (popped) for (let i = 0; i < poppedCount; i++) popped.push(poppedBuf[i]!);
  return best;
}

/** Total travel days along a path starting from `from`. */
export function pathTravelDays(world: World, from: number, path: readonly number[]): number {
  let prev = from;
  let total = 0;
  for (const step of path) {
    const days = armyStepDays(world, prev, step);
    if (!Number.isFinite(days)) return Infinity;
    total += days;
    prev = step;
  }
  return total;
}

// Reusable visit marks for `landStepsWithin`.
let bfsSeen = new Uint32Array(0);
let bfsStamp = 0;
let bfsBusy = false;

/** Bounded BFS over land neighbors (steps `0..maxSteps`). */
export function landStepsWithin(
  world: World,
  from: number,
  maxSteps: number,
  canEnter: (id: number) => boolean,
  visit: (id: number, steps: number) => boolean | void,
): void {
  if (!world.provinces[from]?.isLand) return;
  // Stamped scratch marks; a nested call (from `canEnter`/`visit`) takes fresh ones.
  const nested = bfsBusy;
  bfsBusy = true;
  try {
    let seen: Uint32Array;
    let mark: number;
    if (nested) {
      seen = new Uint32Array(world.provinces.length);
      mark = 1;
    } else {
      if (bfsSeen.length < world.provinces.length || bfsStamp >= 0xfffffffe) {
        bfsSeen = new Uint32Array(Math.max(bfsSeen.length, world.provinces.length));
        bfsStamp = 0;
      }
      seen = bfsSeen;
      mark = ++bfsStamp;
    }
    seen[from] = mark;
    const queue: number[] = [from];
    if (visit(from, 0) === false) return;
    let head = 0;
    for (let depth = 1; depth <= maxSteps && head < queue.length; depth++) {
      const tail = queue.length;
      for (; head < tail; head++) {
        const id = queue[head]!;
        for (const neighbor of world.provinces[id]?.neighbors ?? []) {
          if (seen[neighbor] === mark || !world.provinces[neighbor]?.isLand || !canEnter(neighbor)) continue;
          seen[neighbor] = mark;
          queue.push(neighbor);
          if (visit(neighbor, depth) === false) return;
        }
      }
    }
  } finally {
    bfsBusy = nested;
  }
}

export function routeHome(
  province: number,
  owner: number,
  world: World,
  ownSet: ReadonlySet<number>,
  owners: Int16Array,
  warCheck: (a: number, b: number) => boolean,
  allyCheck?: (a: number, b: number) => boolean,
): number[] | null {
  if (ownSet.size === 0 || ownSet.has(province)) return [];
  const enter = (id: number) => canEnterWith(owner, id, world, owners, warCheck, allyCheck);
  return findArmyPath(world, province, (id) => ownSet.has(id), enter) ?? routeHomeOverLand(province, world, ownSet);
}

// Over-land routes home depend only on the world, the start and the own set; cached for the shared id sets.
const overLandRoutes = new WeakMap<ReadonlySet<number>, { days: Float64Array[]; routes: Map<number, number[] | null> }>();

function routeHomeOverLand(province: number, world: World, ownSet: ReadonlySet<number>): number[] | null {
  const search = () => findArmyPath(world, province, (id) => ownSet.has(id), (id) => world.provinces[id]?.isLand === true);
  if (!sharedIdSets.has(ownSet)) return search();
  const days = stepTable(world);
  let cache = overLandRoutes.get(ownSet);
  if (!cache || cache.days !== days) {
    cache = { days, routes: new Map() };
    overLandRoutes.set(ownSet, cache);
  }
  let route = cache.routes.get(province);
  if (route === undefined) {
    route = search();
    cache.routes.set(province, route);
  }
  return route && [...route];
}
