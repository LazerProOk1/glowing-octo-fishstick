import { dateOfTick, YEAR_DAYS, type GameDate } from '../game/calendar';
import { fillText } from '../game/choices';
import type { Clock } from '../game/clock';
import { eventHistoryDayQ, historicalDate, type HistoryState } from '../game/history';
import { HISTORY_Q, nominalPaceQ } from '../game/historyPacing';
import { seasonOfMonth } from '../game/seasons';
import { formatDate, formatDayMonth, formatYear, t } from '../i18n/ru';
import { historicalRu as r } from '../i18n/ruCalendar';

export function historicalLabel(date: GameDate, rate: number): string {
  if (date.year >= 2000) {
    const month = t('history.monthNames').split(',')[date.month - 1] ?? '';
    return fillText(t('history.month'), { month, year: formatYear(date) });
  }
  // Prefer a label that lasts a substantial part of an economic year.
  // At more than 120 years/cycle a decade lasts less than an average month.
  if (rate > 50) {
    return fillText(date.year < 0 ? r.centuryBC : r.centuryAD, {
      n: String(Math.ceil(Math.abs(date.year) / 100)),
    });
  }
  if (rate > 20) {
    // BC counts backwards, AD forwards; neither half-century includes year zero.
    const last = Math.ceil(Math.abs(date.year) / 50) * 50;
    const first = last - 49;
    return fillText(date.year < 0 ? r.halfCenturyBC : r.halfCenturyAD, {
      first: String(date.year < 0 ? last : first), last: String(date.year < 0 ? first : last),
    });
  }
  if (rate > 10 && Math.abs(date.year) >= 10) {
    return fillText(t(date.year < 0 ? 'history.decadeBC' : 'history.decadeAD'), {
      year: String(Math.floor(Math.abs(date.year) / 10) * 10),
    });
  }
  return formatYear(date);
}

export function calendarPresentation(clock: Clock): {
  economicLabel: string; historicalLabel: string; tooltip: string;
} {
  const economic = dateOfTick(clock.tick);
  const history = clock.history;
  const economicLabel = fillText(t('history.economicDay'), { date: formatDayMonth(economic) });
  if (!history) return { economicLabel, historicalLabel: formatYear(economic), tooltip: '' };
  const date = historicalDate(history.historyDayQ);
  const rate = history.boostQ / nominalPaceQ(history.historyDayQ, history.profile, history.lateCalendar);
  const season = t(`season.${seasonOfMonth(economic.month)}`);
  const roundedRate = Math.round(rate * 100) / 100;
  const years = roundedRate.toString().replace('.', ',');
  const unit = !Number.isInteger(roundedRate) || (roundedRate % 10 === 1 && roundedRate % 100 !== 11)
    ? r.historyYear : r.historyYears;
  const tooltip = [
    fillText(r.economicDate, { date: formatDayMonth(economic), season }),
    fillText(t('history.historicalTooltip'), { date: formatDate(date) }),
    fillText(r.economicYear, { year: String(economicYear(clock.tick)), years, unit }),
    t('history.explanation'),
    fillText(t('history.profile'), { profile: t(`history.profile.${history.profile}`) }),
    ...(history.boostQ > HISTORY_Q ? [t('history.accelerated')] : []),
    ...(history.legacyThroughTick === clock.tick ? [t('history.legacy')] : []),
  ].join('\n');
  return { economicLabel, historicalLabel: fillText(t('history.date'), { date: historicalLabel(date, rate) }), tooltip };
}

/** Economic years start on 1 March, the start of the seasonal progress bar. */
export function economicYear(tick: number): number {
  return Math.floor(tick / YEAR_DAYS) + 1;
}

/** Event dates keep the economic month separate from the historical year. */
export function eventDate(tick: number, history?: HistoryState): string {
  const economic = dateOfTick(tick);
  if (!history) return formatDate(economic);
  const stamp = eventHistoryDayQ(history, tick);
  const date = stamp === undefined ? undefined : historicalDate(stamp);
  const historical = date === undefined ? t('history.unknownDate')
    : fillText(date.year < 0 ? r.approximateBC : r.approximateAD, { year: String(Math.abs(date.year)) });
  const month = (t('history.monthNames').split(',')[economic.month - 1] ?? '').toLowerCase();
  return fillText(r.eventDate, {
    economic: fillText(r.eventEconomic, { year: String(economicYear(tick)), month }), historical,
  });
}

export function centuryText(dayQ: number): string {
  const { year } = historicalDate(dayQ);
  if (year === 1) return t('history.newEra');
  const bc = year < 0;
  const n = Math.ceil(Math.abs(year) / 100);
  if (bc ? year % 1000 === 0 : (year - 1) % 1000 === 0) {
    return fillText(t(bc ? 'history.millenniumBC' : 'history.millenniumAD'), { n: String(Math.ceil(n / 10)) });
  }
  return fillText(t(bc ? 'history.centuryBC' : 'history.centuryAD'), { n: String(n) });
}
