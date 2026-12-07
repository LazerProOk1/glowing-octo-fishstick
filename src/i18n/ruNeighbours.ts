/** Strings of stage 2.1: neighbours, first contact, diplomacy, daughter tribes. */
export const ruNeighbours = {
  'tribe.kinName': 'Родичи из {name}',

  'menu.neighbours': 'Соседи',
  'menu.neighbours.key': 'С',
  'menu.neighbours.hint': 'Встреченные племена: отношение, дары и обмен.',
  'key.menuNeighbours': 'Соседи',

  'attitude.hostile': 'враждебны',
  'attitude.wary': 'насторожены',
  'attitude.calm': 'спокойны',
  'attitude.friendly': 'дружны',

  'neighbours.empty': 'Пока никого не встретили — разведчики найдут соседей',
  'neighbours.kin': 'родичи',
  'neighbours.provinces': '{n} {word}',
  'neighbours.people': '~{n} чел.',
  'neighbours.attitude': 'Отношение',
  'neighbours.attitudeTitle': 'Отношение: {value}',
  'neighbours.giftFood': 'Дар еды',
  'neighbours.giftWood': 'Дар дерева',
  'neighbours.giftCooldown': 'Следующий дар — через {n} мес.',
  'neighbours.tradeStone': 'Обмен: 60 еды → 30 камня',
  'neighbours.tradeWood': 'Обмен: 60 еды → 30 дерева',
  'neighbours.tradeNotFriendly': 'Для обмена нужны отношения от +20',
  'neighbours.tradeCooldown': 'Следующий обмен — через {n} мес.',
  'neighbours.tradeNoStone': 'У племени не хватает камня',
  'neighbours.tradeNoWood': 'У племени не хватает дерева',

  'tooltip.tribe': '{tribe} · {attitude}',
  'settle.taken': 'Занято: {tribe}',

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
