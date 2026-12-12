/** Strings of the settler mode: target hover card and click refusals. */
export const ruSettle = {
  'settleTarget.adjacent': 'Новая провинция должна граничить с любой вашей землёй, не обязательно с местом отправления.',
  'settleTarget.choose': 'Выберите, откуда отправить переселенцев',
  'settleTarget.travel': '{n} дн. в пути',
  'settleCard.title': 'Переселенцы',
  'settleCard.days': '{n} дн. пути',
  'settleCard.capacity': 'Прокормит людей',
  'settleCard.way': 'Лучший уклад',
  'settleCard.wayValue': '{way}, {n} % за год',
  'settleCard.stone': 'Камень',
  'settleCard.yes': 'есть',
  'settleCard.no': 'нет',
  'settleCard.upkeep': 'Содержание власти',
  'settleCard.upkeepValue': '−{n}/мес.',
  'settleCard.unrest': 'Власти не хватит — начнётся смута',
  'settleCard.drain': 'Власть начнёт убывать каждый месяц',
} as const satisfies Record<string, string>;
