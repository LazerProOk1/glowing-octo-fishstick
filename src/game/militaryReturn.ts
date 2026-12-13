import type { Army, ReturningWarriors } from './armies';
import { DISBAND_RETURN_DAYS } from './armies';
import { armyOrigins } from './armyOrigins';
import { armyStepDays, findArmyPath } from './armyPath';
import { pushEvents, type Economy } from './economy';
import type { World } from '../sim/world/types';

export function demobilise(eco: Economy, army: Army): Economy {
  const groups = armyOrigins(army).map(({ province, warriors }): ReturningWarriors =>
    province === army.province ? { province, warriors, daysLeft: DISBAND_RETURN_DAYS }
      : { province, warriors, daysLeft: DISBAND_RETURN_DAYS, current: army.province, path: [], travelDaysLeft: 0 });
  return { ...eco, returningWarriors: [...(eco.returningWarriors ?? []), ...groups] };
}

/** A group can leave a lost settlement but may only enter safe owned land. */
export function stepMilitaryReturns(
  eco: Economy, tick = 0, world?: World, unsafe: (id: number) => boolean = () => false,
): Economy {
  if (!eco.returningWarriors?.length) return eco;
  const own = new Set(eco.provinces.map(p => p.id));
  const safe = (id: number) => own.has(id) && !unsafe(id) && (world?.provinces[id]?.isLand ?? true);
  const arrived = new Map<number, number>();
  const remaining: ReturningWarriors[] = [];
  for (const raw of eco.returningWarriors) {
    let entry = { ...raw };
    const current = entry.current ?? entry.province;
    if (!safe(entry.province) || current !== entry.province) {
      if (!world) { remaining.push(entry); continue; }
      let path = safe(entry.province) ? findArmyPath(world, current, entry.province, safe) : null;
      if (path === null && !own.has(entry.province)) path = findArmyPath(world, current, safe, safe);
      if (path === null) {
        remaining.push({ ...entry, current, path: [], travelDaysLeft: 0, displaced: true });
        continue;
      }
      const target = path[path.length - 1] ?? current;
      delete entry.displaced;
      if (path.length > 0) {
        const first = path[0]!;
        const days = entry.path?.[0] === first && (entry.travelDaysLeft ?? 0) > 0
          ? entry.travelDaysLeft! : armyStepDays(world, current, first);
        if (days > 1) remaining.push({ ...entry, province: target, current, path, travelDaysLeft: days - 1 });
        else remaining.push({ ...entry, province: target, current: first, path: path.slice(1), travelDaysLeft: 0 });
        continue;
      }
      entry = { province: target, warriors: entry.warriors, daysLeft: entry.daysLeft };
    }
    if (!safe(entry.province)) { remaining.push({ ...entry, displaced: true }); continue; }
    delete entry.displaced;
    if (entry.daysLeft > 1) remaining.push({ ...entry, daysLeft: entry.daysLeft - 1 });
    else arrived.set(entry.province, (arrived.get(entry.province) ?? 0) + entry.warriors);
  }
  const provinces = eco.provinces.map(p => arrived.has(p.id) ? { ...p, pop: p.pop + arrived.get(p.id)! } : p);
  return pushEvents({ ...eco, provinces, returningWarriors: remaining }, [...arrived].map(([province, warriors]) =>
    ({ kind: 'warriorsReturned', tick, province, warriors })));
}
