import { abandonProvince, type AbandonError, type AbandonState } from '../game/abandonment';
import { buildWarCheck } from '../game/armyPath';
import { monthBreakdown } from '../game/breakdown';
import { authorityCap, monthlyAuthority, report } from '../game/economy';
import { capitalOf, controlOf, governance, governanceUpkeep, productionPercent, strengthenControl, updateControl } from '../game/governance';
import { hasFlint } from '../game/finds';
import { provinceName } from '../game/names';
import { stepRelocations, type RelocationRequest, type RelocationError } from '../game/relocation';
import { orderWorldRelocation, previewWorldRelocation } from '../game/relocationWorld';
import { settlerDays } from '../game/settlers';
import { armyWarriorsByOwner } from '../game/strength';
import { provinceModifiers } from '../game/tech/economyEffects';
import type { Tribe } from '../game/tribes';
import type { World } from '../sim/world/types';
import { formatInt, t } from '../i18n/ru';
import { amount, fill, signed } from './landsElements';

export interface LandsState extends AbandonState { world: World; tick: number; tribes: Tribe[] }
export type LandsFilter = 'all' | 'troubled' | 'captured' | 'disconnected';
export type ControlReason = 'recovery' | 'uncovered' | 'disconnected' | 'unrest' | 'famine' | 'contested';
export type StrengthenError = 'notOwn' | 'fullControl' | 'contested' | 'disconnected' | 'noAuthority' | 'noFood' | 'cooldown';

export function landsContested(state: LandsState): Set<number> {
  const war = buildWarCheck(state.tribes);
  return new Set([...state.armies.filter(a => a.warriors > 0 && war(1, a.owner)).map(a => a.province),
    ...state.battles.map(b => b.province)]);
}
export function strengthenError(state: LandsState, id: number, blocked = landsContested(state)): StrengthenError | null {
  const p = state.eco.provinces.find(p => p.id === id);
  if (!p) return 'notOwn';
  if (controlOf(p) >= 100) return 'fullControl';
  if (blocked.has(id)) return 'contested';
  if (governance(state.eco, state.world).provinces.find(p => p.id === id)?.distance == null) return 'disconnected';
  if (state.eco.authority < 800) return 'noAuthority';
  if (state.eco.food < 2000) return 'noFood';
  if (state.tick - (p.lastControlActionTick ?? -90) < 90) return 'cooldown';
  return null;
}
export function strengthenLand(state: LandsState, id: number) {
  return strengthenControl(state.eco, state.world, id, state.tick, landsContested(state));
}

export function landsModel(state: LandsState) {
  const { eco, world, tick } = state;
  const g = governance(eco, world), capital = capitalOf(eco), blocked = landsContested(state);
  const field = armyWarriorsByOwner(state.armies).get(1) ?? 0;
  const breakdown = monthBreakdown(eco, world, tick, field);
  const unrest = monthlyAuthority(eco, world) < 0;
  const famine = breakdown.food.lines.some(l => l.key === 'unmet' && l.amount > 0);
  const next = updateControl(eco, world, unrest, famine, blocked);
  const byId = new Map(eco.provinces.map(p => [p.id, p]));
  const nextById = new Map(next.provinces.map(p => [p.id, p]));
  const captures = new Map<number, number>();
  for (const e of eco.events) if (e.kind === 'provinceCaptured') captures.set(e.province, e.tick);
  const rows = g.provinces.map(entry => {
    const p = byId.get(entry.id)!;
    const control = controlOf(p);
    const reasons: { kind: ControlReason; delta: number }[] = [{ kind: 'recovery', delta: 6 }];
    if (entry.uncovered) reasons.push({ kind: 'uncovered', delta: -8 * entry.uncovered });
    if (entry.distance === null) reasons.push({ kind: 'disconnected', delta: -6 });
    if (unrest) reasons.push({ kind: 'unrest', delta: -5 });
    if (famine) reasons.push({ kind: 'famine', delta: -3 });
    if (blocked.has(p.id)) reasons.push({ kind: 'contested', delta: -5 });
    const output = report(world, p, breakdown.season, 0, hasFlint(eco, world, p.id), unrest, provinceModifiers(eco, world, p));
    const lastCapture = captures.get(p.id);
    return { ...entry, name: provinceName(eco.seed, p.id), capital: p.id === capital, population: p.pop, cap: output.cap,
      control, change: controlOf(nextById.get(p.id)!) - control, reasons, production: productionPercent(p),
      distancePenalty: entry.distance === null ? 3 : entry.distance >= 7 ? 2 : entry.distance >= 4 ? 1 : 0,
      integrationPenalty: Number(control < 70), lowMonths: p.lowControlMonths ?? 0,
      recent: lastCapture !== undefined && tick - lastCapture <= 365,
      contested: blocked.has(p.id), buildings: p.slots.filter(s => s?.monthsLeft === 0).map(s => s!.building),
      food: output.produce.food - output.eat, wood: output.produce.wood, stone: output.produce.stone };
  });
  const loyal = eco.provinces.filter(p => controlOf(p) >= 70);
  return { ...g, rows, authority: eco.authority, authorityCap: authorityCap(eco), upkeep: governanceUpkeep(eco, world),
    grossUpkeep: governanceUpkeep(eco, world, false), loyalPopulation: loyal.reduce((n, p) => n + p.pop, 0),
    shrineBonus: Math.min(3, loyal.reduce((n, p) => n + p.slots.filter(s => s?.building === 'shrine' && s.monthsLeft === 0).length, 0)),
    atRisk: rows.filter(p => p.control < 20 && !p.capital).length };
}
export type LandRow = ReturnType<typeof landsModel>['rows'][number];
export interface LandTextRow { label: string; value: string; hint?: string }
export function landsRatio(used: number, limit: number): string {
  return fill('lands.ratio', { used: formatInt(used), limit: formatInt(limit) });
}
/** Governance measures edges of the owned-province graph, not travel time. */
export function landsDistance(distance: number | null): string {
  if (distance === null) return t('lands.disconnected');
  if (distance === 0) return t('lands.capital');
  const ending = distance % 10, teens = distance % 100 >= 11 && distance % 100 <= 14;
  const form = !teens && ending === 1 ? 'one' : !teens && ending >= 2 && ending <= 4 ? 'few' : 'many';
  return fill(`lands.distance.${form}`, { n: formatInt(distance) });
}
export function landsListText(p: Pick<LandRow, 'burden' | 'distance' | 'capital'>): string {
  const burden = t('lands.burden') + ': ' + formatInt(p.burden);
  return p.capital ? burden : burden + ' · ' + (p.distance === null ? t('lands.disconnected') : t('lands.distance') + ': ' + landsDistance(p.distance));
}
export function landsSummaryRows(model: Pick<ReturnType<typeof landsModel>, 'burden' | 'capacity' | 'authority' | 'authorityCap' | 'upkeep' | 'grossUpkeep' | 'overload' | 'loyalPopulation' | 'shrineBonus'>): LandTextRow[] {
  const capacityHint = [t('lands.capacityHelp'), t('lands.loyal') + ': ' + formatInt(model.loyalPopulation),
    ...(model.shrineBonus ? [t('lands.shrines') + ': +' + model.shrineBonus] : [])].join('\n');
  const base = 30 * Math.max(0, model.burden - 3), extra = 50 * model.overload;
  const upkeepHint = [t('lands.upkeepFormula'),
    ...(base ? [t('lands.upkeepBase') + ': ' + amount(base)] : []),
    ...(extra ? [t('lands.upkeepExtra') + ': ' + amount(extra)] : []),
    ...(model.grossUpkeep > model.upkeep ? [fill('lands.discount', { n: amount(model.grossUpkeep - model.upkeep) })] : [])].join('\n');
  return [
    { label: t('lands.capacity'), value: landsRatio(model.burden, model.capacity), hint: capacityHint },
    { label: t('lands.authority'), value: landsRatioAmount(model.authority, model.authorityCap) },
    { label: t('lands.upkeep'), value: model.upkeep === 0 ? '0' : '−' + amount(model.upkeep), hint: upkeepHint },
  ];
}
function landsRatioAmount(used: number, limit: number): string {
  return fill('lands.ratio', { used: amount(used), limit: amount(limit) });
}
export function landsBurdenRows(p: Pick<LandRow, 'burden' | 'distancePenalty' | 'integrationPenalty' | 'uncovered' | 'distance' | 'capital'>): LandTextRow[] {
  return [
    { label: t('lands.burden'), value: formatInt(p.burden), hint: t('lands.base') + ': 1' },
    ...(!p.capital ? [{ label: t('lands.distance'), value: landsDistance(p.distance), hint: t('lands.distanceHelp') }] : []),
    ...(p.distancePenalty ? [{ label: t('lands.distancePenalty'), value: '+' + p.distancePenalty }] : []),
    ...(p.integrationPenalty ? [{ label: t('lands.integrationPenalty'), value: '+' + p.integrationPenalty }] : []),
    ...(p.uncovered ? [{ label: t('lands.uncovered'), value: formatInt(p.uncovered) }] : []),
  ];
}
export function landsControlRow(p: Pick<LandRow, 'control' | 'change' | 'reasons'>): LandTextRow {
  const hint = [...p.reasons.filter(r => r.delta !== 0).map(r => t(`lands.reason.${r.kind}`) + ': ' + signed(r.delta)), t('lands.conditional')].join('\n');
  return { label: t('lands.monthlyControl'), value: fill('lands.controlForecast', { now: p.control, next: p.control + p.change, delta: signed(p.change) }), hint };
}
export function landsOutputRows(p: Pick<LandRow, 'food' | 'wood' | 'stone'>): LandTextRow[] {
  return (['food', 'wood', 'stone'] as const).filter(resource => p[resource] !== 0)
    .map(resource => ({ label: t(`resource.${resource}`), value: amount(p[resource]) }));
}
export function filterLands(rows: readonly LandRow[], filter: LandsFilter): LandRow[] {
  return rows.filter(p => filter === 'all' || (filter === 'troubled' && (p.control < 70 || p.change < 0))
    || (filter === 'captured' && p.recent) || (filter === 'disconnected' && p.distance === null));
}
export function landsError(error: RelocationError | AbandonError | StrengthenError): string {
  return t(`lands.error.${error}`);
}

export function relocationModel(state: LandsState, request: RelocationRequest) {
  const { eco, world, tick } = state;
  const preview = previewWorldRelocation(state, world, 1, request);
  if (typeof preview === 'string') return { error: preview } as const;
  const source = eco.provinces.find(p => p.id === request.home)!;
  const target = eco.provinces.find(p => p.id === request.target)!;
  const cap = report(world, target, eco.season).cap;
  const incoming = (eco.relocationGroups ?? []).filter(g => g.target === target.id).reduce((n, g) => n + g.people, 0);
  // Project only this new journey using the same actual daily attrition and food rules.
  // Synthetic stocks permit an explanation even when the real order is unaffordable.
  const projected = orderWorldRelocation({ ...state, eco: { ...eco, food: Math.max(eco.food, preview.food),
    wood: Math.max(eco.wood, preview.wood), authority: Math.max(eco.authority, preview.authority) } },
  world, 1, { ...request, allowOvercrowding: true }, tick);
  if (typeof projected === 'string') return { error: projected } as const;
  let moving = { ...projected.eco, relocationGroups: projected.eco.relocationGroups!.slice(-1) };
  for (let d = 1; d <= preview.days && moving.relocationGroups.length; d++) {
    const next = stepRelocations(moving, world, tick + d).eco;
    moving = { ...next, relocationGroups: next.relocationGroups ?? [] };
  }
  const survivors = moving.provinces.find(p => p.id === target.id)!.pop - target.pop;
  const field = armyWarriorsByOwner(state.armies).get(1) ?? 0;
  const future = { ...moving, food: Math.max(0, eco.food - preview.food + (moving.food - projected.eco.food)),
    provinces: moving.provinces.map(p => p.id === target.id ? { ...p, pop: p.pop + incoming } : p) };
  const projectedFood = monthBreakdown(future, world, tick + preview.days, field).food;
  const foodBalance = projectedFood.lines.filter(l => l.key !== 'unmet' && l.key !== 'cap').reduce((n, l) => n + l.amount, 0);
  const error: RelocationError | null = eco.food < preview.food ? 'noFood' : eco.wood < preview.wood ? 'noWood'
    : eco.authority < preview.authority ? 'noAuthority' : null;
  return { error, preview, survivors, deaths: preview.departures - survivors, sourceBefore: source.pop, sourceAfter: source.pop - preview.departures,
    targetBefore: target.pop, targetAfter: target.pop + survivors + incoming, cap, foodBalance,
    risky: preview.overcrowding || preview.departures > survivors || foodBalance < 0 || request.fullEvacuation === true };
}
export function abandonmentModel(state: LandsState, id: number) {
  const result = abandonProvince(state, state.world, 1, id, state.tick);
  if (typeof result === 'string') return { error: result } as const;
  const before = governance(state.eco, state.world), after = governance(result.eco, state.world);
  const disconnected = after.provinces.filter(p => p.distance === null && before.provinces.some(q => q.id === p.id && q.distance !== null)).map(p => p.id);
  const p = state.eco.provinces.find(p => p.id === id)!;
  const child = result.tribes.find(t => !state.tribes.some(old => old.id === t.id));
  return { error: null, population: p.pop, independent: !!child, buildings: p.slots.filter(s => s?.monthsLeft === 0).length,
    projects: p.slots.filter(s => (s?.monthsLeft ?? 0) > 0).length,
    musters: (state.eco.musterOrders ?? []).filter(o => o.province === id).length,
    affectedGroups: (state.eco.relocationGroups ?? []).filter(g => g.home === id || g.target === id || g.province === id || g.next === id || g.path.includes(id)).length,
    burdenBefore: before.burden, capacityBefore: before.capacity, burdenAfter: after.burden, capacityAfter: after.capacity,
    upkeepBefore: governanceUpkeep(state.eco, state.world), upkeepAfter: governanceUpkeep(result.eco, state.world), disconnected,
    foodShare: child?.eco.food ?? 0, woodShare: child?.eco.wood ?? 0, stoneShare: child?.eco.stone ?? 0 };
}
export function journeyDays(world: World, g: NonNullable<LandsState['eco']['relocationGroups']>[number]): number | null {
  return g.displacedDays > 0 ? null : g.daysLeft + g.path.reduce((sum, id) => sum + settlerDays(world, id), 0);
}
