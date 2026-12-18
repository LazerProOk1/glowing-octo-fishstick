import type { World } from '../sim/world/types';
import { buildingDef, type BuildingId, type BuildError } from './buildings';
import { materialCap, pushEvents, type Economy, type ProvinceEco } from './economy';
import type { GameEvent } from './events';
import { checkGranaryGoal } from './goals';
import { researchConstructionWoodCost } from './tech/militaryEffects';

export interface BuildOrder {
  id: number;
  province: number;
  slot: number;
  building: BuildingId;
  totalDays: number;
  doneDays: number;
  /** Actual prices paid in stock hundredths, fixed at placement. */
  paidWood: number;
  paidStone: number;
}

export type ConstructionEconomy = Economy & { constructionQueue?: BuildOrder[] };
export type ConstructionError = BuildError | 'queueFull';
export const MAX_BUILD_ORDERS = 50;
export const MIN_BUILD_POP = 15;
export const BUILD_CREW_POP = 120;
export const MAX_BUILD_CREWS = 4;

export function constructionPrice(eco: Economy, building: BuildingId): { wood: number; stone: number } {
  const def = buildingDef(building);
  return { wood: researchConstructionWoodCost(eco, building, def.wood * 100), stone: def.stone * 100 };
}

export function canQueueBuilding(
  eco: ConstructionEconomy, world: World, province: number, slot: number, building: BuildingId,
): ConstructionError | null {
  const owned = eco.provinces.find(p => p.id === province);
  const land = world.provinces[province];
  if (!owned || !land?.isLand) return 'notOwn';
  if (!Number.isInteger(slot) || slot < 0 || slot >= owned.slots.length) return 'badSlot';
  if (owned.slots[slot] !== null) return 'slotBusy';
  const def = buildingDef(building);
  if (owned.slots.filter(s => s?.building === building).length >= def.maxPerProvince) return 'maxReached';
  if (building === 'quarry' && (world.biomes?.find(b => b.id === land.biome)?.economy?.stone ?? 0) <= 0) return 'noStoneHere';
  if ((eco.constructionQueue?.length ?? 0) >= MAX_BUILD_ORDERS) return 'queueFull';
  const price = constructionPrice(eco, building);
  if (eco.wood < price.wood) return 'noWood';
  if (eco.stone < price.stone) return 'noStone';
  return null;
}

function setSlot(eco: ConstructionEconomy, province: number, slot: number, value: ProvinceEco['slots'][number]): ConstructionEconomy {
  return { ...eco, provinces: eco.provinces.map(p => {
    if (p.id !== province) return p;
    const slots = p.slots.slice();
    slots[slot] = value;
    return { ...p, slots };
  }) };
}

/** Pay once and reserve the concrete slot. The old slot counter is a display projection. */
export function queueBuilding(
  eco: ConstructionEconomy, world: World, province: number, slot: number, building: BuildingId,
): ConstructionEconomy | ConstructionError {
  const error = canQueueBuilding(eco, world, province, slot, building);
  if (error !== null) return error;
  const queue = eco.constructionQueue ?? [];
  const price = constructionPrice(eco, building);
  const months = buildingDef(building).months;
  const order: BuildOrder = {
    id: queue.reduce((max, o) => Math.max(max, o.id), 0) + 1,
    province, slot, building, totalDays: months * 30, doneDays: 0,
    paidWood: price.wood, paidStone: price.stone,
  };
  return {
    ...setSlot(eco, province, slot, { building, monthsLeft: months }),
    wood: eco.wood - price.wood, stone: eco.stone - price.stone,
    constructionQueue: [...queue, order],
  };
}

export function constructionEligible(p: ProvinceEco, contested: ReadonlySet<number>): boolean {
  return p.pop >= MIN_BUILD_POP && (p.control ?? 100) >= 70 && !contested.has(p.id);
}

export function constructionCrews(eco: Economy, contested: ReadonlySet<number> = new Set()): number {
  let population = 0;
  for (const p of eco.provinces) {
    if (constructionEligible(p, contested)) population += p.pop;
    if (population >= MAX_BUILD_CREWS * BUILD_CREW_POP) return MAX_BUILD_CREWS;
  }
  return Math.max(1, Math.floor(population / BUILD_CREW_POP));
}

function matchingSlot(eco: Economy, order: BuildOrder): boolean {
  const slot = eco.provinces.find(p => p.id === order.province)?.slots[order.slot];
  return slot?.building === order.building && slot.monthsLeft > 0;
}

export function activeBuildOrders(eco: ConstructionEconomy, contested: ReadonlySet<number> = new Set()): BuildOrder[] {
  const crews = constructionCrews(eco, contested);
  const busy = new Set<number>();
  const result: BuildOrder[] = [];
  for (const order of eco.constructionQueue ?? []) {
    if (result.length >= crews) break;
    const p = eco.provinces.find(p => p.id === order.province);
    if (!p || busy.has(p.id) || !constructionEligible(p, contested) || !matchingSlot(eco, order)) continue;
    busy.add(p.id);
    result.push(order);
  }
  return result;
}

/** One daily work step; never charges stocks, never starts a second project in a province that day. */
export function stepConstruction(
  eco: ConstructionEconomy, tick: number, player = true, contested: ReadonlySet<number> = new Set(),
): ConstructionEconomy {
  if (tick <= 0 || !eco.constructionQueue?.length) return eco;
  const crews = eco.constructionQueue.length === 1 ? 1 : constructionCrews(eco, contested);
  const busy = new Set<number>();
  const queue: BuildOrder[] = [];
  const events: GameEvent[] = [];
  let next = eco;
  for (const order of eco.constructionQueue) {
    // Match and test eligibility against the start-of-day snapshot, exactly as activeBuildOrders.
    const province = eco.provinces.find(p => p.id === order.province);
    const slot = province?.slots[order.slot];
    if (!province || slot?.building !== order.building || slot.monthsLeft <= 0) continue;
    if (busy.size >= crews || busy.has(province.id) || !constructionEligible(province, contested)) { queue.push(order); continue; }
    busy.add(province.id);
    const doneDays = order.doneDays + 1;
    const remaining = order.totalDays - doneDays;
    const monthsLeft = Math.ceil(remaining / 30);
    if (slot.monthsLeft !== monthsLeft) {
      next = setSlot(next, order.province, order.slot, { building: order.building, monthsLeft });
    }
    if (remaining > 0) queue.push({ ...order, doneDays });
    else if (player) events.push({ kind: 'built', tick, province: order.province, building: order.building });
  }
  if (busy.size === 0 && queue.length === eco.constructionQueue.length) return eco;
  next = { ...next, constructionQueue: queue };
  if (events.some(e => e.kind === 'built' && e.building === 'granary')) {
    const reached = checkGranaryGoal(next, tick);
    next = reached.eco;
    events.push(...reached.events);
  }
  return pushEvents(next, events) as ConstructionEconomy;
}

export interface BuildRefund { wood: number; stone: number; overflowWood: number; overflowStone: number }

export function constructionRefund(eco: ConstructionEconomy, id: number): BuildRefund | null {
  const order = eco.constructionQueue?.find(o => o.id === id);
  if (!order || !matchingSlot(eco, order)) return null;
  const unused = Math.floor(100 * (order.totalDays - order.doneDays) / order.totalDays);
  const wood = Math.floor(order.paidWood * unused / 100);
  const stone = Math.floor(order.paidStone * unused / 100);
  const cap = materialCap(eco);
  const keptWood = Math.min(wood, Math.max(0, cap - eco.wood));
  const keptStone = Math.min(stone, Math.max(0, cap - eco.stone));
  return { wood: keptWood, stone: keptStone, overflowWood: wood - keptWood, overflowStone: stone - keptStone };
}

export function cancelConstruction(eco: ConstructionEconomy, id: number): ConstructionEconomy {
  const order = eco.constructionQueue?.find(o => o.id === id);
  const refund = constructionRefund(eco, id);
  if (!order || !refund) return eco;
  return {
    ...setSlot(eco, order.province, order.slot, null),
    constructionQueue: (eco.constructionQueue ?? []).filter(o => o.id !== id),
    wood: eco.wood + refund.wood, stone: eco.stone + refund.stone,
  };
}

/** Move to an absolute queue index, preserving work and paid prices. */
export function moveConstruction(eco: ConstructionEconomy, id: number, index: number): ConstructionEconomy {
  const queue = eco.constructionQueue;
  if (!queue || !Number.isInteger(index)) return eco;
  const from = queue.findIndex(o => o.id === id);
  const target = Math.max(0, Math.min(queue.length - 1, index));
  if (from < 0 || from === target) return eco;
  const reordered = queue.slice();
  const order = reordered.splice(from, 1)[0]!;
  reordered.splice(target, 0, order);
  return { ...eco, constructionQueue: reordered };
}

/** Ownership transfer keeps only completed buildings. */
export function clearUnfinishedBuildings(province: ProvinceEco): ProvinceEco {
  if (!province.slots.some(s => s && s.monthsLeft > 0)) return province;
  return { ...province, slots: province.slots.map(s => s && s.monthsLeft > 0 ? null : s) };
}

export function dropConstructionIn(eco: ConstructionEconomy, provinces: ReadonlySet<number>): ConstructionEconomy {
  const queue = eco.constructionQueue;
  if (!queue?.some(o => provinces.has(o.province))) return eco;
  return { ...eco, constructionQueue: queue.filter(o => !provinces.has(o.province)) };
}
