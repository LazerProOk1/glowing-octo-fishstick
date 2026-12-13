/** Strings of the second playtest round: choice shortfalls, unowned land card, idle scout reminders, 1.8b UI fixes. */
export const ruRound2 = {
  'choice.needAmount': '{what}: нужно {need}, есть {have}',
  'choice.selectAvailable': 'Игра на паузе. Выберите доступный вариант, затем продолжите игру.',
  'province.landTitle': 'Если заселить',

  'province.growthNet': '{n} в мес.',
  'province.growthBorn': '+{n} рождается',
  'province.movedNeighborsIn': '+{n} пришло от соседей',
  'province.movedNeighborsOut': '−{n} ушло к соседям',

  'tier.camp': 'стоянка',
  'tier.campTitle': 'Стоянка',
  'tier.campNote': 'От 60 жителей станет деревней (+1 место под постройку), от 150 — городом (+2 места).',
  'tier.village': 'деревня',
  'tier.villageTitle': 'Деревня',
  'tier.villageBonus': '+1 место под постройку',
  'tier.villageNote': 'От 150 жителей станет городом (+2 места).',
  'tier.city': 'город',
  'tier.cityTitle': 'Город',
  'tier.cityBonus': '+2 места под постройку',
  'tier.cityNote': 'Крупное поселение: больше мест под постройки.',

  'authority.atCap': 'предел',
  'authority.capNote': 'Предел власти достигнут: лишний прирост теряется.',
  'food.forecastTitle': 'Прогноз на {month}',

  'provinceList.foodMonth': 'Еда в этом месяце после потребления: {n}',
  'provinceList.foodCaption': 'Еда — в этом месяце',
  'provinceList.sortLabel': 'Сортировка провинций',
  'provinceList.sortPop': 'Люди',
  'provinceList.sortFood': 'Еда',
  'provinceList.sortSettlers': 'Можно отправить',

  'scout.exhausted': 'Вся доступная суша разведана',
  'scout.manualOrder': 'Ручной приказ',
  'scout.manualOrdering': 'Выбор цели вручную',
  'scout.cancelOrder': 'Отменить',
  'scout.manualHint': 'Ручной приказ: выберите провинцию на открытой суше · Esc — отмена',
  'scout.manualAutoHint': 'Приказ выключит «Сам»; отмена оставит его включённым.',
  'scout.noKnownRoute': 'Нет пути по открытой суше. Выберите другую провинцию · Esc — отмена',
} as const satisfies Record<string, string>;

/** Month names in the nominative/accusative case («Прогноз на апрель»). */
export const MONTHS_NOMINATIVE = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
] as const;
