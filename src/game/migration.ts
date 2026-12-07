import type { World } from '../sim/world/types';
import type { ProvinceEco, ProvinceReport } from './economy';

/** Apply migration to the current month's population drafts, visiting them in economy order. */
export function applyMigration(
  world: World, provinces: ProvinceEco[], reports: readonly Pick<ProvinceReport, 'cap'>[],
): void {
  const owned = new Map(provinces.map((province, index) => [province.id, { province, cap: reports[index]!.cap }]));
  for (const province of provinces) province.moved = 0;

  for (const { province, cap } of owned.values()) {
    if (province.pop <= 0 || province.pop * 100 < cap * 70) continue;
    let target: { province: ProvinceEco; cap: number } | undefined;
    for (const id of world.provinces[province.id]!.neighbors) {
      const neighbor = owned.get(id);
      if (!neighbor || neighbor.cap <= 0 || neighbor.province.pop * 100 >= neighbor.cap * 50) continue;
      // Compare population ratios by cross multiplication; equal ratios prefer the lower id.
      const comparison = target ? neighbor.province.pop * target.cap - target.province.pop * neighbor.cap : 0;
      if (!target || comparison < 0 || (comparison === 0 && id < target.province.id)) target = neighbor;
    }
    if (!target) continue;
    const moved = Math.max(1, Math.floor(province.pop * 2 / 100));
    province.pop -= moved;
    province.moved = (province.moved ?? 0) - moved;
    target.province.pop += moved;
    target.province.moved = (target.province.moved ?? 0) + moved;
  }
}
