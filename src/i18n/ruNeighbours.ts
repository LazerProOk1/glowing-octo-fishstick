/** Strings of stage 2.1: neighbours, first contact, diplomacy, daughter tribes. */
export const ruNeighbours = {
  'tribe.kinName': 'Родичи из {name}',

  'attitude.hostile': 'враждебны',
  'attitude.wary': 'насторожены',
  'attitude.calm': 'спокойны',
  'attitude.friendly': 'дружны',

  'event.metTribe': 'Встречено племя «{tribe}»',
  'event.unrestWarning': 'Дальние деревни ропщут',
  'event.seceded': 'Отделились родичи: «{tribe}»',
  'event.giftFood': 'Племени «{tribe}» отправлен дар еды',
  'event.giftWood': 'Племени «{tribe}» отправлен дар дерева',
  'event.tradeWood': 'Обмен с племенем «{tribe}»: еда за дерево',
  'event.tradeStone': 'Обмен с племенем «{tribe}»: еда за камень',

  'choice.firstContact': 'Встреча с племенем',
  'choice.firstContact.text': 'Ваши люди вышли к землям племени «{tribe}». Чужие дозорные смотрят издалека и ждут вашего шага.',
  'choice.firstContact.0': 'Поднести дары',
  'choice.firstContact.1': 'Держаться настороже',
  'choice.firstContact.2': 'Показать силу',
  'choice.fx.attitude': '{n} к отношениям',
  'choice.need.provinces': 'Нужно поселений: {need} (сейчас {have})',
} as const satisfies Record<string, string>;
