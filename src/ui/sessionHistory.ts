import { advanceHistory, legacyHistory, newHistory, retainEventDates } from '../game/history';
import type { HistoryState } from '../game/history';
import type { Tribe } from '../game/tribes';
import type { SteppedDayState } from './sessionStep';

/** Era research does not exist yet; all founding lineages remain at rank zero.
 * When research arrives, feed lineage-keyed levels into updateDevelopment at month boundaries.
 */
const founderKeys = (tribes: readonly Tribe[]): number[] => [1, ...tribes.map(({ id }) => id)];

export const initialSessionHistory = (tribes: readonly Tribe[]): HistoryState => newHistory(founderKeys(tribes));
export const restoredSessionHistory = (tick: number, tribes: readonly Tribe[]): HistoryState =>
  legacyHistory(tick, founderKeys(tribes));

/** Called once per committed day, including the final interrupted day. */
export function stepSessionHistory(history: HistoryState, day: SteppedDayState): HistoryState {
  const ticks = new Set(day.eco.events.map(({ tick }) => tick));
  for (const tribe of day.tribes) for (const event of tribe.eco.events) ticks.add(event.tick);
  return retainEventDates(history, advanceHistory(history), ticks);
}
