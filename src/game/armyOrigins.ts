import { findArmyPath } from './armyPath';
import type { World } from '../sim/world/types';
import type { Economy } from './economy';
import type { Tribe } from './tribes';
import type { Army } from './armies';

export type OriginCount = { province: number; warriors: number };

export function armyOrigins(army: Army): OriginCount[] {
  const origins = army.recruitmentOriginCounts ?? [{ province: army.province, warriors: army.warriors }];
  const total = origins.reduce((sum, o) => sum + o.warriors, 0);
  if (total <= 0) return [{ province: army.province, warriors: army.warriors }];
  const counts = origins.map(o => ({ province: o.province, warriors: Math.floor(o.warriors * army.warriors / total) }));
  let remainder = army.warriors - counts.reduce((sum, o) => sum + o.warriors, 0);
  for (const o of counts) if (remainder > 0) { o.warriors++; remainder--; }
  return counts.filter(o => o.warriors > 0);
}

export function mergeOrigins(armies: readonly Army[]): OriginCount[] {
  const totals = new Map<number, number>();
  for (const army of armies) for (const o of armyOrigins(army)) totals.set(o.province, (totals.get(o.province) ?? 0) + o.warriors);
  return [...totals].sort(([a], [b]) => a - b).map(([province, warriors]) => ({ province, warriors }));
}

export function withWarriors(army: Army, warriors: number): Army {
  const updated = { ...army, warriors };
  return army.recruitmentOriginCounts ? { ...updated, recruitmentOriginCounts: armyOrigins(updated) } : updated;
}

/** Legacy armies have already left civilian population. Recover origins without deducting them again. */
export function restoreArmyOrigins(armies: readonly Army[], eco: Economy, tribes: readonly Tribe[], world: World): Army[] {
  const owned = new Map<number, Set<number>>([[1, new Set(eco.provinces.map(p => p.id))]]);
  for (const t of tribes) owned.set(t.id, new Set(t.eco.provinces.map(p => p.id)));
  return armies.map(a => {
    if (a.recruitmentOriginCounts) return a;
    const own = owned.get(a.owner);
    if (!own?.size) return a;
    const path = findArmyPath(world, a.province, id => own.has(id), id => world.provinces[id]?.isLand === true);
    const origin = own.has(a.province) ? a.province : path?.[path.length - 1] ?? Math.min(...own);
    return { ...a, kind: 'regular', recruitmentOriginCounts: [{ province: origin, warriors: a.warriors }] };
  });
}
