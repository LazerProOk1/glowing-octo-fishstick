import { createRng } from '../sim/rng';
import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { buildWarCheck } from './armyPath';
import { pushEvents, type Economy } from './economy';
import { capitalOf, controlOf } from './governance';
import { releaseProvince, usedTerritoryIds, type TerritorySplit } from './territoryRelease';
import type { Settlers } from './settlers';
import type { Tribe } from './tribes';

export const UNREST_WARNING_MONTHS = 6;
export const KIN_ATTITUDE_GOOD = 30;
export const KIN_ATTITUDE_GRUDGE = -20;
export const SECESSION_MONTHS = 3;

function split(
  eco: Economy, parent: number, tribes: readonly Tribe[], world: World,
  contested: ReadonlySet<number>, used: Set<number>, settlers: readonly Settlers[],
): TerritorySplit | null {
  const capital = capitalOf(eco);
  const p = eco.provinces.filter(p => p.id !== capital && controlOf(p) < 20 && (p.lowControlMonths ?? 0) >= SECESSION_MONTHS
    && !contested.has(p.id)).sort((a, b) => controlOf(a) - controlOf(b) || a.id - b.id)[0];
  if (!p) return null;
  const attitude = createRng(`${eco.seed}#secede#${eco.monthsRun}#${p.id}`).int(0, 2) === 0 ? KIN_ATTITUDE_GOOD : KIN_ATTITUDE_GRUDGE;
  return releaseProvince(eco, parent, p.id, tribes, world, used, settlers, attitude);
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
  const used = usedTerritoryIds(eco, input);
  const tribes = [...input];
  const contested = (owner: number): Set<number> => new Set(armies.filter(a => a.warriors > 0 && atWar(owner, a.owner)).map(a => a.province));
  let settlers = playerSettlers ? [...playerSettlers] : undefined;
  const playerContested = contested(1);
  for (;;) {
    const player = split(eco, 1, tribes, world, playerContested, used, settlers ?? []);
    if (!player) break;
    eco = pushEvents(player.eco, [{ kind: 'seceded', tick, province: player.child.origin!, tribe: player.child.id }]);
    if (settlers) settlers = player.settlers;
    tribes.push(player.child);
  }
  for (let i = 0; i < input.length; i++) {
    const blocked = contested(tribes[i]!.id);
    for (;;) {
      const t = tribes[i]!;
      const result = split(t.eco, t.id, tribes, world, blocked, used, t.settlers);
      if (!result) break;
      tribes[i] = { ...t, eco: result.eco, settlers: result.settlers };
      tribes.push(result.child);
    }
  }
  return { eco, tribes, settlers };
}
