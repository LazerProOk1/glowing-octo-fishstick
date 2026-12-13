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
