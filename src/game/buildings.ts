import type { World } from '../sim/world/types';
import type { Economy, Slot } from './economy';
import { canQueueBuilding, queueBuilding } from './construction';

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

export const SLOT_POP_FIRST = 60;
export const SLOT_POP_SECOND = 150;
export function slotCount(cellCount: number, pop = 0): number {
  const base = Math.min(4, 1 + Math.floor(cellCount / 150));
  const bonus = pop >= SLOT_POP_SECOND ? 2 : pop >= SLOT_POP_FIRST ? 1 : 0;
  return Math.min(6, base + bonus);
}

/** Grows `slots` with empty entries when a province reaches a higher town tier; never shrinks. */
export function expandSlots(slots: readonly (Slot | null)[], cellCount: number, pop: number): (Slot | null)[] {
  const target = slotCount(cellCount, pop);
  if (slots.length >= target) return slots as (Slot | null)[];
  return [...slots, ...Array.from({ length: target - slots.length }, () => null)];
}

export type BuildError = 'notOwn' | 'badSlot' | 'slotBusy' | 'maxReached' | 'noWood' | 'noStone' | 'noStoneHere' | 'busy';

/** Legacy province card retains its single local order interaction until T03. */
export function canBuild(
  eco: Economy, world: World, province: number, slot: number, building: BuildingId,
): BuildError | null {
  const owned = eco.provinces.find(p => p.id === province);
  if (!owned || !world.provinces[province]?.isLand) return 'notOwn';
  if (!Number.isInteger(slot) || slot < 0 || slot >= owned.slots.length) return 'badSlot';
  if (owned.slots[slot] !== null) return 'slotBusy';
  if (owned.slots.some(s => s !== null && s.monthsLeft > 0)) return 'busy';
  const error = canQueueBuilding(eco, world, province, slot, building);
  return error === 'queueFull' ? 'busy' : error;
}

/** Legacy entry point delegates payment and slot reservation to the daily queue. */
export function startBuilding(
  eco: Economy, world: World, province: number, slot: number, building: BuildingId,
): Economy | BuildError {
  const error = canBuild(eco, world, province, slot, building);
  if (error !== null) return error;
  const result = queueBuilding(eco, world, province, slot, building);
  return result === 'queueFull' ? 'busy' : result;
}
