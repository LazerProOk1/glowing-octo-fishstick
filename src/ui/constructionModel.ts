import { crewGrowth, slotGrowth, type SlotGrowth } from './constructionLimits';
import type { Army } from '../game/armies';
import { buildWarCheck } from '../game/armyPath';
import { BUILDINGS, buildingDef, type BuildingId } from '../game/buildings';
import { activeBuildOrders, canQueueBuilding, constructionCrews, constructionPrice, constructionRefund, MIN_BUILD_POP, type BuildOrder, type ConstructionError } from '../game/construction';
import { builtFoodCap, foodCap, monthlyFood, FOOD_PER_PERSON, materialCap, provinceReport, report, shrineAuthority, type Economy, type ProvinceEco } from '../game/economy';
import { hasFlint } from '../game/finds';
import { otherMilitaryPeople } from '../game/manpower';
import { provinceName } from '../game/names';
import { seasonOfMonth, type Season } from '../game/seasons';
import { economySpoilage, provinceModifiers } from '../game/tech/economyEffects';
import type { Tribe } from '../game/tribes';
import type { World } from '../sim/world/types';
import { MARK_BUILD_READY, MARK_BUILD_WAIT, MARK_BUILD_BLOCKED, MARK_BUILD_SELECTED } from '../render/provinceState';

export interface BuildState { eco: Economy; world: World; armies: readonly Army[]; tribes: readonly Tribe[] }
export type BuildSort = 'benefit' | 'slots' | 'population' | 'eta' | 'name';
export type WorkBlock = 'population' | 'control' | 'contested';
export type BuildStatus = 'ready' | 'waiting' | 'blocked';
export const BUILD_CATEGORIES = [
  { id: 'settlement', buildings: ['granary', 'housing'] },
  { id: 'economy', buildings: ['farm', 'sawmill', 'quarry'] },
  { id: 'society', buildings: ['shrine'] },
] as const satisfies readonly { id: string; buildings: readonly BuildingId[] }[];

export function buildContested(state: BuildState): Set<number> {
  const war = buildWarCheck(state.tribes);
  return new Set(state.armies.filter(a => a.warriors > 0 && war(a.owner, 1)).map(a => a.province));
}
function workBlock(p: ProvinceEco, contested: ReadonlySet<number>): WorkBlock | null {
  return contested.has(p.id) ? 'contested' : (p.control ?? 100) < 70 ? 'control' : p.pop < MIN_BUILD_POP ? 'population' : null;
}

type GainKind = 'food' | 'wood' | 'stone' | 'capacity' | 'storage' | 'authority';
export interface BuildGain { kind: GainKind; value: number; season?: Season; annualFood?: number; materialStorage?: number; spoilageSaved?: number }
/** Granary capacity and protection are national; the forecast is the current-season monthly balance. */
function granaryGain(state: BuildState, hypothetical: Economy): BuildGain {
  const { eco, world } = state;
  const reports = eco.provinces.map(p => provinceReport(eco, world, p.id)!);
  const extraEat = (state.armies.reduce((sum, a) => sum + (a.owner === 1 ? a.warriors : 0), 0)
    + otherMilitaryPeople(eco)) * FOOD_PER_PERSON;
  const spoilage = economySpoilage(eco, world);
  const before = monthlyFood(eco.food, reports, foodCap(eco), builtFoodCap(eco), spoilage, extraEat);
  const after = monthlyFood(eco.food, reports, foodCap(hypothetical), builtFoodCap(hypothetical), spoilage, extraEat);
  return { kind: 'storage', value: builtFoodCap(hypothetical) - builtFoodCap(eco),
    materialStorage: materialCap(hypothetical) - materialCap(eco), spoilageSaved: before.spoiled - after.spoiled };
}
function gainOf(state: BuildState, p: ProvinceEco, building: BuildingId): BuildGain {
  const { eco, world } = state;
  const built = { ...p, slots: [...p.slots, { building, monthsLeft: 0 }] };
  const hypothetical = { ...eco, provinces: eco.provinces.map(q => q.id === p.id ? built : q) };
  if (building === 'granary') return granaryGain(state, hypothetical);
  const before = provinceReport(eco, world, p.id)!;
  const after = provinceReport(hypothetical, world, p.id)!;
  if (building === 'housing') return { kind: 'capacity', value: after.cap - before.cap };
  if (building === 'shrine') return { kind: 'authority', value: shrineAuthority(hypothetical) - shrineAuthority(eco) };
  const kind = building === 'farm' ? 'food' : building === 'sawmill' ? 'wood' : 'stone';
  const value = after.produce[kind] - before.produce[kind];
  if (kind !== 'food') return { kind, value };
  const flint = hasFlint(eco, world, p.id);
  const modifiers = provinceModifiers(eco, world, p);
  const annualFood = Array.from({ length: 12 }, (_, i) => seasonOfMonth(i + 1)).reduce((sum, season) =>
    sum + report(world, built, season, 0, flint, eco.unrest, modifiers).produce.food
      - report(world, p, season, 0, flint, eco.unrest, modifiers).produce.food, 0);
  return { kind, value, season: eco.season, annualFood };
}

interface Timing { start: number; finish: number }
/** Event-based projection at fixed population, control and crew count. No production or mutation. */
export function buildTimings(eco: Economy, contested: ReadonlySet<number>, extra?: BuildOrder): Map<number, Timing> {
  const queue = [...(eco.constructionQueue ?? []), ...(extra ? [extra] : [])];
  const provinces = new Map(eco.provinces.map(p => [p.id, p]));
  const remaining = new Map(queue.filter(o => {
    const p = provinces.get(o.province);
    return p && !workBlock(p, contested);
  }).map(o => [o.id, o.totalDays - o.doneDays]));
  const times = new Map<number, Timing>();
  const crews = constructionCrews(eco, contested);
  let day = 0;
  while (remaining.size) {
    const used = new Set<number>();
    const active: BuildOrder[] = [];
    for (const o of queue) {
      if (!remaining.has(o.id) || used.has(o.province)) continue;
      used.add(o.province); active.push(o);
      if (active.length === crews) break;
    }
    if (!active.length) break;
    const advance = Math.min(...active.map(o => remaining.get(o.id)!));
    for (const o of active) {
      const left = remaining.get(o.id)! - advance;
      if (!times.has(o.id)) times.set(o.id, { start: day, finish: day + remaining.get(o.id)! });
      if (left === 0) { remaining.delete(o.id); times.get(o.id)!.finish = day + advance; }
      else remaining.set(o.id, left);
    }
    day += advance;
  }
  return times;
}

export interface BuildCandidate {
  id: number; name: string; population: number; slot: number; free: number; total: number;
  built: number; reserved: number; error: ConstructionError | null; blocker: WorkBlock | null;
  status: BuildStatus; gain: BuildGain; timing: Timing | null;
  growth: SlotGrowth; buildingLimit: number;
}
export function constructionModel(state: BuildState, building: BuildingId) {
  const { eco, world } = state;
  const contested = buildContested(state);
  const orders = eco.constructionQueue ?? [];
  const active = new Set(activeBuildOrders(eco, contested).map(o => o.id));
  const times = buildTimings(eco, contested);
  const price = constructionPrice(eco, building);
  const def = buildingDef(building);
  let nationalGranaryGain: BuildGain | undefined;
  const extraId = orders.reduce((max, o) => Math.max(max, o.id), 0) + 1;
  const rows: BuildCandidate[] = eco.provinces.filter(p => world.provinces[p.id]?.isLand).map(p => {
    const slot = p.slots.indexOf(null);
    const error = canQueueBuilding(eco, world, p.id, slot, building);
    const blocker = workBlock(p, contested);
    const affordable = error === null || error === 'noWood' || error === 'noStone';
    const timing = affordable && !blocker ? buildTimings(eco, contested, {
      id: extraId, province: p.id, slot, building, totalDays: def.months * 30, doneDays: 0,
      paidWood: price.wood, paidStone: price.stone,
    }).get(extraId) ?? null : null;
    const status = !affordable ? 'blocked' : error || blocker || timing?.start !== 0 ? 'waiting' : 'ready';
    return { id: p.id, name: provinceName(eco.seed, p.id), population: p.pop, slot,
      free: p.slots.filter(s => s === null).length, total: p.slots.length,
      built: p.slots.filter(s => s?.building === building && s.monthsLeft === 0).length,
      reserved: p.slots.filter(s => s?.building === building && s.monthsLeft > 0).length,
      growth: slotGrowth(world.provinces[p.id]!.cellCount, p), buildingLimit: def.maxPerProvince,
      error, blocker, status, gain: building === 'granary' ? (nationalGranaryGain ??= gainOf(state, p, building)) : gainOf(state, p, building), timing };
  });
  const queue = orders.map((o, index) => {
    const p = eco.provinces.find(p => p.id === o.province);
    return { ...o, index, name: provinceName(eco.seed, o.province), active: active.has(o.id),
      blocker: p ? workBlock(p, contested) : null, timing: times.get(o.id) ?? null, refund: constructionRefund(eco, o.id) };
  });
  return { rows, queue, price, crews: constructionCrews(eco, contested), active: active.size, crewGrowth: crewGrowth(eco, contested),
    catalog: BUILDINGS.map(d => ({ id: d.id, days: d.months * 30, price: constructionPrice(eco, d.id) })) };
}

export function sortBuildCandidates(rows: readonly BuildCandidate[], sort: BuildSort): BuildCandidate[] {
  const rank = { ready: 0, waiting: 1, blocked: 2 };
  return [...rows].sort((a, b) => rank[a.status] - rank[b.status]
    || (sort === 'slots' ? b.free - a.free : sort === 'population' ? b.population - a.population
      : sort === 'eta' ? (a.timing?.finish ?? Infinity) - (b.timing?.finish ?? Infinity)
      : sort === 'name' ? a.name.localeCompare(b.name, 'ru') : b.gain.value - a.gain.value) || a.id - b.id);
}

export function constructionMarks(count: number, rows: readonly BuildCandidate[], selected: number | null = null): Uint8Array {
  const marks = new Uint8Array(count);
  for (const p of rows) {
    const mark = p.status === 'ready' ? MARK_BUILD_READY : p.status === 'waiting' ? MARK_BUILD_WAIT : MARK_BUILD_BLOCKED;
    marks[p.id] = mark + (p.id === selected ? MARK_BUILD_SELECTED : 0);
  }
  return marks;
}
