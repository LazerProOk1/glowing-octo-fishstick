import type { World } from '../sim/world/types';
import { newEconomy, totalPop, type Economy } from './economy';
import { independentControl } from './governance';
import { dropConstructionIn } from './construction';
import { cancelMuster } from './recruitment';
import { inheritResearch } from './tech/state';
import type { Settlers } from './settlers';
import type { Tribe } from './tribes';

export function usedTerritoryIds(eco: Economy, tribes: readonly Tribe[]): Set<number> {
  const used = new Set([1, ...tribes.map(t => t.id)]);
  for (const e of [eco, ...tribes.map(t => t.eco)]) {
    for (const f of e.fallenTribes ?? []) used.add(f.id);
    for (const event of e.events) {
      for (const key of ['tribe', 'other', 'enemy', 'from', 'by'] as const) {
        const value = key in event ? (event as unknown as Record<string, unknown>)[key] : undefined;
        if (typeof value === 'number') used.add(value);
      }
    }
  }
  for (const t of tribes) if (t.parent !== null) used.add(t.parent);
  return used;
}

export interface TerritorySplit { eco: Economy; child: Tribe; settlers: Settlers[] }
/** Shared populated release used by rebellion and voluntary abandonment. */
export function releaseProvince(eco: Economy, parent: number, province: number, tribes: readonly Tribe[],
  world: World, used: Set<number>, settlers: readonly Settlers[], attitude: number, peaceful = false): TerritorySplit | null {
  const p = eco.provinces.find(p => p.id === province);
  if (!p) return null;
  let id = 2;
  while (used.has(id)) id++;
  if (id > 255) return null;
  used.add(id);
  // Musters in the seceding settlement end: unpaid wood returns, gathered people go home with it.
  for (const o of eco.musterOrders ?? []) if (o.province === p.id) eco = cancelMuster(eco, o.id);
  const colours = new Set(tribes.map(t => t.colour));
  let colour = 0;
  while (colours.has(colour)) colour++;
  const all = totalPop(eco);
  const share = (stock: number): number => all > 0 ? Math.floor(stock * p.pop / all) : 0;
  const food = share(eco.food), wood = share(eco.wood), stone = share(eco.stone);
  // Existing travelling people retain their route and belong to the new owner if their home secedes.
  const childGroups = settlers.filter(g => g.home === p.id);
  const returns = eco.returningWarriors?.filter(r => r.province === p.id) ?? [];
  const childProvince = independentControl(p);
  const completed = childProvince.slots.filter(s => s?.monthsLeft === 0);
  const research = eco.research && inheritResearch(eco.research, {
    farms: completed.filter(s => s?.building === 'farm').length,
    shrines: completed.filter(s => s?.building === 'shrine').length, readyWarriors: 0,
  });

  const child: Tribe = {
    id, name: null, origin: p.id, colour, kin: true, parent, attitude, grudge: 0, met: parent === 1,
    lastGiftMonth: -99, lastTradeMonth: -99, settlers: childGroups,
    ...(peaceful ? parent === 1 ? { relation: 'peace' as const, pactUntil: eco.monthsRun + 24 }
      : { releasePactUntil: eco.monthsRun + 24 } : {}),
    eco: { ...newEconomy(world, []), capitalId: p.id, provinces: [childProvince],
      seed: `${eco.seed}:tribe:${id}`, season: eco.season, monthsRun: eco.monthsRun,
      food, wood, stone, authority: 1000, ...(research ? { research } : {}),
      ...(returns.length > 0 ? { returningWarriors: returns } : {}) },
  };
  return {
    child, settlers: settlers.filter(g => g.home !== p.id),
    // Lost land drops its queued work without refund; the child keeps only finished buildings.
    eco: { ...dropConstructionIn(eco, new Set([p.id])), provinces: eco.provinces.filter(q => q.id !== p.id),
      food: eco.food - food, wood: eco.wood - wood, stone: eco.stone - stone,
      pending: eco.pending?.province === p.id ? null : eco.pending,
      ...(eco.returningWarriors ? { returningWarriors: eco.returningWarriors.filter(r => r.province !== p.id) } : {}) },
  };
}

/** The bilateral AI-parent truce is distinct from the existing player-only pact. */
export function hasReleasePact(a: Tribe, b: Tribe, month: number): boolean {
  return (a.parent === b.id && (a.releasePactUntil ?? 0) > month)
    || (b.parent === a.id && (b.releasePactUntil ?? 0) > month);
}
