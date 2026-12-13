import type { World } from '../sim/world/types';
import { dateOfTick } from './calendar';
import { pushEvents, report, type Economy } from './economy';
import { controlOf } from './governance';
import { relocationRoute } from './relocationRoute';
import { seasonOfMonth } from './seasons';
import { settlerDays } from './settlers';

export interface RelocationGroup {
  id: number;
  home: number;
  province: number;
  target: number;
  path: number[];
  next: number | null;
  daysLeft: number;
  people: number;
  initialPeople: number;
  foodRemaining: number;
  foodCarry: number;
  attritionCarry: number;
  elapsedDays: number;
  displacedDays: number;
}
export const MAX_RELOCATIONS = 3;
export const DISPLACED_LIMIT = 30;
export type RelocationError = 'notOwn' | 'sameProvince' | 'contested' | 'noPeople' | 'busy' | 'limit' | 'unreachable'
  | 'noFood' | 'noWood' | 'noAuthority' | 'overcrowding' | 'notFound';
export interface RelocationRequest { home: number; target: number; requested: number; fullEvacuation?: boolean; allowOvercrowding?: boolean }
export interface RelocationPreview {
  requested: number; departures: number; refusals: number; willingness: number;
  route: number[]; days: number; food: number; wood: number; authority: number; overcrowding: boolean;
}
export { relocationPeople } from './manpower';
function safeLand(eco: Economy, contested: ReadonlySet<number>): Set<number> {
  return new Set(eco.provinces.filter(p => !contested.has(p.id)).map(p => p.id));
}

export function previewRelocation(eco: Economy, world: World, request: RelocationRequest, contested: ReadonlySet<number> = new Set()): RelocationPreview | RelocationError {
  const { home, target, requested } = request;
  const source = eco.provinces.find(p => p.id === home);
  const destination = eco.provinces.find(p => p.id === target);
  if (!source || !destination || !world.provinces[home]?.isLand || !world.provinces[target]?.isLand) return 'notOwn';
  if (home === target) return 'sameProvince';
  if (contested.has(home) || contested.has(target)) return 'contested';
  if (!Number.isSafeInteger(requested) || requested > Math.floor(Number.MAX_SAFE_INTEGER / 1000) || requested <= 0 || requested > source.pop - (request.fullEvacuation ? 0 : 15)) return 'noPeople';
  if (eco.relocationGroups?.some(g => g.home === home)) return 'busy';
  if ((eco.relocationGroups?.length ?? 0) >= MAX_RELOCATIONS) return 'limit';
  const willingness = Math.max(35, Math.min(100, 30 + Math.floor(controlOf(source) * 70 / 100)));
  const departures = Math.floor(requested * willingness / 100);
  if (departures === 0) return 'noPeople';
  const route = relocationRoute(world, home, safeLand(eco, contested), id => id === target);
  if (!route?.length) return 'unreachable';
  const days = route.reduce((n, id) => n + settlerDays(world, id), 0);
  const food = departures * (2 + Math.ceil(days / 30)) * 100;
  if (!Number.isSafeInteger(food)) return 'noPeople';
  const incoming = (eco.relocationGroups ?? []).filter(g => g.target === target).reduce((n, g) => n + g.people, 0);
  return { requested, departures, refusals: requested - departures, willingness, route, days,
    food, wood: Math.ceil(departures / 2) * 100,
    authority: (5 + Math.ceil(requested / 10) + (controlOf(source) < 70 ? 5 : 0)) * 100,
    overcrowding: destination.pop + incoming + departures > report(world, destination, eco.season).cap };
}

function withRoute(group: RelocationGroup, world: World, route: readonly number[], target: number): RelocationGroup {
  const next = route[0] ?? null;
  return { ...group, target, next, path: route.slice(1), displacedDays: 0,
    daysLeft: next === null ? 0 : next === group.next && group.daysLeft > 0 ? group.daysLeft : settlerDays(world, next) };
}
export function orderRelocation(eco: Economy, world: World, request: RelocationRequest, tick: number, contested: ReadonlySet<number> = new Set()): Economy | RelocationError {
  const preview = previewRelocation(eco, world, request, contested);
  if (typeof preview === 'string') return preview;
  if (preview.overcrowding && !request.allowOvercrowding) return 'overcrowding';
  if (eco.food < preview.food) return 'noFood';
  if (eco.wood < preview.wood) return 'noWood';
  if (eco.authority < preview.authority) return 'noAuthority';
  const id = eco.nextRelocationId ?? (1 + Math.max(0, ...(eco.relocationGroups ?? []).map(g => g.id)));
  if (!Number.isSafeInteger(id + 1)) return 'limit';
  const group = withRoute({ id, home: request.home, province: request.home, target: request.target, path: [], next: null, daysLeft: 0,
    people: preview.departures, initialPeople: preview.departures, foodRemaining: preview.food, foodCarry: 0,
    attritionCarry: 0, elapsedDays: 0, displacedDays: 0 }, world, preview.route, request.target);
  return pushEvents({ ...eco, food: eco.food - preview.food, wood: eco.wood - preview.wood, authority: eco.authority - preview.authority,
    provinces: eco.provinces.map(p => p.id === request.home ? { ...p, pop: p.pop - preview.departures } : p),
    relocationGroups: [...(eco.relocationGroups ?? []), group], nextRelocationId: id + 1 },
  [{ kind: 'relocationStarted', tick, province: request.home, target: request.target, people: preview.departures }]);
}

/** A cancellation is a new journey back, never a stock or population rollback. */
export function cancelRelocation(eco: Economy, world: World, id: number, contested: ReadonlySet<number> = new Set()): Economy | RelocationError {
  const group = eco.relocationGroups?.find(g => g.id === id);
  if (!group) return 'notFound';
  const safe = safeLand(eco, contested);
  const route = relocationRoute(world, group.province, safe, p => p === group.home);
  if (route === null) return 'unreachable';
  return { ...eco, relocationGroups: eco.relocationGroups!.map(g => g.id === id ? withRoute(g, world, route, g.home) : g) };
}

function consumeDay(group: RelocationGroup, winter: boolean): RelocationGroup {
  const use = group.foodCarry + group.people * 100;
  const wanted = Math.floor(use / 30);
  const hunger = group.foodRemaining === 0 || wanted > group.foodRemaining;
  const attrition = group.attritionCarry + group.people * (1 + Number(winter) + Number(hunger));
  const deaths = Math.min(group.people, Math.floor(attrition / 1000));
  return { ...group, people: group.people - deaths, foodRemaining: Math.max(0, group.foodRemaining - wanted),
    foodCarry: use % 30, attritionCarry: attrition % 1000, elapsedDays: group.elapsedDays + 1 };
}

export interface DisplacedRefuge { group: RelocationGroup }
export interface RelocationStep { eco: Economy; refugees: DisplacedRefuge[] }

/** Move one economic day. A lost target or illegal edge never deposits people remotely. */
export function stepRelocations(eco: Economy, world: World, tick: number, contested: ReadonlySet<number> = new Set()): RelocationStep {
  if (!eco.relocationGroups?.length || tick <= 0) return { eco, refugees: [] };
  const safe = safeLand(eco, contested);
  const winter = seasonOfMonth(dateOfTick(tick).month) === 'winter';
  const groups: RelocationGroup[] = [], refugees: DisplacedRefuge[] = [];
  let result = eco;
  for (const original of eco.relocationGroups) {
    let g = original;
    const legal = g.displacedDays === 0 && safe.has(g.target) && (g.next === null ? g.province === g.target
      : safe.has(g.next) && g.path.every(id => safe.has(id)));
    if (!legal) {
      // Only the current physical province may be outside the safe set; every entered step must be safe.
      let route = relocationRoute(world, g.province, safe, id => id === g.target);
      if (route === null) route = relocationRoute(world, g.province, safe, id => id !== g.province);
      if (route === null && safe.has(g.province)) route = [];
      if (route !== null) {
        const target = route.at(-1) ?? g.province;
        if (target !== g.target) result = pushEvents(result, [{ kind: 'relocationRedirected', tick, province: g.province, target, people: g.people }]);
        g = withRoute(g, world, route, target);
      } else {
        g = { ...g, next: null, path: [], daysLeft: 0, displacedDays: g.displacedDays + 1 };
      }
    }
    g = consumeDay(g, winter);
    if (g.people === 0) {
      result = pushEvents(result, [{ kind: 'relocationLost', tick, province: g.province, deaths: g.initialPeople }]);
      continue;
    }
    if (g.displacedDays >= DISPLACED_LIMIT) { refugees.push({ group: g }); continue; }
    if (g.displacedDays > 0) { groups.push(g); continue; }
    if (g.next !== null) {
      g = { ...g, daysLeft: g.daysLeft - 1 };
      if (g.daysLeft === 0) {
        const arrived = g.next!;
        const next = g.path[0] ?? null;
        g = { ...g, province: arrived, next, path: g.path.slice(1), daysLeft: next === null ? 0 : settlerDays(world, next) };
      }
    }
    if (g.next === null && g.province === g.target && safe.has(g.province)) {
      result = pushEvents({ ...result, food: result.food + g.foodRemaining,
        provinces: result.provinces.map(p => p.id === g.province ? { ...p, pop: p.pop + g.people } : p) },
      [{ kind: 'relocationArrived', tick, province: g.province, people: g.people, deaths: g.initialPeople - g.people }]);
    } else groups.push(g);
  }
  return { eco: { ...result, relocationGroups: groups }, refugees };
}
