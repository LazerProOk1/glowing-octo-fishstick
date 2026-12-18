import type { CampaignProfile } from '../game/historyPacing';

export const calendarRu = {
  title: 'Новая игра',
  length: 'Длина партии',
  late: 'Год за год в поздних эпохах',
  lateHint: 'После 2010 года один день истории равен одному хозяйственному дню.',
  duration: 'До 2100 года: около {normal} ч на скорости 3 или {fast} ч на скорости 5.',
  durationHint: 'Ориентир без пауз, ускорения истории и досрочной победы. Сейчас доступны первые три эпохи.',
  start: 'Начать игру',
  restart: 'Начать заново',
  restartWarning: 'Текущая партия будет заменена только после подтверждения.',
  cancel: 'Отмена',
  recoveredCopy: 'Прежняя партия не открылась. Копия сохранена в этом браузере. Перед новой игрой можно скачать исходный файл.',
  recoveryNoSpace: 'Прежняя партия не открылась. Копию сохранить не удалось. Исходный файл остаётся на месте; новая игра на этой карте будет без автосохранения.',
  downloadOriginal: 'Скачать прежнее сохранение',
} as const;

export const campaignRu: Record<CampaignProfile, { name: string; normal: string; fast: string; lateNormal: string; lateFast: string }> = {
  short: { name: 'Короткая', normal: '5,5', fast: '0,9', lateNormal: '5,5', lateFast: '0,9' },
  standard: { name: 'Стандартная', normal: '11', fast: '1,8', lateNormal: '8,9', lateFast: '1,5' },
  epic: { name: 'Эпическая', normal: '22', fast: '3,7', lateNormal: '15,8', lateFast: '2,6' },
};

export const historicalRu = {
  centuryBC: '{n}-й век до н. э.',
  centuryAD: '{n}-й век н. э.',
  halfCenturyBC: '{first}–{last} гг. до н. э.',
  halfCenturyAD: '{first}–{last} гг. н. э.',
  economicDate: 'Хозяйственный календарь: {date} · {season}',
  economicYear: 'Идёт {year}-й хозяйственный год; сейчас за один год проходит около {years} {unit} истории.',
  historyYears: 'лет',
  historyYear: 'года',
  eventEconomic: '{year}-й год, {month}',
  approximateBC: 'ок. {year} до н. э.',
  approximateAD: 'ок. {year} н. э.',
  eventDate: '{economic} · {historical}',
} as const;
