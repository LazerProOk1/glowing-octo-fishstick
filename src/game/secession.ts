import { createRng } from '../sim/rng';
import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { buildWarCheck } from './armyPath';
import { newEconomy, pushEvents, totalPop, type Economy } from './economy';
import { capitalOf, controlOf, independentControl } from './governance';
import { cancelMuster } from './recruitment';
import { inheritResearch } from './tech/state';
import type { Settlers } from './settlers';
import type { Tribe } from './tribes';

export const UNREST_WARNING_MONTHS = 6;
export const KIN_ATTITUDE_GOOD = 30;
export const KIN_ATTITUDE_GRUDGE = -20;
export const SECESSION_MONTHS = 3;

function usedIds(eco: Economy, tribes: readonly Tribe[]): Set<number> {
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

interface Split { eco: Economy; child: Tribe; settlers: Settlers[] }
function split(
  eco: Economy, parent: number, tribes: readonly Tribe[], world: World, tick: number,
  contested: ReadonlySet<number>, used: Set<number>, settlers: readonly Settlers[],
): Split | null {
  const capital = capitalOf(eco);
  const p = eco.provinces.filter(p => p.id !== capital && controlOf(p) < 20 && (p.lowControlMonths ?? 0) >= SECESSION_MONTHS
    && !contested.has(p.id)).sort((a, b) => controlOf(a) - controlOf(b) || a.id - b.id)[0];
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
  const attitude = createRng(`${eco.seed}#secede#${eco.monthsRun}#${p.id}`).int(0, 2) === 0 ? KIN_ATTITUDE_GOOD : KIN_ATTITUDE_GRUDGE;
  const child: Tribe = {
    id, name: null, origin: p.id, colour, kin: true, parent, attitude, grudge: 0, met: parent === 1,
    lastGiftMonth: -99, lastTradeMonth: -99, settlers: childGroups,
    eco: { ...newEconomy(world, []), capitalId: p.id, provinces: [childProvince],
      seed: `${eco.seed}:tribe:${id}`, season: eco.season, monthsRun: eco.monthsRun,
      food, wood, stone, authority: 1000, ...(research ? { research } : {}),
      ...(returns.length > 0 ? { returningWarriors: returns } : {}) },
  };
  return {
    child, settlers: settlers.filter(g => g.home !== p.id),
    eco: { ...eco, provinces: eco.provinces.filter(q => q.id !== p.id),
      food: eco.food - food, wood: eco.wood - wood, stone: eco.stone - stone,
      pending: eco.pending?.province === p.id ? null : eco.pending,
      ...(eco.returningWarriors ? { returningWarriors: eco.returningWarriors.filter(r => r.province !== p.id) } : {}) },
  };
}

/** The legacy national unrest warning stays; territorial secession now depends solely on local control. */
export function stepSecession(
  eco: Economy, input: readonly Tribe[], world: World, tick: number,
  armies: readonly Army[] = [], playerSettlers?: readonly Settlers[],
): { eco: Economy; tribes: Tribe[]; settlers?: Settlers[] } {
  const unrestMonths = eco.unrest ? (eco.unrestMonths ?? 0) + 1 : 0;
  if (unrestMonths !== (eco.unrestMonths ?? 0)) eco = { ...eco, unrestMonths };
  if (unrestMonths === UNREST_WARNING_MONTHS) eco = pushEvents(eco, [{ kind: 'unrestWarning', tick }]);
  const atWar = buildWarCheck(input);
  const used = usedIds(eco, input);
  const tribes = [...input];
  const contested = (owner: number): Set<number> => new Set(armies.filter(a => a.warriors > 0 && atWar(owner, a.owner)).map(a => a.province));
  let settlers = playerSettlers ? [...playerSettlers] : undefined;
  const playerContested = contested(1);
  for (;;) {
    const player = split(eco, 1, tribes, world, tick, playerContested, used, settlers ?? []);
    if (!player) break;
    eco = pushEvents(player.eco, [{ kind: 'seceded', tick, province: player.child.origin!, tribe: player.child.id }]);
    if (settlers) settlers = player.settlers;
    tribes.push(player.child);
  }
  for (let i = 0; i < input.length; i++) {
    const blocked = contested(tribes[i]!.id);
    for (;;) {
      const t = tribes[i]!;
      const result = split(t.eco, t.id, tribes, world, tick, blocked, used, t.settlers);
      if (!result) break;
      tribes[i] = { ...t, eco: result.eco, settlers: result.settlers };
      tribes.push(result.child);
    }
  }
  return { eco, tribes, settlers };
}
