import type { World } from '../sim/world/types';
import type { Army } from './armies';
import { buildWarCheck } from './armyPath';
import type { Battle } from './battles';
import { pushEvents, type Economy } from './economy';
import { cancelConstruction } from './construction';
import { capitalOf } from './governance';
import { cancelMuster } from './recruitment';
import type { Settlers } from './settlers';
import { releaseProvince, usedTerritoryIds } from './territoryRelease';
import type { Tribe } from './tribes';

export const ABANDON_AUTHORITY = 200;
export type AbandonError = 'notOwn' | 'lastProvince' | 'capital' | 'contested' | 'busy' | 'noAuthority' | 'noTribeId';
export interface AbandonState { eco: Economy; tribes: readonly Tribe[]; settlers: readonly Settlers[]; armies: readonly Army[]; battles: readonly Battle[] }
export interface AbandonResult { eco: Economy; tribes: Tribe[]; settlers: Settlers[] }

/** Explicit second command: never invoked automatically by a relocation.
 * The owner id selects the economy in the same world state for player or AI.
 */
export function abandonProvince(state: AbandonState, world: World, owner: number, province: number, tick: number): AbandonResult | AbandonError {
  const { tribes, armies, battles } = state;
  const nation = owner === 1 ? undefined : tribes.find(t => t.id === owner);
  const eco = owner === 1 ? state.eco : nation?.eco;
  const settlers = owner === 1 ? state.settlers : nation?.settlers ?? [];
  const p = eco?.provinces.find(p => p.id === province);
  if (!eco || !p || !world.provinces[province]?.isLand) return 'notOwn';
  if (eco.provinces.length <= 1) return 'lastProvince';
  if (capitalOf(eco) === province) return 'capital';
  const atWar = buildWarCheck(tribes);
  if (battles.some(b => b.province === province) || armies.some(a => a.province === province && a.warriors > 0 && (atWar(owner, a.owner) || (a.owner !== owner && a.occupyDays > 0)))) return 'contested';
  // Don't erase in-flight people or leave military detachments without their home.
  // Civilian relocation routes may reference the land and will replan on their next day.
  if (armies.some(a => a.owner === owner && (a.province === province || a.militiaHome === province))
    || settlers.some(g => g.home === province || g.target === province)
    || eco.returningWarriors?.some(r => r.province === province || r.current === province || r.path?.includes(province))) return 'busy';
  if (eco.authority < ABANDON_AUTHORITY) return 'noAuthority';
  const result = (updated: Economy, groups: Settlers[], children: Tribe[]): AbandonResult => owner === 1
    ? { eco: updated, tribes: [...tribes, ...children], settlers: groups }
    : { eco: state.eco, tribes: [...tribes.map(t => t.id === owner ? { ...t, eco: updated, settlers: groups } : t), ...children], settlers: [...state.settlers] };
  let paid: Economy = { ...eco, authority: eco.authority - ABANDON_AUTHORITY };
  for (const order of eco.musterOrders ?? []) if (order.province === province) paid = cancelMuster(paid, order.id);
  // Voluntary loss is a cancel: unfinished work stops and its unused share is refunded before the land goes.
  for (const order of eco.constructionQueue ?? []) if (order.province === province) paid = cancelConstruction(paid, order.id);
  if (p.pop > 0 || paid.returningWarriors?.some(r => r.province === province)) {
    const split = releaseProvince(paid, owner, province, tribes, world, usedTerritoryIds(state.eco, tribes), settlers, 0, true);
    if (!split) return 'noTribeId';
    return result(pushEvents(split.eco, [{ kind: 'provinceReleased', tick, province, tribe: split.child.id }]), split.settlers, [split.child]);
  }
  return result(pushEvents({ ...paid, provinces: paid.provinces.filter(p => p.id !== province),
    pending: paid.pending?.province === province ? null : paid.pending }, [{ kind: 'provinceAbandoned', tick, province }]), [...settlers], []);
}
