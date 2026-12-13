import type { World } from '../sim/world/types';
import type { Army } from './armies';
import type { Battle } from './battles';
import { pushEvents, type Economy } from './economy';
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
 * Non-player callers use the same local economy and pass their owner id.
 */
export function abandonProvince(state: AbandonState, world: World, owner: number, province: number, tick: number): AbandonResult | AbandonError {
  const { eco, tribes, settlers, armies, battles } = state;
  const p = eco.provinces.find(p => p.id === province);
  if (!p) return 'notOwn';
  if (eco.provinces.length <= 1) return 'lastProvince';
  if (capitalOf(eco) === province) return 'capital';
  if (battles.some(b => b.province === province) || armies.some(a => a.province === province && a.owner !== owner && a.occupyDays > 0)) return 'contested';
  // Don't erase in-flight people or leave military detachments without their home.
  // Civilian relocation routes may reference the land and will replan on their next day.
  if (armies.some(a => a.owner === owner && (a.province === province || a.militiaHome === province))
    || settlers.some(g => g.home === province || g.target === province)
    || eco.returningWarriors?.some(r => r.province === province || r.current === province || r.path?.includes(province))) return 'busy';
  if (eco.authority < ABANDON_AUTHORITY) return 'noAuthority';
  let paid = { ...eco, authority: eco.authority - ABANDON_AUTHORITY };
  for (const order of eco.musterOrders ?? []) if (order.province === province) paid = cancelMuster(paid, order.id);
  if (p.pop > 0 || paid.returningWarriors?.some(r => r.province === province)) {
    const split = releaseProvince(paid, owner, province, tribes, world, usedTerritoryIds(eco, tribes), settlers, 0, true);
    if (!split) return 'noTribeId';
    return { eco: pushEvents(split.eco, [{ kind: 'provinceReleased', tick, province, tribe: split.child.id }]),
      tribes: [...tribes, split.child], settlers: split.settlers };
  }
  return { eco: pushEvents({ ...paid, provinces: paid.provinces.filter(p => p.id !== province),
    pending: paid.pending?.province === province ? null : paid.pending }, [{ kind: 'provinceAbandoned', tick, province }]),
    tribes: [...tribes], settlers: [...settlers] };
}
