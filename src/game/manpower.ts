import type { Army } from './armies';
import type { Economy, ProvinceEco } from './economy';

export const LEVY_PERCENT = 25;
export const MIN_RESIDENTS = 25;

export const relocationPeople = (eco: Economy): number => (eco.relocationGroups ?? []).reduce((n, g) => n + g.people, 0);

export function otherMilitaryPeople(eco: Economy): number {
  return (eco.musterOrders ?? []).reduce((n, o) => n + o.gathered, 0)
    + (eco.returningWarriors ?? []).reduce((n, o) => n + o.warriors, 0);
}

export function manpower(eco: Economy, armies: readonly Army[], owner: number) {
  const field = armies.filter(a => a.owner === owner);
  const orders = eco.musterOrders ?? [];
  const civilians = eco.provinces.reduce((n, p) => n + p.pop, 0);
  const detached = field.reduce((n, a) => n + a.warriors, 0) + otherMilitaryPeople(eco);
  const population = civilians + detached + relocationPeople(eco);
  const committed = detached + orders.reduce((n, o) => n + o.requested - o.gathered, 0);
  const limit = Math.floor(population * LEVY_PERCENT / 100);
  const armyLimit = Math.min(6, Math.max(2, 2 + Math.floor(population / 200)));
  const slots = field.filter(a => a.kind !== 'militia').length + orders.length;
  return { civilians, detached, population, committed, limit, available: Math.max(0, limit - committed), armyLimit, slots };
}

export function localAvailable(p: ProvinceEco): number {
  return Math.max(0, Math.min(Math.floor(p.pop * 35 / 100), p.pop - MIN_RESIDENTS));
}
