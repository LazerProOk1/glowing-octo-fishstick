/** Strings of stage 1.8: food outlook, goals tracker, feast, unrest, finds digest, build reasons. */
export const ruMidgame = {
  'outlook.none': 'Запасов нет',
  'outlook.empty': 'Кончится в {month}',
  'outlook.lasts': 'До урожая хватит · меньше всего в {month}: {n}',
  'outlook.conditional': 'Прогноз при нынешнем населении, войске и хозяйстве.',
  'outlook.winterMin': 'Зимний минимум: {n} в {month}.',
  'outlook.winterUnknown': 'Зимний минимум не рассчитан: запас иссякает раньше.',
  'outlook.winterRisk': 'Зимой 0',
  'outlook.payments': 'Учтена исходящая дань по действующим договорам; поступления не гарантированы.',
  'outlook.noPayments': 'Будущие приказы, события и поступления дани не включены в прогноз.',
  'outlook.helpFarm': 'Пашни повышают урожай, но зимой поля не дают еды. Скотоводство и рыболовство кормят и зимой; смена промысла требует 6 месяцев переучивания с половинной добычей.',
  'outlook.helpGranary': 'Амбар уменьшает порчу и увеличивает вместимость, но не производит еду.',
  'outlook.helpArmy': 'Войско и люди на сборе или возвращении едят {n} в месяц. Сокращайте войско заранее, если безопасно.',
  'outlook.helpTribute': 'Дань уменьшает запасы. По возможности избегайте новых выплат и добивайтесь мира без дани.',
  'outlook.helpControl': 'Низкий контроль и смута снижают добычу: восстановите управляемость.',
  'outlook.helpShort': 'Помогут пашни, амбары и промыслы с зимней добычей.',
  'outlook.helpShortArmy': 'При возможности сократите войско.',
  'outlook.helpShortTribute': 'Избегайте новых обязательств по дани.',
  'bd.tributeFood': 'Дань по действующим договорам',
  'bd.armyEat': 'Питание войска · {people} чел.',
  'threat.food': 'Риск голода · {forecast}',
  'threat.pauseFood': 'Пауза при новом риске голода',
  'resource.zero': '±0',
  'resource.populationTravel': 'В поселениях: {settled}. В пути: {travelling}. Добыча и цели роста учитывают жителей поселений.',
  'authority.overCap': 'сверх предела',
  'authority.overCapNote': 'Лимит мог уменьшиться после потери земли. В следующем месяце лишняя власть сверх предела будет списана, если её не потратить.',
  'relocation.defaultCountHint': 'Для начала — четверть жителей, но не менее 15 остаются дома. Число можно изменить.',

  'tracker.label': 'Цели племени',
  'tracker.hint': 'Открыть летопись',

  'feast.title': 'Пир',
  'feast.button': 'Устроить пир',
  'feast.text': 'Племя соберётся у большого костра. Власть вождя вырастет на {n}.',
  'feast.tooSoon': 'Следующий пир — через {n} мес.',

  'unrest.badge': 'смута',
  'unrest.note': 'Смута: власти не хватает на содержание поселений. Добыча: −10 % еды, −20 % дерева и камня. Устройте пир в летописи или постройте святилище.',
  'bd.unrest': 'Смута −{percent} %',
  'bd.unrestAuthority': 'Смута: не хватило власти',
  'bd.growth': 'Обычный прирост населения',
  'bd.plenty': 'Дополнительный прирост: еды на два месяца или больше',
  'bd.crowd': 'Теснота: уходят · {n} {provinces}',

  'province.movedIn': 'прибыло {n}',
  'province.movedOut': 'ушло {n}',

  'finds.digest': 'Разведчики нашли: {list}',
  'finds.count': '{find} ×{n}',

  'scout.idle': 'Разведчик ждёт приказа: выберите его и укажите место на карте',

  'build.needWood': 'Нужно ещё {n} дерева',
  'build.needStone': 'Нужно ещё {n} камня',
  'build.perMonth': '{effect} · {n} в мес.',
  'build.people': '{effect} · {n} чел.',
} as const satisfies Record<string, string>;

/** Month names in the prepositional case («в апреле»). */
export const MONTHS_PREPOSITIONAL = [
  'январе', 'феврале', 'марте', 'апреле', 'мае', 'июне',
  'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре',
] as const;
