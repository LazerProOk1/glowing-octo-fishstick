import { createRng } from '../sim/rng';
import type { World } from '../sim/world/types';
import { slotCount } from './buildings';
import { defaultWay, FOOD_PER_PERSON, foodProjection, newEconomy, report, type Economy, type ProvinceEco } from './economy';
import type { Settlers } from './settlers';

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
  met: boolean;
  lastGiftMonth: number;
  lastTradeMonth?: number;
}

const MIN_LANDMASS = 25; // Same threshold as the player's start.
const PLAYER_DISTANCE = 6;
const TRIBE_DISTANCE = 5;
const CORE_POP = 60;
const VILLAGE_POP = 30;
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
  const root = (roots.int(0, ROOTS.length) + index * NAME_STRIDES[roots.int(0, NAME_STRIDES.length)]!) % ROOTS.length;
  const ending = roots.fork(String(index)).int(0, ENDINGS.length);
  const parts = ROOTS[root]! + ENDINGS[ending]!;
  const name = Array.from(parts, (symbol) => String.fromCharCode(0x0430 + ALPHABET.indexOf(symbol))).join('');
  return name[0]!.toUpperCase() + name.slice(1);
}

/** Breadth-first over land borders only, including the sources (distance zero). */
function landWithin(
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
    id, pop, carry: 0, way: defaultWay(world, id),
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

/** Seeded starts. If a constrained map cannot fit the target, preserve spacing and viability. */
export function spawnTribes(world: World, playerIds: readonly number[]): Tribe[] {
  const land = world.provinces.filter(({ isLand }) => isLand);
  const target = Math.min(20, Math.max(8, Math.round(land.length / 250)));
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
  const eligible = land.filter(({ id }) => !blocked[id] && landmass[id]! >= MIN_LANDMASS);
  const villages = new Map(eligible.map(({ id }) => [id, startQuality(world, id, VILLAGE_POP)]));
  const candidates: { core: number; village: number; quality: number; tie: number }[] = [];
  const { seed } = world.params;
  const rng = createRng(`${seed}:tribe-spawn`);
  for (const { id: core, neighbors } of eligible) {
    const coreQuality = startQuality(world, core, CORE_POP);
    if (coreQuality < 0) continue;
    for (const village of neighbors) {
      const villageQuality = villages.get(village) ?? -1;
      if (villageQuality < 0) continue;
      candidates.push({ core, village, quality: coreQuality + villageQuality, tie: rng.int(0, 1_000_000) });
    }
  }
  candidates.sort((a, b) => b.quality - a.quality || a.tie - b.tie);

  const tribes: Tribe[] = [];
  for (const { core, village } of candidates) {
    if (blocked[core] || blocked[village]) continue;
    const colour = tribes.length;
    const id = colour + 2;
    const eco = newEconomy(world, [core, village]);
    eco.provinces = [startingProvince(world, core, CORE_POP), startingProvince(world, village, VILLAGE_POP)];
    eco.seed = `${seed}:tribe:${id}`;
    const food = foodProjection(eco, world, 0);
    if (food.length < 12 || food.some((stock) => stock <= (CORE_POP + VILLAGE_POP) * FOOD_PER_PERSON)) continue;
    tribes.push({
      id, name: tribeName(seed, colour), colour, eco, settlers: [], kin: false, parent: null,
      attitude: 0, met: false, lastGiftMonth: -99, lastTradeMonth: -99,
    });
    if (tribes.length === target) break;
    landWithin(world, [core, village], TRIBE_DISTANCE - 1, block);
  }
  return tribes;
}
