import { dateOfTick } from '../game/calendar';
import type { Economy } from '../game/economy';
import { DEFAULT_PROFILE, type CampaignProfile, type EraRank, type LateCalendar } from '../game/historyPacing';
import { eraOf } from '../game/tech/state';
import { advanceHistory, legacyHistory, newHistory, retainEventDates, updateDevelopment } from '../game/history';
import type { HistoryState } from '../game/history';
import type { Tribe } from '../game/tribes';
import type { SteppedDayState } from './sessionStep';

/** Only the fixed founding cohort contributes; seceded kin cannot add or reuse votes. */
const founderKeys = (tribes: readonly Tribe[]): number[] => [1, ...tribes.map(({ id }) => id)];

export const initialSessionHistory = (
  tribes: readonly Tribe[], profile: CampaignProfile = DEFAULT_PROFILE, late: LateCalendar = 'profile',
): HistoryState => newHistory(founderKeys(tribes), profile, late);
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
    const rank = (eco: Economy): EraRank => {
      const era = eraOf(eco.research?.completed ?? {});
      return era === 'iron' ? 2 : era === 'bronze' ? 1 : 0;
    };
    const levels = new Map<number, EraRank>([[1, rank(day.eco)]]);
    for (const tribe of day.tribes) if (!tribe.kin) levels.set(tribe.id, rank(tribe.eco));
    advanced = updateDevelopment(advanced, levels, true);
  }
  return retainEventDates(history, advanced, eventTicks(day.eco, day.tribes));
}
