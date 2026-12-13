/** Gradual muster, militia and returning warriors (stage 2.7). */
export const ruMuster = {
  'event.armyReady': 'В поселении «{name}» готов отряд: {n} воинов',
  'event.militaryLost': 'После гибели племени «{tribe}» потеряно воинов: {n}',
  'army.returnDisplaced': '{count} · нет безопасного пути к «{name}»',
  'army.returnPlanning': '{count} · возвращаются в «{name}», маршрут уточняется',
  'army.musterTraining': 'Обучение: осталось {n} дн.',
  'army.musterProgress': 'Собрано: {n} из {total}',
  'army.militia': 'Местное ополчение',
  'army.recruitErr.limit': 'Достигнут предел призыва, отрядов или уже идёт сбор',
  'army.recruitErr.noPeople': 'Недостаточно жителей для призыва или поселение небезопасно',
} as const satisfies Record<string, string>;
