import type { World } from '../sim/world/types';
import { abandonProvince, type AbandonState } from './abandonment';
import { FOOD_PER_PERSON, report, totalPop, type Economy } from './economy';
import { capitalOf, controlOf, governanceLoad, provinceBurden, strengthenControl, type GovernanceReport } from './governance';
import { orderWorldRelocation, previewWorldRelocation, type RelocationWorldState } from './relocationWorld';
import type { Tribe } from './tribes';

/** Decisions are monthly only. Do not retain caches across simulation steps or saves. */
export function recoveryNeeded(eco: Economy, load: Pick<GovernanceReport, 'capacity' | 'burden'>): boolean {
  return !!eco.unrest || eco.famineStreak > 0 || load.burden > load.capacity + 1
    || eco.provinces.some(p => controlOf(p) < 40);
}

/** No new voluntary war when administration is already in crisis. Allies may still join a defensive war. */
export function canStartExpansionWar(eco: Economy, world: World): boolean {
  return !recoveryNeeded(eco, governanceLoad(eco, world));
}

/** Cheap conservative upper bound: a conquest starts at control 40 and adds no loyal population.
 * Connecting other holdings can only lower this estimate. Reuse one capital BFS per owner,
 * not one projected governance calculation per enemy province or search node.
 */
export function conquestPolicy(eco: Economy, world: World) {
  const distances = new Map<number, number>();
  const plan = governanceLoad(eco, world, distances);
  const own = new Set(eco.provinces.map(p => p.id));
  const memo = new Map<number, number>();
  const reserved = new Set<number>();
  const recovering = recoveryNeeded(eco, plan);
  let plannedBurden = 0;
  const cost = (target: number): number => {
    if (own.has(target)) return 0;
    const cached = memo.get(target);
    if (cached !== undefined) return cached;
    let distance: number | null = null;
    for (const id of world.provinces[target]?.neighbors ?? []) {
      const d = distances.get(id);
      if (d != null && (distance === null || d + 1 < distance)) distance = d + 1;
    }
    const burden = provinceBurden(distance, 40);
    memo.set(target, burden);
    return burden;
  };
  const fits = (burden: number) => 4 * (plan.burden + burden) <= 5 * plan.capacity;
  // Search goals remain stable for the whole monthly pass (including cached paths).
  const allows = (target: number) => own.has(target) || (!recovering && fits(cost(target)));
  const commitExisting = (target: number): void => {
    if (own.has(target) || reserved.has(target)) return;
    reserved.add(target);
    plannedBurden += cost(target);
  };
  const reserve = (target: number): boolean => {
    if (!allows(target)) return false;
    if (own.has(target) || reserved.has(target)) return true;
    if (!fits(plannedBurden + cost(target))) return false;
    commitExisting(target);
    return true;
  };
  return { allows, reserve, commitExisting, canExpand: !recovering && fits(provinceBurden(0, 40)) };
}

type RecoveryState = RelocationWorldState & Pick<AbandonState, 'settlers'>;

function evacuate(state: RecoveryState, tribe: Tribe, world: World, source: number, plan: GovernanceReport, tick: number) {
  const { eco } = tribe;
  if (eco.monthsRun % 3 !== 0 || eco.unrest || eco.famineStreak > 0 || eco.relocationGroups?.some(g => g.home === source)) return null;
  const p = eco.provinces.find(p => p.id === source)!;
  // Do not evacuate a disconnected enclave through someone else's land, nor spend the food reserve.
  const sourceDistance = plan.provinces.find(p => p.id === source)?.distance;
  const reserve = totalPop(eco) * FOOD_PER_PERSON * 3;
  if (p.pop <= 15 || sourceDistance == null || eco.food <= reserve) return null;
  const distances = new Map(plan.provinces.map(p => [p.id, p.distance]));
  const destinations = eco.provinces.filter(q => q.id !== source && controlOf(q) >= 70 && distances.get(q.id) != null)
    .map(q => ({ id: q.id, space: report(world, q, eco.season).cap - q.pop
      - (eco.relocationGroups ?? []).filter(g => g.target === q.id).reduce((n, g) => n + g.people, 0) }))
    .filter(q => q.space >= 5).sort((a, b) => b.space - a.space || a.id - b.id);
  // A bounded shortlist, evaluated only every third month; the shared preview validates the real route.
  for (const dest of destinations.slice(0, 2)) {
    const request = { home: source, target: dest.id, requested: Math.min(p.pop - 15, dest.space) };
    const preview = previewWorldRelocation(state, world, tribe.id, request);
    if (typeof preview === 'string' || preview.overcrowding || preview.departures < 5
      || eco.food - preview.food < reserve) continue;
    const result = orderWorldRelocation(state, world, tribe.id, request, tick);
    if (typeof result !== 'string') return result.tribes;
  }
  return null;
}

/** One deliberate land action per owner/month, before secession. Commands do all charging and validation. */
export function recoverTerritory(state: RecoveryState, tribe: Tribe, world: World, plan: GovernanceReport,
  tick: number, contested: ReadonlySet<number>): Tribe[] | null {
  const { eco } = tribe;
  if (!eco.provinces.some(p => controlOf(p) < 70)) return null;
  const capital = capitalOf(eco);
  const byId = new Map(plan.provinces.map(p => [p.id, p]));
  const troubled = eco.provinces.filter(p => controlOf(p) < 70 && !contested.has(p.id))
    .sort((a, b) => controlOf(a) - controlOf(b) || a.id - b.id);
  // A fully uncovered distant settlement loses control faster than repeated paid actions can restore it.
  const candidates = troubled.filter(p => {
    const entry = byId.get(p.id)!;
    return p.id !== capital && (entry.distance === null && (entry.uncovered > 0 || controlOf(p) < 40)
      || entry.uncovered >= 2 && controlOf(p) < 40)
      && !eco.relocationGroups?.some(g => g.home === p.id || g.target === p.id);
  }).sort((a, b) => {
    const x = byId.get(a.id)!, y = byId.get(b.id)!;
    return Number(y.distance === null) - Number(x.distance === null)
      || y.uncovered - x.uncovered || a.pop - b.pop || a.id - b.id;
  });
  let consideredRelocation = false;
  for (const p of candidates.slice(0, 3)) {
    const entry = byId.get(p.id)!;
    // Do not cut the road to other holdings or give away more administration capacity than we save.
    const after = governanceLoad({ ...eco, provinces: eco.provinces.filter(q => q.id !== p.id) }, world);
    if (after.burden >= plan.burden || after.burden - after.capacity > plan.burden - plan.capacity) continue;
    if (!consideredRelocation && entry.distance !== null && p.pop >= 30 && controlOf(p) >= 20) {
      consideredRelocation = true;
      const relocated = evacuate(state, tribe, world, p.id, plan, tick);
      if (relocated) return relocated;
    }
    const result = abandonProvince(state, world, tribe.id, p.id, tick);
    if (typeof result !== 'string') return result.tribes;
  }
  // Stabilise connected, salvageable land. One covered unit of overload can be offset by the shared action.
  if (eco.food >= totalPop(eco) * FOOD_PER_PERSON + 2000) {
    for (const p of troubled) {
      const entry = byId.get(p.id)!;
      if (entry.distance === null || entry.uncovered > 1 && controlOf(p) < 55) continue;
      const next = strengthenControl(eco, world, p.id, tick, contested);
      if (next) return state.tribes.map(t => t.id === tribe.id ? { ...t, eco: next } : t);
    }
  }
  return null;
}
