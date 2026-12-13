import { dateOfTick, type GameDate } from '../game/calendar';
import { fillText } from '../game/choices';
import type { Clock } from '../game/clock';
import { historicalDate } from '../game/history';
import { HISTORY_Q, nominalPaceQ } from '../game/historyPacing';
import { seasonOfMonth } from '../game/seasons';
import { formatDate, formatDayMonth, formatYear, t } from '../i18n/ru';

export function historicalLabel(date: GameDate, rate: number): string {
  if (date.year >= 2000) {
    const month = t('history.monthNames').split(',')[date.month - 1] ?? '';
    return fillText(t('history.month'), { month, year: formatYear(date) });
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
  const years = (Math.round(rate * 100) / 100).toString().replace('.', ',');
  const tooltip = [
    fillText(t('history.economicTooltip'), { date: formatDayMonth(economic), season, cycle: String(Math.floor(clock.tick / 365) + 1) }),
    fillText(t('history.historicalTooltip'), { date: formatDate(date) }),
    fillText(t('history.compression'), { years }),
    t('history.explanation'),
    t('history.stone'),
    fillText(t('history.profile'), { profile: t(`history.profile.${history.profile}`) }),
    ...(history.boostQ > HISTORY_Q ? [t('history.accelerated')] : []),
    ...(history.legacyThroughTick === clock.tick ? [t('history.legacy')] : []),
  ].join('\n');
  return { economicLabel, historicalLabel: fillText(t('history.date'), { date: historicalLabel(date, rate) }), tooltip };
}
