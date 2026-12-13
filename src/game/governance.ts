import type { World } from '../sim/world/types';
import type { Economy, ProvinceEco } from './economy';
import { idSetOf } from './armyPath';
import { economyModifiers } from './tech/economyEffects';

export const controlOf = (p: Pick<ProvinceEco, 'control'>): number => p.control ?? 100;
export const productionPercent = (p: ProvinceEco): number => {
  const control = controlOf(p);
  return control >= 70 ? 100 : control >= 40 ? 80 : control >= 20 ? 60 : 40;
};
export function capitalOf(eco: { capitalId?: number | undefined; provinces: readonly Pick<ProvinceEco, 'id' | 'pop'>[] }): number | undefined {
  if (eco.capitalId === undefined) return eco.provinces[0]?.id;
  if (eco.provinces.some(p => p.id === eco.capitalId)) return eco.capitalId;
  return [...eco.provinces].sort((a, b) => b.pop - a.pop || a.id - b.id)[0]?.id;
}
export function reconcileCapital(eco: Economy): Economy {
  const capitalId = capitalOf(eco);
  if (capitalId !== undefined) return capitalId === eco.capitalId ? eco : { ...eco, capitalId };
  if (!('capitalId' in eco)) return eco;
  const next = { ...eco };
  delete next.capitalId;
  return next;
}

/** Shared burden of one settlement, including newly conquered land at control 40. */
export function provinceBurden(distance: number | null, control: number): number {
  return 1 + (distance === null ? 3 : distance >= 7 ? 2 : distance >= 4 ? 1 : 0) + Number(control < 70);
}

export interface GovernanceProvince { id: number; distance: number | null; burden: number; uncovered: number }
export interface GovernanceReport { capacity: number; burden: number; overload: number; provinces: GovernanceProvince[] }
export function governance(eco: Pick<Economy, 'provinces' | 'capitalId'>, world: World, bonus = 0): GovernanceReport {
  const reached = capitalSteps(eco, world);
  const distanceOf = (id: number): number | undefined => stampOf[id] === reached ? distOf[id]! : undefined;
  const loyal = eco.provinces.filter(p => controlOf(p) >= 70);
  const pop = loyal.reduce((n, p) => n + p.pop, 0);
  const shrines = loyal.reduce((n, p) => n + p.slots.filter(s => s?.building === 'shrine' && s.monthsLeft === 0).length, 0);
  const capacity = 5 + Math.min(10, Math.floor(pop / 60)) + Math.min(3, shrines) + bonus;
  // Ids are unique, so this is a strict total order: any sort yields the same priority.
  const priority = eco.provinces.map(p => ({ id: p.id, control: controlOf(p), distance: distanceOf(p.id) ?? null }))
    .sort((a, b) => (a.distance ?? Number.MAX_SAFE_INTEGER) - (b.distance ?? Number.MAX_SAFE_INTEGER)
      || b.control - a.control || a.id - b.id);
  let remaining = capacity;
  const provinces = priority.map(p => {
    const distance = p.distance;
    const burden = provinceBurden(distance, p.control);
    const covered = Math.min(remaining, burden);
    remaining -= covered;
    return { id: p.id, distance, burden, uncovered: burden - covered };
  });
  const burden = provinces.reduce((n, p) => n + p.burden, 0);
  return { capacity, burden, overload: Math.max(0, burden - capacity), provinces };
}
/** Monthly authority upkeep; `percent` is 100 plus the research territorial-upkeep modifier. */
export function upkeepForGovernance({ burden, overload }: Pick<GovernanceReport, 'burden' | 'overload'>, percent = 100): number {
  return Math.floor((30 * Math.max(0, burden - 3) + 50 * overload) * percent / 100);
}
/** `researched: false` gives the upkeep before research discounts (for the breakdown). */
export function governanceUpkeep(eco: Economy, world: World, researched = true): number {
  const { capacity, burden } = governanceLoad(eco, world);
  return upkeepForGovernance({ burden, overload: Math.max(0, burden - capacity) }, researched ? 100 + economyModifiers(eco).territorialUpkeep : 100);
}
/** All control changes use the same pre-update allocation. */
export function updateControl(eco: Economy, world: World, unrest: boolean, famine: boolean, contested: ReadonlySet<number> = new Set()): Economy {
  const report = governance(eco, world);
  const byId = new Map(report.provinces.map(p => [p.id, p]));
  const provinces = eco.provinces.map(p => {
    const entry = byId.get(p.id)!;
    const delta = 6 - 8 * entry.uncovered - (entry.distance === null ? 6 : 0)
      - (unrest ? 5 : 0) - (famine ? 3 : 0) - (contested.has(p.id) ? 5 : 0);
    const control = Math.max(0, Math.min(100, controlOf(p) + delta));
    const lowControlMonths = control < 20 ? (p.lowControlMonths ?? 0) + 1 : p.lowControlMonths === undefined ? undefined : 0;
    return { ...p, control, ...(lowControlMonths === undefined ? {} : { lowControlMonths }) };
  });
  return { ...reconcileCapital(eco), provinces };
}
/** Travelling settlers have already left their homes; subtract new departures once. */
export function projectedSettlement(eco: Economy, world: World, targets: readonly number[], departingHome?: number): GovernanceReport {
  const provinces = [...eco.provinces.map(p => p.id === departingHome ? { ...p, pop: Math.max(0, p.pop - 15) } : p), ...[...new Set(targets)].filter(id => !eco.provinces.some(p => p.id === id))
    .map(id => ({ id, pop: 15, carry: 0, control: 75, way: null, slots: [] }))];
  return governance({ ...eco, provinces }, world);
}
type LoadInput = { capitalId?: number | undefined; provinces: readonly Pick<ProvinceEco, 'id' | 'pop' | 'control' | 'slots'>[] };
// Scratch BFS buffers for `governanceLoad` (distance valid where stamp matches).
let loadStamp = 0;
let stampOf = new Uint32Array(0);
let distOf = new Int32Array(0);
const queueOf: number[] = [];

/** BFS over own land from the capital into the scratch buffers; `distOf[id]` is valid where `stampOf[id]` equals the result. */
function capitalSteps(eco: LoadInput, world: World): number {
  const size = world.provinces.length;
  if (stampOf.length < size) { stampOf = new Uint32Array(size); distOf = new Int32Array(size); loadStamp = 0; }
  // `own` marks members with stamp+1, BFS-reached ones with stamp+2.
  if (loadStamp >= 0xfffffff0) { stampOf.fill(0); loadStamp = 0; }
  const member = loadStamp + 1;
  const reached = loadStamp + 2;
  loadStamp += 2;
  for (const p of eco.provinces) if (p.id >= 0 && p.id < size) stampOf[p.id] = member;
  const capital = capitalOf(eco);
  queueOf.length = 0;
  if (capital !== undefined && world.provinces[capital]?.isLand) { stampOf[capital] = reached; distOf[capital] = 0; queueOf.push(capital); }
  for (let i = 0; i < queueOf.length; i++) {
    const id = queueOf[i]!;
    for (const n of world.provinces[id]?.neighbors ?? []) {
      if (stampOf[n] !== member || !world.provinces[n]?.isLand) continue;
      stampOf[n] = reached;
      distOf[n] = distOf[id]! + 1;
      queueOf.push(n);
    }
  }
  return reached;
}

/** `capacity` and `burden` of `governance()` without the per-province allocation (same rules, same numbers). */
export function governanceLoad(eco: LoadInput, world: World,
  distances?: Map<number, number>,
): Pick<GovernanceReport, 'capacity' | 'burden'> {
  const reached = capitalSteps(eco, world);
  // Optional caller-owned snapshot; never expose the reusable stamped buffers.
  if (distances) {
    distances.clear();
    for (const id of queueOf) distances.set(id, distOf[id]!);
  }
  let pop = 0;
  let shrines = 0;
  let burden = 0;
  for (const p of eco.provinces) {
    const control = controlOf(p);
    if (control >= 70) {
      pop += p.pop;
      for (const s of p.slots) if (s?.building === 'shrine' && s.monthsLeft === 0) shrines++;
    }
    const distance = stampOf[p.id] === reached ? distOf[p.id]! : null;
    burden += provinceBurden(distance, control);
  }
  return { capacity: 5 + Math.min(10, Math.floor(pop / 60)) + Math.min(3, shrines), burden };
}

/** `capacity` and `burden` of `projectedSettlement()` (the AI only compares these). */
export function projectedSettlementLoad(
  eco: Economy, world: World, targets: readonly number[], departingHome?: number,
): Pick<GovernanceReport, 'capacity' | 'burden'> {
  // `governanceLoad` reads only these fields: skip copying the whole economy for every candidate target.
  const own = idSetOf(eco.provinces);
  const provinces: Pick<ProvinceEco, 'id' | 'pop' | 'control' | 'slots'>[] = eco.provinces.map(p => p.id === departingHome ? { ...p, pop: Math.max(0, p.pop - 15) } : p);
  for (const id of new Set(targets)) if (!own.has(id)) provinces.push({ id, pop: 15, control: 75, slots: [] });
  return governanceLoad({ provinces, capitalId: eco.capitalId }, world);
}

function resetControl(p: ProvinceEco, control: number): ProvinceEco {
  const next = { ...p, control, lowControlMonths: 0 };
  delete next.lastControlActionTick;
  return next;
}
export function capturedControl(p: ProvinceEco): ProvinceEco {
  return resetControl(p, 40);
}
export function independentControl(p: ProvinceEco): ProvinceEco {
  return { ...resetControl(p, 75), slots: p.slots.map(s => s?.monthsLeft === 0 ? s : null) };
}
export function strengthenControl(eco: Economy, world: World, id: number, tick: number, contested: ReadonlySet<number> = new Set()): Economy | null {
  const p = eco.provinces.find(p => p.id === id);
  if (!p || controlOf(p) >= 100 || contested.has(id) || eco.authority < 800 || eco.food < 2000
    || tick - (p.lastControlActionTick ?? -90) < 90 || governance(eco, world).provinces.find(p => p.id === id)?.distance == null) return null;
  return { ...eco, authority: eco.authority - 800, food: eco.food - 2000,
    provinces: eco.provinces.map(p => p.id === id ? { ...p, control: Math.min(100, controlOf(p) + 15),
      ...(controlOf(p) + 15 >= 20 ? { lowControlMonths: 0 } : {}), lastControlActionTick: tick } : p) };
}
