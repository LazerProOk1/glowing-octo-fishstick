import { GATHER_DAYS, WOOD_PER_WARRIOR, recruitArmy, recruitError, type ArmyState } from '../game/armies';
import { monthBreakdown } from '../game/breakdown';
import { dateOfTick } from '../game/calendar';
import { fillText } from '../game/choices';
import { foodProjection } from '../game/economy';
import { playerFoodPayments } from '../game/foodOutlook';
import { localAvailable, manpower, MIN_RESIDENTS } from '../game/manpower';
import { contested, projectMusters, type MusterOrder } from '../game/recruitment';
import { combatReady } from '../game/militia';
import { armyWarriorsByOwner, readinessStrength, readyWarriorsByOwner, warriors } from '../game/strength';
import { formatInt, t } from '../i18n/ru';
import { MONTHS_PREPOSITIONAL } from '../i18n/ruMidgame';
import { MARK_DIM, MARK_VALID } from '../render/provinceState';
import { recruitErrorText } from './armyControl';

export function militarySummary(state: ArmyState) {
  const people = manpower(state.eco, state.armies, 1);
  const own = state.armies.filter(a => a.owner === 1);
  const orders = state.eco.musterOrders ?? [];
  const gathering = orders.filter(o => o.phase === 'gathering');
  const ready = own.filter(a => a.kind !== 'militia' && combatReady(a)).reduce((n, a) => n + a.warriors, 0);
  const militia = own.filter(a => a.kind === 'militia' && combatReady(a)).reduce((n, a) => n + a.warriors, 0);
  const training = orders.filter(o => o.phase === 'training').reduce((n, o) => n + o.gathered, 0)
    + own.filter(a => (a.gatherDays ?? 0) > 0).reduce((n, a) => n + a.warriors, 0);
  return { ...people, ready, militia, training,
    requested: orders.reduce((n, o) => n + o.requested, 0),
    gathered: gathering.reduce((n, o) => n + o.gathered, 0),
    gatheringRequested: gathering.reduce((n, o) => n + o.requested, 0),
    returning: (state.eco.returningWarriors ?? []).reduce((n, o) => n + o.warriors, 0),
    strength: readinessStrength(state.eco, state.armies, 1) };
}

/** Explain the same readiness estimate used by the diplomacy cards. */
export function militaryStrengthHint(state: ArmyState): string {
  const { ready, militia } = militarySummary(state);
  return fillText(t('military.strengthHint'), {
    ready: formatInt(ready), militia: formatInt(militia),
    effective: formatInt(readyWarriorsByOwner(state.armies).get(1) ?? 0),
    reserve: formatInt(warriors(state.eco)),
    bonus: formatInt(5 * Math.min(state.eco.provinces.length, 10)),
  });
}

export function recruitSite(state: ArmyState, province: number): { max: number; blocker: string | null } {
  const p = state.eco.provinces.find(p => p.id === province);
  if (!p) return { max: 0, blocker: t('army.recruitErr.notOwn') };
  if (state.eco.musterOrders?.some(o => o.province === province)) return { max: 0, blocker: t('military.already') };
  if ((p.control ?? 100) < 70) return { max: 0, blocker: t('military.control') };
  if (contested(state, 1, province)) return { max: 0, blocker: t('military.enemy') };
  const error = recruitError(state, province, 5);
  if (error !== null) return { max: 0, blocker: recruitErrorText(error) };
  const m = manpower(state.eco, state.armies, 1);
  return { max: Math.min(localAvailable(p), m.available, Math.floor(state.eco.wood / WOOD_PER_WARRIOR)), blocker: null };
}

/** Same integer carry as actual gathering, with fixed population apart from departing recruits. */
export function musterDays(pop: number, remaining: number, carry = 0): number | null {
  if (remaining > Math.max(0, pop - MIN_RESIDENTS)) return null;
  let days = 0;
  while (remaining > 0) {
    carry += Math.max(5, Math.floor(pop / 5));
    const take = Math.min(remaining, Math.floor(carry / 10));
    carry %= 10; pop -= take; remaining -= take; days++;
  }
  return days;
}

export function musterStatus(state: ArmyState, order: MusterOrder) {
  const p = state.eco.provinces.find(p => p.id === order.province);
  const blocker = !p ? t('army.recruitErr.notOwn') : (p.control ?? 100) < 70 ? t('military.control')
    : contested(state, 1, p.id) ? t('military.enemy')
    : order.phase === 'gathering' && p.pop - MIN_RESIDENTS < order.requested - order.gathered ? t('military.reserve') : null;
  const gathering = p ? musterDays(p.pop, order.requested - order.gathered, order.gatherCarry) : null;
  return { blocker, days: blocker || gathering === null ? null : gathering + order.trainingDaysLeft,
    refund: (order.requested - order.gathered) * WOOD_PER_WARRIOR };
}

/** Forecast only until first depletion, just like the economy's existing model. */
export function militaryFoodForecast(state: ArmyState, tick: number) {
  const field = armyWarriorsByOwner(state.armies).get(1) ?? 0;
  const projected = projectMusters(state.eco, field);
  const payments = playerFoodPayments(state.tribes, state.eco.monthsRun);
  const path = foodProjection(projected.eco, state.world, tick, 12, projected.warriors, payments);
  const stock = Array.from({ length: 12 }, (_, i) => path[i] === undefined ? null : Math.max(0, path[i]!));
  const empty = stock.findIndex(n => n === 0);
  return { stock, firstShortage: state.eco.food <= 0 ? 0 : empty < 0 ? null : empty + 1,
    minimum: state.eco.food <= 0 ? 0 : Math.min(...path.map(n => Math.max(0, n))) };
}

/** Stock is in hundredths. Use the same whole-unit display as the resource bar.
 * The forecast stops at depletion, so never invent an end-of-year stock after a shortage.
 */
export function militaryForecastLine(forecast: ReturnType<typeof militaryFoodForecast>, tick: number): string {
  const month = (elapsed: number): string =>
    MONTHS_PREPOSITIONAL[(dateOfTick(tick).month + elapsed - 1) % 12] ?? '';
  if (forecast.firstShortage === 0) return t('military.forecastEmpty');
  if (forecast.firstShortage !== null) return fillText(t('military.forecastShortage'), {
    month: month(forecast.firstShortage), n: formatInt(forecast.firstShortage),
  });
  const end = forecast.stock[11];
  const minimumAt = forecast.stock.indexOf(forecast.minimum);
  if (end === undefined || end === null || minimumAt < 0) return t('military.afterShortage');
  return fillText(t('military.forecastYear'), {
    end: formatInt(Math.floor(end / 100)), min: formatInt(Math.floor(forecast.minimum / 100)),
    month: month(minimumAt + 1),
  });
}

export function recruitmentPreview(state: ArmyState, province: number, size: number, tick: number) {
  const ordered = recruitArmy(state, province, size);
  if (typeof ordered === 'string') return null;
  const field = armyWarriorsByOwner(state.armies).get(1) ?? 0;
  const baseline = projectMusters(state.eco, field);
  const projected = projectMusters(ordered.eco, field);
  const before = monthBreakdown(baseline.eco, state.world, tick, baseline.warriors);
  const after = monthBreakdown(projected.eco, state.world, tick, projected.warriors);
  const due = playerFoodPayments(state.tribes, state.eco.monthsRun)?.[0] ?? 0;
  // As in the resource bar, collect after production and storage, and never more than is in stock.
  const netFood = (stock: number, change: number) => change - Math.min(Math.max(0, stock + change), due);
  const food = netFood(projected.eco.food, after.food.total);
  const local = state.eco.provinces.find(p => p.id === province)!;
  return { ...militaryFoodForecast(ordered, tick), cost: state.eco.wood - ordered.eco.wood,
    before: militarySummary(state).civilians, after: projected.eco.provinces.reduce((n, p) => n + p.pop, 0),
    food, wood: after.wood.total, stone: after.stone.total,
    foodDelta: food - netFood(baseline.eco.food, before.food.total), woodDelta: after.wood.total - before.wood.total,
    stoneDelta: after.stone.total - before.stone.total,
    days: (musterDays(local.pop, size) ?? 0) + GATHER_DAYS };
}

export function recruitmentMarks(state: ArmyState): Uint8Array {
  const marks = new Uint8Array(state.world.provinces.length);
  for (const p of state.world.provinces) if (p.isLand) marks[p.id] = MARK_DIM;
  for (const p of state.eco.provinces) if (recruitSite(state, p.id).max >= 5) marks[p.id] = MARK_VALID;
  return marks;
}
