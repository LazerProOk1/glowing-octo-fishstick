import type { Army, ArmyState, RecruitError } from './armies';
import { nextArmyId, GATHER_DAYS, WOOD_PER_WARRIOR, DISBAND_RETURN_DAYS } from './armies';
import { nextOwnerNumber } from './armyMerge';
import { buildWarCheck } from './armyPath';
import { pushEvents, type Economy } from './economy';
import { controlOf } from './governance';
import { localAvailable, manpower, MIN_RESIDENTS } from './manpower';

export interface MusterOrder {
  id: number;
  province: number;
  requested: number;
  gathered: number;
  gatherCarry: number;
  trainingDaysLeft: number;
  phase: 'gathering' | 'training';
  paidWood: number;
}

export function contested(
  state: Pick<ArmyState, 'armies' | 'tribes'>, owner: number, province: number,
  atWar: (a: number, b: number) => boolean = buildWarCheck(state.tribes),
): boolean {
  return state.armies.some(a => a.province === province && a.warriors > 0
    && (a.gatherDays ?? 0) === 0 && atWar(owner, a.owner));
}

export function musterError(eco: Economy, armies: readonly Army[], owner: number, province: number, size: number): RecruitError | null {
  const p = eco.provinces.find(p => p.id === province);
  if (!p) return 'notOwn';
  if (controlOf(p) < 70) return 'control';
  if (!Number.isSafeInteger(size) || size < 5 || size > localAvailable(p)) return 'noPeople';
  const m = manpower(eco, armies, owner);
  if (m.slots >= m.armyLimit || size > m.available || (eco.musterOrders ?? []).some(o => o.province === province)) return 'limit';
  return eco.wood < size * WOOD_PER_WARRIOR ? 'noWood' : null;
}

export function orderMuster(eco: Economy, state: Pick<ArmyState, 'armies' | 'tribes'>, owner: number, province: number, size: number): Economy | RecruitError {
  const error = musterError(eco, state.armies, owner, province, size);
  if (error !== null) return error;
  if (contested(state, owner, province)) return 'noPeople';
  const id = eco.nextMusterId ?? 1;
  const paidWood = size * WOOD_PER_WARRIOR;
  const order: MusterOrder = { id, province, requested: size, gathered: 0, gatherCarry: 0, trainingDaysLeft: GATHER_DAYS, phase: 'gathering', paidWood };
  return { ...eco, wood: eco.wood - paidWood, nextMusterId: id + 1, musterOrders: [...(eco.musterOrders ?? []), order] };
}

export function cancelMuster(eco: Economy, id: number): Economy {
  const order = eco.musterOrders?.find(o => o.id === id);
  if (!order) return eco;
  const returningWarriors = [...(eco.returningWarriors ?? [])];
  if (order.gathered > 0) returningWarriors.push({ province: order.province, warriors: order.gathered, daysLeft: DISBAND_RETURN_DAYS });
  return { ...eco, returningWarriors, wood: eco.wood + (order.requested - order.gathered) * WOOD_PER_WARRIOR,
    musterOrders: eco.musterOrders!.filter(o => o.id !== id) };
}

/** Daily gathering and training for either owner; never mutates its input. */
export function stepMusters(eco: Economy, owner: number, state: Pick<ArmyState, 'armies' | 'tribes'>, tick = 0): { eco: Economy; armies: Army[] } {
  if (!eco.musterOrders?.length) return { eco, armies: state.armies as Army[] };
  // Copy-on-write: untouched provinces and lists keep their identity (shared id sets and ownership stay valid).
  let armies = state.armies as Army[];
  let provinces = eco.provinces;
  const orders: MusterOrder[] = [];
  let nextEco = eco;
  let atWar: ((a: number, b: number) => boolean) | undefined;
  for (const raw of eco.musterOrders) {
    const index = provinces.findIndex(p => p.id === raw.province);
    const p = provinces[index];
    if (!p) {
      nextEco = cancelMuster(nextEco, raw.id);
      continue;
    }
    const o = { ...raw };
    if ((p.control ?? 100) < 70 || contested(state, owner, p.id, atWar ??= buildWarCheck(state.tribes))) { orders.push(o); continue; }
    if (o.phase === 'gathering') {
      o.gatherCarry += Math.max(5, Math.floor(p.pop / 5));
      const take = Math.max(0, Math.min(Math.floor(o.gatherCarry / 10), o.requested - o.gathered, p.pop - MIN_RESIDENTS));
      o.gatherCarry %= 10;
      if (take !== 0) {
        if (provinces === eco.provinces) provinces = provinces.slice();
        provinces[index] = { ...p, pop: p.pop - take };
      }
      o.gathered += take;
      if (o.gathered === o.requested) o.phase = 'training';
    } else {
      o.trainingDaysLeft -= 1;
      if (o.trainingDaysLeft === 0) {
        if (armies === state.armies) armies = [...armies];
        armies.push({ id: nextArmyId(armies), num: nextOwnerNumber(armies, owner), owner, province: p.id,
          warriors: o.gathered, startWarriors: o.gathered, task: 'defend', target: null, path: [], daysLeft: 0,
          battle: null, occupyDays: 0, kind: 'regular', recruitmentOriginCounts: [{ province: p.id, warriors: o.gathered }] });
        nextEco = pushEvents(nextEco, [{ kind: 'armyReady', tick, province: p.id, warriors: o.gathered }]);
        continue;
      }
    }
    orders.push(o);
  }
  return { eco: { ...nextEco, provinces, musterOrders: orders }, armies };
}

export function validMusterOrders(eco: Record<string, unknown>): boolean {
  const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  if (eco.musterOrders === undefined) return eco.nextMusterId === undefined || (integer(eco.nextMusterId) && eco.nextMusterId > 0);
  if (!Array.isArray(eco.musterOrders) || !integer(eco.nextMusterId) || eco.nextMusterId < 1) return false;
  const ids = new Set<number>();
  const sites = new Set<number>();
  const nextId = eco.nextMusterId;
  return eco.musterOrders.every((v: unknown) => {
    if (typeof v !== 'object' || v === null) return false;
    const o = v as Record<string, unknown>;
    if (!integer(o.id) || o.id < 1 || o.id >= nextId || ids.has(o.id)
      || !integer(o.province) || sites.has(o.province) || !integer(o.requested) || o.requested < 5
      || !integer(o.gathered) || o.gathered > o.requested || !integer(o.gatherCarry) || o.gatherCarry >= 10
      || !integer(o.trainingDaysLeft) || o.trainingDaysLeft < 1 || o.trainingDaysLeft > GATHER_DAYS
      || !integer(o.paidWood) || o.paidWood !== o.requested * WOOD_PER_WARRIOR
      || (o.phase !== 'gathering' && o.phase !== 'training')
      || (o.phase === 'training' ? o.gathered !== o.requested : o.gathered === o.requested || o.trainingDaysLeft !== GATHER_DAYS)) return false;
    ids.add(o.id); sites.add(o.province);
    return Array.isArray(eco.provinces) && eco.provinces.some((p: unknown) => typeof p === 'object' && p !== null && 'id' in p && p.id === o.province);
  });
}

/** Ownership changes invalidate orders without progressing their timers. */
export function reconcileMusters(eco: Economy): Economy {
  for (const o of eco.musterOrders ?? []) if (!eco.provinces.some(p => p.id === o.province)) eco = cancelMuster(eco, o.id);
  return eco;
}

/** Conservative forecast: all reserved people leave work immediately but keep eating. */
export function projectMusters(eco: Economy, fieldWarriors: number): { eco: Economy; warriors: number } {
  const unfilled = new Map<number, number>();
  for (const o of eco.musterOrders ?? []) unfilled.set(o.province, o.requested - o.gathered);
  let detached = 0;
  const provinces = eco.provinces.map(p => {
    const count = Math.min(Math.max(0, p.pop - MIN_RESIDENTS), unfilled.get(p.id) ?? 0);
    detached += count;
    return count === 0 ? p : { ...p, pop: p.pop - count };
  });
  return { eco: { ...eco, provinces }, warriors: fieldWarriors + detached };
}
