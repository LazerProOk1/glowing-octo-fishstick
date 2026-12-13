import { createRng } from '../sim/rng';
import type { World } from '../sim/world/types';
import { slotCount } from './buildings';
import { defaultWay, FOOD_PER_PERSON, foodProjection, newEconomy, report, type Economy, type ProvinceEco } from './economy';
import type { Settlers } from './settlers';

export type Relation = 'peace' | 'war' | 'truce';

export interface Tribute {
  payer: 'player' | 'tribe';
  food: number;
  until: number;
}

export const MEMORY_REASONS = [
  'gift', 'trade', 'contact', 'showStrength', 'borderFriction',
  'famineRequest', 'borderDispute', 'defectors', 'marriage', 'war', 'aggressor', 'peace', 'tribute', 'pact', 'capture',
] as const;
export type MemoryReason = typeof MEMORY_REASONS[number];
export interface AttitudeMemory { reason: MemoryReason; value: number; month: number }
export const MAX_ATTITUDE_MEMORY = 12;

export interface Tribe {
  id: number;
  /** Null for seceded kin tribes, whose display name comes from `origin` in UI i18n. */
  name: string | null;
  origin?: number;
  colour: number;
  eco: Economy;
  settlers: Settlers[];
  kin: boolean;
  parent: number | null;
  attitude: number;
  grudge?: number;
  met: boolean;
  lastGiftMonth: number;
  lastTradeMonth?: number;
  neighbourMonths?: Partial<Record<'famineRequest' | 'borderDispute' | 'defectors' | 'marriage', number>>;
  /** Player's exclusive expiry month by province id. */
  reservations?: Record<number, number>;
  relation?: Relation;
  warSince?: number;
  truceUntil?: number;
  pactUntil?: number;
  /** Peaceful release by another AI owner: non-aggression with parent until this economic month. */
  releasePactUntil?: number;
  tribute?: Tribute;
  /** Original monthly demand in hundredths, retained only during the resulting war. */
  refusedTributeFood?: number;
  wars?: number[];
  allies?: number[];
  memory?: AttitudeMemory[];
  /** AI wars' scheduled end months by opposing tribe id. */
  warEnds?: Record<number, number>;
  lastOfferMonth?: number;
  /** Extra population growth rate in percent (e.g. 20 = +20%). */
  growthBonus?: number;
  /** Total months of tribute paid to the player since last war. */
  tributeMonths?: number;
}

export function clampAttitude(attitude: number): number {
  return Math.max(-100, Math.min(100, Math.trunc(attitude)));
}

export function changeAttitude(tribe: Tribe, delta: number, reason: MemoryReason, month: number): Tribe {
  const attitude = clampAttitude(tribe.attitude + delta);
  const value = attitude - tribe.attitude;
  if (value === 0) return tribe;
  const memory = [...(tribe.memory ?? []).slice(1 - MAX_ATTITUDE_MEMORY), { reason, value, month }];
  return { ...tribe, attitude, memory };
}

const MIN_LANDMASS = 25; // Same threshold as the player's start.
const PLAYER_DISTANCE = 4;
const NEAR_PLAYER_DISTANCE = 6;
const TRIBE_DISTANCE = 4;
const CORE_POP = 60;
const VILLAGE_POP = 30;
const NEAR_POPS = [100, 60, 60] as const;
export const NEAR_RIVAL_GROWTH_BONUS = 20;
const MAX_TRIBES = 20;
// Like province names, ethnonyms are transliterated in Cyrillic code point order.
const ALPHABET = 'abvgde-zijklmnoprstu-------y';
const ROOTS = ['vel', 'suv', 'rad', 'bel', 'mir', 'tur', 'vor', 'dub', 'lad', 'zar', 'dol', 'tor',
  'kras', 'lut', 'rov', 'nar', 'vej', 'gor', 'tar', 'bor', 'mor', 'vit', 'run', 'sev'];
const ENDINGS = ['gory', 'eki', 'ary', 'evy', 'any', 'ody', 'ury', 'ory'];
// A stride coprime to ROOTS.length visits every root before repeating.
const NAME_STRIDES = [1, 5, 7, 11, 13, 17, 19, 23];

/** A seeded plural ethnonym; index is zero-based, like the palette index. */
export function tribeName(seed: string, index: number): string {
  const roots = createRng(`${seed}:tribe-names`);
  const start = roots.int(0, ROOTS.length);
  const stride = NAME_STRIDES[roots.int(0, NAME_STRIDES.length)]!;
  const rootAt = (i: number): string => ROOTS[(start + i * stride) % ROOTS.length]!;
  const endingAt = (i: number): number => roots.fork(String(i)).int(0, ENDINGS.length);
  let parts = rootAt(index) + ENDINGS[endingAt(index)]!;
  // The root stride gives unique three-letter prefixes to all spawned tribes.
  if (index < MAX_TRIBES) {
    const used = new Set<string>();
    for (let i = 0; i <= index; i++) {
      const root = rootAt(i);
      const startEnding = endingAt(i);
      for (let attempt = 0; ; attempt++) {
        const ending = ENDINGS[(startEnding + attempt) % ENDINGS.length]!;
        parts = root + 'a'.repeat(Math.floor(attempt / ENDINGS.length)) + ending;
        const letters = [...parts].sort().join('');
        if (used.has(letters)) continue;
        used.add(letters);
        break;
      }
    }
  }
  const name = Array.from(parts, (symbol) => String.fromCharCode(0x0430 + ALPHABET.indexOf(symbol))).join('');
  return name[0]!.toUpperCase() + name.slice(1);
}

/** Breadth-first over land borders only, including the sources (distance zero). */
export function landWithin(
  world: World, sources: readonly number[], radius: number, visit: (id: number) => void,
): void {
  const queue: number[] = [];
  const seen = new Set<number>();
  const add = (id: number): void => {
    if (!world.provinces[id]?.isLand || seen.has(id)) return;
    seen.add(id);
    queue.push(id);
    visit(id);
  };
  for (const id of sources) add(id);
  let head = 0;
  for (let depth = 0; depth < radius && head < queue.length; depth++) {
    const tail = queue.length;
    for (; head < tail; head++) {
      for (const neighbor of world.provinces[queue[head]!]!.neighbors) add(neighbor);
    }
  }
}

function startingProvince(world: World, id: number, pop: number): ProvinceEco {
  return {
    id, pop, carry: 0, control: 100, way: defaultWay(world, id),
    slots: Array.from({ length: slotCount(world.provinces[id]!.cellCount, pop) }, () => null),
  };
}

function startQuality(world: World, id: number, pop: number): number {
  const province = startingProvince(world, id, pop);
  const summer = report(world, province, 'summer');
  if (!province.way || summer.cap < pop) return -1;
  const annualFood = summer.produce.food + report(world, province, 'winter').produce.food
    + report(world, province, 'spring').produce.food + report(world, province, 'autumn').produce.food;
  // Food quality and wood both matter: without a surplus of wood the AI cannot build and expand.
  return Math.floor(annualFood / 4) - summer.eat + 2 * summer.produce.wood + summer.cap;
}

interface StartCandidate { core: number; village: number; third?: number; quality: number; tie: number; near: boolean }

function candidateProvinces({ core, village, third }: Pick<StartCandidate, 'core' | 'village' | 'third'>): number[] {
  return third === undefined ? [core, village] : [core, village, third];
}

/** Try the best close starts first, but backtrack if one crowds out the rest. */
function closeStarts(
  world: World, candidates: StartCandidate[], count: number, isViable: (candidate: StartCandidate) => boolean,
): StartCandidate[] {
  const rings = new Map<number, Set<number>>();
  const ring = (id: number): Set<number> => {
    const known = rings.get(id);
    if (known) return known;
    const nearby = new Set<number>();
    landWithin(world, [id], TRIBE_DISTANCE - 1, (member) => nearby.add(member));
    rings.set(id, nearby);
    return nearby;
  };
  const fits = (a: StartCandidate, b: StartCandidate): boolean => {
    const psA = candidateProvinces(a);
    const psB = candidateProvinces(b);
    return psA.every((pA) => {
      const rA = ring(pA);
      return psB.every((pB) => !rA.has(pB));
    });
  };
  const chosen: StartCandidate[] = [];
  let best: StartCandidate[] = [];
  const search = (start: number): boolean => {
    if (chosen.length > best.length) best = chosen.slice();
    if (best.length === count) return true;
    for (let i = start; i < candidates.length; i++) {
      const candidate = candidates[i]!;
      if (!chosen.every((other) => fits(candidate, other)) || !isViable(candidate)) continue;
      chosen.push(candidate);
      if (search(i + 1)) return true;
      chosen.pop();
    }
    return false;
  };
  search(0);
  return best;
}

/** Seeded starts. If a constrained map cannot fit the target, preserve spacing and viability. */
export function spawnTribes(world: World, playerIds: readonly number[]): Tribe[] {
  const land = world.provinces.filter(({ isLand }) => isLand);
  const target = Math.min(MAX_TRIBES, Math.max(8, Math.round(land.length / 250)));
  const landmass = new Int32Array(world.provinces.length);
  for (const { id } of land) {
    if (landmass[id] !== 0) continue;
    const members: number[] = [];
    landWithin(world, [id], world.provinces.length, (member) => members.push(member));
    for (const member of members) landmass[member] = members.length;
  }

  const blocked = new Uint8Array(world.provinces.length);
  const block = (id: number): void => { blocked[id] = 1; };
  landWithin(world, playerIds, PLAYER_DISTANCE - 1, block);
  const near = new Uint8Array(world.provinces.length);
  landWithin(world, playerIds, NEAR_PLAYER_DISTANCE, (id) => { near[id] = 1; });
  const eligible = land.filter(({ id }) => !blocked[id] && landmass[id]! >= MIN_LANDMASS);
  const villages = new Map(eligible.map(({ id }) => [id, startQuality(world, id, VILLAGE_POP)]));
  const nearVillages = new Map(eligible.map(({ id }) => [id, startQuality(world, id, NEAR_POPS[1])]));
  const nearThirds = new Map(eligible.map(({ id }) => [id, startQuality(world, id, NEAR_POPS[2])]));
  const candidates: StartCandidate[] = [];
  const nearCandidates: StartCandidate[] = [];
  const { seed } = world.params;
  const rng = createRng(`${seed}:tribe-spawn`);
  for (const { id: core, neighbors } of eligible) {
    const coreQuality = startQuality(world, core, CORE_POP);
    if (coreQuality >= 0) {
      for (const village of neighbors) {
        const villageQuality = villages.get(village) ?? -1;
        if (villageQuality < 0) continue;
        candidates.push({
          core, village, quality: coreQuality + villageQuality, tie: rng.int(0, 1_000_000),
          near: near[core] === 1 || near[village] === 1,
        });
      }
    }
    const nearCoreQuality = startQuality(world, core, NEAR_POPS[0]);
    if (nearCoreQuality < 0) continue;
    for (const village of neighbors) {
      const nvQuality = nearVillages.get(village) ?? -1;
      if (nvQuality < 0) continue;
      const thirds: { id: number; quality: number }[] = [];
      for (const third of [...neighbors, ...world.provinces[village]!.neighbors]) {
        if (third === core || third === village) continue;
        if (near[core] !== 1 && near[village] !== 1 && near[third] !== 1) continue;
        const ntQuality = nearThirds.get(third) ?? -1;
        if (ntQuality < 0) continue;
        if (!thirds.some((entry) => entry.id === third)) thirds.push({ id: third, quality: ntQuality });
      }
      thirds.sort((a, b) => b.quality - a.quality || a.id - b.id);
      for (const third of thirds) {
        nearCandidates.push({
          core, village, third: third.id, quality: nearCoreQuality + nvQuality + third.quality,
          tie: rng.int(0, 1_000_000), near: true,
        });
      }
    }
  }
  candidates.sort((a, b) => b.quality - a.quality || a.tie - b.tie);
  nearCandidates.sort((a, b) => b.quality - a.quality || a.tie - b.tie);

  const tribes: Tribe[] = [];
  const nearTarget = world.params.options.size === 'small' ? 2 : 3;
  const checked = new Map<StartCandidate, Economy | null>();
  const checkedEconomy = (candidate: StartCandidate): Economy | null => {
    if (checked.has(candidate)) return checked.get(candidate) ?? null;
    const provinces = candidateProvinces(candidate);
    const pops = candidate.third === undefined ? [CORE_POP, VILLAGE_POP] : NEAR_POPS;
    const total = pops.reduce((s, p) => s + p, 0);
    const eco = newEconomy(world, provinces);
    eco.provinces = provinces.map((id, i) => startingProvince(world, id, pops[i]!));
    const food = foodProjection(eco, world, 0);
    const safe = food.length >= 12 && food.every((stock) => stock > total * FOOD_PER_PERSON);
    if (candidate.near) checked.set(candidate, safe ? eco : null);
    return safe ? eco : null;
  };
  const nearby = closeStarts(
    world,
    [...nearCandidates, ...candidates.filter(({ near: isNear }) => isNear)],
    nearTarget,
    (candidate) => checkedEconomy(candidate) !== null,
  );
  const nearSet = new Set(nearby);
  let rivalAssigned = false;
  for (const candidate of [...nearby, ...candidates.filter(({ near: isNear }) => !isNear)]) {
    const provinces = candidateProvinces(candidate);
    if (provinces.some((id) => blocked[id])) continue;
    const eco = checkedEconomy(candidate);
    if (!eco) continue;
    const colour = tribes.length;
    const id = colour + 2;
    eco.seed = `${seed}:tribe:${id}`;
    tribes.push({
      id, name: tribeName(seed, colour), colour, eco, settlers: [], kin: false, parent: null,
      attitude: 0, grudge: 0, met: false, lastGiftMonth: -99, lastTradeMonth: -99,
      relation: 'peace', wars: [], allies: [], memory: [], warEnds: {},
      ...(!rivalAssigned && nearSet.has(candidate) ? { growthBonus: NEAR_RIVAL_GROWTH_BONUS } : {}),
    });
    if (nearSet.has(candidate)) rivalAssigned = true;
    if (tribes.length === target) break;
    landWithin(world, provinces, TRIBE_DISTANCE - 1, block);
  }
  return tribes;
}
