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
} as const;

export const campaignRu: Record<CampaignProfile, { name: string; normal: string; fast: string; lateNormal: string; lateFast: string }> = {
  short: { name: 'Короткая', normal: '5,5', fast: '0,9', lateNormal: '5,5', lateFast: '0,9' },
  standard: { name: 'Стандартная', normal: '11', fast: '1,8', lateNormal: '8,9', lateFast: '1,5' },
  epic: { name: 'Эпическая', normal: '22', fast: '3,7', lateNormal: '15,8', lateFast: '2,6' },
};
