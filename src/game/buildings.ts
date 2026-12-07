import type { World } from '../sim/world/types';
import type { Economy, Slot } from './economy';

export type BuildingId = 'farm' | 'sawmill' | 'quarry' | 'housing' | 'granary' | 'shrine';

export interface BuildingDef {
  id: BuildingId;
  /** Costs are in whole units; stocks are in hundredths. */
  wood: number;
  stone: number;
  months: number;
  maxPerProvince: number;
  foodPercent: number;
  woodPercent: number;
  stonePercent: number;
  /** Monthly stone in hundredths, before production penalties. */
  stoneFlat: number;
  capacityPercent: number;
  /** Storage bonus in hundredths of food. */
  foodCap: number;
  /** Monthly authority income in hundredths. */
  authority: number;
}

const buildingById: Record<BuildingId, BuildingDef> = {
  farm: {
    id: 'farm', wood: 40, stone: 0, months: 2, maxPerProvince: 2,
    foodPercent: 25, woodPercent: 0, stonePercent: 0, stoneFlat: 0, capacityPercent: 0, foodCap: 0, authority: 0,
  },
  sawmill: {
    id: 'sawmill', wood: 30, stone: 0, months: 1, maxPerProvince: 1,
    foodPercent: 0, woodPercent: 40, stonePercent: 0, stoneFlat: 0, capacityPercent: 0, foodCap: 0, authority: 0,
  },
  quarry: {
    id: 'quarry', wood: 40, stone: 0, months: 2, maxPerProvince: 1,
    foodPercent: 0, woodPercent: 0, stonePercent: 0, stoneFlat: 300, capacityPercent: 0, foodCap: 0, authority: 0,
  },
  housing: {
    id: 'housing', wood: 50, stone: 0, months: 2, maxPerProvince: 2,
    foodPercent: 0, woodPercent: 0, stonePercent: 0, stoneFlat: 0, capacityPercent: 25, foodCap: 0, authority: 0,
  },
  granary: {
    id: 'granary', wood: 50, stone: 0, months: 3, maxPerProvince: 1,
    foodPercent: 0, woodPercent: 0, stonePercent: 0, stoneFlat: 0, capacityPercent: 0, foodCap: 20_000, authority: 0,
  },
  shrine: {
    id: 'shrine', wood: 40, stone: 10, months: 3, maxPerProvince: 1,
    foodPercent: 0, woodPercent: 0, stonePercent: 0, stoneFlat: 0, capacityPercent: 0, foodCap: 0, authority: 100,
  },
};

export const BUILDINGS: readonly BuildingDef[] = Object.values(buildingById);

export function buildingDef(id: BuildingId): BuildingDef {
  return buildingById[id];
}

export function slotCount(cellCount: number, pop = 0): number {
  const base = Math.min(4, 1 + Math.floor(cellCount / 150));
  const bonus = pop >= 150 ? 2 : pop >= 60 ? 1 : 0;
  return Math.min(6, base + bonus);
}

/** Grows `slots` with empty entries when a province reaches a higher town tier; never shrinks. */
export function expandSlots(slots: readonly (Slot | null)[], cellCount: number, pop: number): (Slot | null)[] {
  const target = slotCount(cellCount, pop);
  if (slots.length >= target) return slots as (Slot | null)[];
  return [...slots, ...Array.from({ length: target - slots.length }, () => null)];
}

export type BuildError = 'notOwn' | 'badSlot' | 'slotBusy' | 'maxReached' | 'noWood' | 'noStone' | 'noStoneHere' | 'busy';

const STOCK_PER_UNIT = 100;

export function canBuild(
  eco: Economy, world: World, province: number, slot: number, building: BuildingId,
): BuildError | null {
  const owned = eco.provinces.find(({ id }) => id === province);
  const land = world.provinces[province];
  if (!owned || !land) return 'notOwn';
  if (!Number.isInteger(slot) || slot < 0 || slot >= owned.slots.length) return 'badSlot';
  if (owned.slots[slot] !== null) return 'slotBusy';
  if (owned.slots.some((entry) => entry !== null && entry.monthsLeft > 0)) return 'busy';

  const def = buildingDef(building);
  if (owned.slots.filter((entry) => entry?.building === building).length >= def.maxPerProvince) return 'maxReached';
  if (building === 'quarry' && (world.biomes?.find(({ id }) => id === land.biome)?.economy?.stone ?? 0) === 0) {
    return 'noStoneHere';
  }
  if (eco.wood < def.wood * STOCK_PER_UNIT) return 'noWood';
  if (eco.stone < def.stone * STOCK_PER_UNIT) return 'noStone';
  return null;
}

/** Pay upfront and start building without mutating the original economy. */
export function startBuilding(
  eco: Economy, world: World, province: number, slot: number, building: BuildingId,
): Economy | BuildError {
  const error = canBuild(eco, world, province, slot, building);
  if (error !== null) return error;

  const def = buildingDef(building);
  return {
    ...eco,
    wood: eco.wood - def.wood * STOCK_PER_UNIT,
    stone: eco.stone - def.stone * STOCK_PER_UNIT,
    provinces: eco.provinces.map((owned) => {
      if (owned.id !== province) return owned;
      const slots = owned.slots.slice();
      slots[slot] = { building, monthsLeft: def.months };
      return { ...owned, slots };
    }),
  };
}
