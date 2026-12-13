import { dateOfTick } from '../game/calendar';
import type { Economy } from '../game/economy';
import type { EraRank } from '../game/historyPacing';
import { advanceHistory, legacyHistory, newHistory, retainEventDates, updateDevelopment } from '../game/history';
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

function eventTicks(eco: Economy, tribes: readonly Tribe[]): Set<number> {
  const ticks = new Set(eco.events.map(({ tick }) => tick));
  for (const tribe of tribes) for (const event of tribe.eco.events) ticks.add(event.tick);
  return ticks;
}

/** Commands made while paused share the current tick's historical timestamp. */
export function stampSessionEvents(history: HistoryState, eco: Economy, tribes: readonly Tribe[]): HistoryState {
  return retainEventDates(history, history, eventTicks(eco, tribes));
}

/** Called once per committed day, including the final interrupted day. */
export function stepSessionHistory(history: HistoryState, day: SteppedDayState): HistoryState {
  let advanced = advanceHistory(history);
  if (dateOfTick(advanced.lastProcessedTick).day === 1) {
    // Research will replace this fixed Stone Age input in milestone 3.1.
    const levels = new Map<number, EraRank>(history.founderRecords.map(({ founderKey }): [number, EraRank] => [founderKey, 0]));
    advanced = updateDevelopment(advanced, levels, true);
  }
  return retainEventDates(history, advanced, eventTicks(day.eco, day.tribes));
}
