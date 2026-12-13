import { dateOfTick, START_DAY_OF_YEAR, YEAR_DAYS, type GameDate } from './calendar';
import {
  consensusEra, DEFAULT_PROFILE, HISTORY_Q, nextBoostQ, nominalPaceQ, targetBoostQ,
  type CampaignProfile, type EraRank, type LateCalendar,
} from './historyPacing';

export interface FounderHistoryRecord {
  founderKey: number;
  highestEra: EraRank;
}
export interface HistoryState {
  rulesVersion: 1;
  profile: CampaignProfile;
  lateCalendar: LateCalendar;
  historyDayQ: number;
  boostQ: number;
  consensusEra: EraRank;
  lastProcessedTick: number;
  founderRecords: readonly FounderHistoryRecord[];
  eventDates: Readonly<Record<number, number>>;
  legacyThroughTick?: number;
}
const Q = HISTORY_Q;

export function newHistory(
  founderKeys: readonly number[] = [1], profile: CampaignProfile = DEFAULT_PROFILE, lateCalendar: LateCalendar = 'profile',
): HistoryState {
  return {
    rulesVersion: 1, profile, lateCalendar, historyDayQ: 0, boostQ: Q, consensusEra: 0, lastProcessedTick: 0,
    founderRecords: founderKeys.map((founderKey) => ({ founderKey, highestEra: 0 })), eventDates: {},
  };
}

/** The old date remains unchanged on loading an older save. */
export function legacyHistory(tick: number, founderKeys: readonly number[] = [1]): HistoryState {
  return { ...newHistory(founderKeys), historyDayQ: tick * Q, lastProcessedTick: tick, legacyThroughTick: tick };
}

/** Input is keyed by founding lineage, not by the number of current states.
 * Missing/extinct lineages retain their votes; unknown keys cannot add votes.
 */
export function updateDevelopment(
  state: HistoryState, levels: ReadonlyMap<number, EraRank>, monthBoundary: boolean,
): HistoryState {
  const founderRecords = state.founderRecords.map((record) => {
    const level = levels.get(record.founderKey);
    return level !== undefined && level > record.highestEra ? { ...record, highestEra: level } : record;
  });
  return {
    ...state, founderRecords,
    consensusEra: monthBoundary ? consensusEra(founderRecords.map((r) => r.highestEra)) : state.consensusEra,
  };
}

export function advanceHistory(state: HistoryState): HistoryState {
  const boostQ = nextBoostQ(state.boostQ, targetBoostQ(state.historyDayQ, state.consensusEra));
  const paceQ = nominalPaceQ(state.historyDayQ, state.profile, state.lateCalendar);
  const historyDayQ = state.historyDayQ + Math.floor(Q * boostQ / paceQ);
  const lastProcessedTick = state.lastProcessedTick + 1;
  if (!Number.isSafeInteger(historyDayQ) || !Number.isSafeInteger(lastProcessedTick)) throw new RangeError('Historical clock overflow');
  return { ...state, boostQ, historyDayQ, lastProcessedTick };
}

export function historicalDate(dayQ: number): GameDate {
  return dateOfTick(Math.floor(dayQ / Q));
}

/** Keep the timestamp of every retained event; do not guess a missing past timestamp. */
export function eventHistoryDayQ(state: HistoryState, tick: number): number | undefined {
  if (tick === state.lastProcessedTick) return state.historyDayQ;
  if (tick <= (state.legacyThroughTick ?? -1)) return tick * Q;
  return state.eventDates[tick];
}

export function retainEventDates(
  before: HistoryState, after: HistoryState, ticks: Iterable<number>,
): HistoryState {
  const eventDates: Record<number, number> = {};
  for (const tick of ticks) {
    if (tick <= (after.legacyThroughTick ?? -1)) continue;
    const stamp = eventHistoryDayQ(after, tick) ?? eventHistoryDayQ(before, tick);
    if (stamp !== undefined) eventDates[tick] = stamp;
  }
  return { ...after, eventDates };
}

/** Century starts: 2900 BC, ..., 100 BC, 1 AD, 101 AD, ... (no year zero).
 * Purely derived from the saved clock, so loading never duplicates a marker.
 */
export function centuryMarkers(state: HistoryState): number[] {
  const period = 100 * YEAR_DAYS * Q;
  const offset = START_DAY_OF_YEAR * Q;
  const baseline = (state.legacyThroughTick ?? 0) * Q;
  const first = Math.floor((baseline + offset) / period) + 1;
  const last = Math.floor((state.historyDayQ + offset) / period);
  const markers: number[] = [];
  // Bound the visible timeline; the latest 100 centuries are enough for the UI.
  for (let index = Math.max(first, last - 99); index <= last; index++) markers.push(index * period - offset);
  return markers;
}
