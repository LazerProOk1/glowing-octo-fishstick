import type { Army, ReturningWarriors } from './armies';
import { DISBAND_RETURN_DAYS } from './armies';
import { armyOrigins } from './armyOrigins';
import { armyStepDays, findArmyPath, idSetOf } from './armyPath';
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
  const own = idSetOf(eco.provinces);
  // A displaced group that stays displaced is kept as is; with no other change the economy is returned unchanged.
  let changed = false;
  const safe = (id: number) => own.has(id) && !unsafe(id) && (world?.provinces[id]?.isLand ?? true);
  const arrived = new Map<number, number>();
  const remaining: ReturningWarriors[] = [];
  for (const raw of eco.returningWarriors) {
    const current = raw.current ?? raw.province;
    let entry: ReturningWarriors;
    if (!safe(raw.province) || current !== raw.province) {
      if (!world) { remaining.push({ ...raw }); continue; }
      let path = safe(raw.province) ? findArmyPath(world, current, raw.province, safe) : null;
      // A search that can neither start on nor step onto safe land finds nothing: skip it for stranded groups.
      if (path === null && !own.has(raw.province)
        && (safe(current) || (world.provinces[current]?.neighbors ?? []).some(safe))) path = findArmyPath(world, current, safe, safe);
      if (path === null) {
        if (raw.displaced === true && raw.current === current && raw.path?.length === 0 && raw.travelDaysLeft === 0) {
          remaining.push(raw);
        } else {
          changed = true;
          remaining.push({ ...raw, current, path: [], travelDaysLeft: 0, displaced: true });
        }
        continue;
      }
      changed = true;
      const target = path[path.length - 1] ?? current;
      if (path.length > 0) {
        const moving = { ...raw };
        delete moving.displaced;
        const first = path[0]!;
        const days = moving.path?.[0] === first && (moving.travelDaysLeft ?? 0) > 0
          ? moving.travelDaysLeft! : armyStepDays(world, current, first);
        if (days > 1) remaining.push({ ...moving, province: target, current, path, travelDaysLeft: days - 1 });
        else remaining.push({ ...moving, province: target, current: first, path: path.slice(1), travelDaysLeft: 0 });
        continue;
      }
      entry = { province: target, warriors: raw.warriors, daysLeft: raw.daysLeft };
    } else {
      entry = { ...raw };
    }
    changed = true;
    if (!safe(entry.province)) { remaining.push({ ...entry, displaced: true }); continue; }
    delete entry.displaced;
    if (entry.daysLeft > 1) remaining.push({ ...entry, daysLeft: entry.daysLeft - 1 });
    else arrived.set(entry.province, (arrived.get(entry.province) ?? 0) + entry.warriors);
  }
  if (!changed) return pushEvents(eco, []);
  const provinces = arrived.size === 0 ? eco.provinces
    : eco.provinces.map(p => arrived.has(p.id) ? { ...p, pop: p.pop + arrived.get(p.id)! } : p);
  return pushEvents({ ...eco, provinces, returningWarriors: remaining }, [...arrived].map(([province, warriors]) =>
    ({ kind: 'warriorsReturned', tick, province, warriors })));
}
