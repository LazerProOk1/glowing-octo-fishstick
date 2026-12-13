import type { PeaceKind } from './relations';
import type { Tribe } from './tribes';

/** The demand and its resolution use the same ready-force ratio. */
export function canDemandPlayerTribute(playerPower: number, tribePower: number): boolean {
  return tribePower > 0 && tribePower * 2 >= playerPower * 3;
}

/** A war over a refused ultimatum is not an ordinary voluntary war.
 * A stronger creditor continues to press its claim until peace or a reversal of strength.
 */
export function tributePressure(tribe: Tribe, playerPower: number, tribePower: number): boolean {
  return tribe.refusedTributeFood !== undefined && tribePower > playerPower;
}

export function aiPeaceKind(tribe: Tribe, warMonths: number, playerPower: number, tribePower: number): PeaceKind | undefined {
  if (tributePressure(tribe, playerPower, tribePower)) {
    // At the normal incoming-tribute threshold the player can accept a tribute peace.
    // A narrow remaining advantage is not sufficient for tribute, but is not a free
    // white peace either: wait for a real change in the balance of power.
    return playerPower * 5 <= tribePower * 4 ? 'tribute' : undefined;
  }
  if (tribePower !== playerPower && Math.min(tribePower, playerPower) * 10 <= Math.max(tribePower, playerPower) * 7) return 'tribute';
  return warMonths >= 12 || tribePower < playerPower ? 'white' : undefined;
}

/** A stronger creditor raids an exposed border even when its army guards home.
 * Still use the normal raid budget, casualties, defender coverage and battle exclusions.
 * The first available raid is certain; subsequent attempts retain the seeded odds.
 */
export function tributeRaidPressure(tribe: Tribe | undefined, playerPower: number, tribePower: number): boolean {
  return tribe !== undefined && tribe.relation === 'war' && tributePressure(tribe, playerPower, tribePower);
}
