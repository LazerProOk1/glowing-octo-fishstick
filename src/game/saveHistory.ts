import { legacyHistory, type HistoryState } from './history';
import { consensusEra, HISTORY_Q, type EraRank } from './historyPacing';
import type { Tribe } from './tribes';

const Q = HISTORY_Q;
// Leave room for the largest daily increment and calendar boundary calculations.
const MAX_DAY_Q = Number.MAX_SAFE_INTEGER - 36500 * Q;
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const rank = (v: unknown): v is EraRank => int(v) && v <= 5;

export function validHistoryTick(v: unknown): v is number {
  return int(v) && v <= Math.floor(MAX_DAY_Q / Q);
}

export function historyForSave(state: HistoryState | undefined, tick: number, tribes: readonly Tribe[] | null): HistoryState {
  return state ?? legacyHistory(tick, [1, ...(tribes ?? []).map(({ id }) => id)]);
}

export function validHistory(v: unknown, tick: number): v is HistoryState {
  if (!obj(v) || v.rulesVersion !== 1
    || (v.profile !== 'short' && v.profile !== 'standard' && v.profile !== 'epic')
    || (v.lateCalendar !== 'profile' && v.lateCalendar !== 'oneToOne')
    || !int(v.historyDayQ) || v.historyDayQ > MAX_DAY_Q
    || !int(v.boostQ) || v.boostQ < Q || v.boostQ > 3 * Q
    || !rank(v.consensusEra) || v.lastProcessedTick !== tick
    || !Array.isArray(v.founderRecords) || v.founderRecords.length === 0 || !obj(v.eventDates)
    || (v.legacyThroughTick !== undefined && (!int(v.legacyThroughTick) || v.legacyThroughTick > tick
      || v.legacyThroughTick * Q > v.historyDayQ))) return false;
  const keys = new Set<number>();
  const levels: EraRank[] = [];
  for (const record of v.founderRecords as unknown[]) {
    if (!obj(record) || !int(record.founderKey) || record.founderKey < 1
      || keys.has(record.founderKey) || !rank(record.highestEra)) return false;
    keys.add(record.founderKey);
    levels.push(record.highestEra);
  }
  // Monthly consensus can legitimately lag newly attained levels.
  if (!keys.has(1) || v.consensusEra > consensusEra(levels)) return false;
  const current = v.historyDayQ;
  return Object.entries(v.eventDates).every(([key, stamp]) => {
    const eventTick = Number(key);
    return int(eventTick) && String(eventTick) === key && eventTick <= tick
      && int(stamp) && stamp <= current && (eventTick !== tick || stamp === current);
  });
}

export function parseHistory(version: number, raw: unknown, tick: number, tribes: readonly Tribe[] | null): HistoryState | null {
  if (version < 12) return historyForSave(undefined, tick, tribes);
  return validHistory(raw, tick) ? raw : null;
}
