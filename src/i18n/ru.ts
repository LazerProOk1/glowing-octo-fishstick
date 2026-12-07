/** All UI strings. No Cyrillic in literals in src/ui/*.ts — only t(key). */
export const ru = {
  'app.title': 'Стратегия поселения',

  'loading.title': 'Генерация мира',
  'loading.seed': 'Сид',

  'stage.height': 'Рельеф…',
  'stage.climate': 'Климат…',
  'stage.biomes': 'Биомы…',
  'stage.shoreline': 'Береговая линия…',
  'stage.rivers': 'Реки…',
  'stage.provinces': 'Провинции…',
  'stage.bake': 'Текстуры карты…',

  'stageShort.height': 'Рельеф',
  'stageShort.climate': 'Климат',
  'stageShort.biomes': 'Биомы',
  'stageShort.shoreline': 'Береговая линия',
  'stageShort.rivers': 'Реки',
  'stageShort.provinces': 'Провинции',
  'stageShort.bake': 'Текстуры карты',

  'province.neutral': 'Ничейная земля',
  'province.size': 'Размер: {n} клеток',
  'province.population': '{pop} из {cap}',
  'province.work': 'Работа',
  'province.foodWorkers': 'Добывают еду',
  'province.otherWorkers': 'Дерево и камень',
  'province.monthlyNet': 'За месяц',
  'province.buildings': 'Постройки',
  'province.emptySlots': 'Свободных мест: {n}',
  'province.buildingsHint': 'Строить можно будет в следующем обновлении',
  'province.close': 'Закрыть',

  'scout.panel': 'Разведчики',
  'scout.name': 'Разведчик {n}',
  'scout.waiting': 'Ждёт приказа',
  'scout.walking': 'Идёт в «{name}» · {n} дн.',
  'scout.exploring': 'Разведывает сам',
  'scout.lead': 'Вести',
  'scout.auto': 'Сам',
  'scout.orderHint': 'Куда идти? Щёлкните провинцию · Esc — отмена',
  'scout.hire': 'Нанять разведчика',
  'scout.cost': '{food} еды · {people} чел.',
  'scout.notOwn': 'Нанять можно только в своей провинции',
  'scout.noFood': 'Не хватает еды',
  'scout.noPeople': 'В провинции должно остаться хотя бы 2 человека',
  'scout.limit': 'Достигнут предел разведчиков: {n}',

  'settle.send': 'Отправить переселенцев',
  'settle.cost': '{people} чел. · {food} еды · {wood} дерева · {authority} власти',
  'settle.hint': 'Выберите свободную землю рядом со своей · Esc — отмена',
  'settle.days': '{n} дн.',
  'settle.notOwn': 'Отправить переселенцев можно только из своей провинции',
  'settle.noPeople': 'В провинции должно остаться хотя бы 30 человек',
  'settle.noFood': 'Не хватает еды',
  'settle.noWood': 'Не хватает дерева',
  'settle.noAuthority': 'Не хватает власти вождя',
  'settle.busy': 'Одна группа переселенцев уже в пути',
  'settle.notLand': 'Поселение можно основать только на суше',
  'settle.owned': 'Эта провинция уже принадлежит вам',
  'settle.unknown': 'Сначала разведайте эту провинцию',
  'settle.barren': 'Эта земля непригодна для поселения',
  'settle.notAdjacent': 'Выберите провинцию по соседству с вашей землёй',
  'settle.unreachable': 'Сюда нет пути по суше',

  'provinceList.toggle': 'Провинции · {n}',
  'provinceList.food': 'Еда за месяц после потребления: {n}',
  'provinceList.building': 'Идёт строительство',
  'provinceList.settling': 'Поселение обустраивается',
  'provinceList.hungry': 'Голод',

  'building.farm': 'Ферма',
  'building.sawmill': 'Лесопилка',
  'building.quarry': 'Каменоломня',
  'building.housing': 'Жильё',
  'building.granary': 'Амбар',
  'effect.farm': '+25% еды',
  'effect.sawmill': '+40% дерева',
  'effect.quarry': '+50% камня',
  'effect.housing': '+25% места для людей',
  'effect.granary': '+200 к запасу еды',
  'build.noWood': 'Не хватает дерева',
  'build.noStone': 'Не хватает камня',
  'build.maxReached': 'Больше нельзя в этой провинции',
  'build.busy': 'Сначала закончите текущую стройку',
  'build.wood': '{n} дерева',
  'build.stone': '{n} камня',
  'build.months': '{n} мес.',
  'build.remaining': 'Строится: ещё {n} мес.',
  'build.open': 'Строить на месте №{n}',

  'event.winterStarts': 'Пришла зима: еды добывают меньше',
  'event.springStarts': 'Пришла весна',
  'event.famine': 'Голод: умерло {n} чел.',
  'event.disease': '«{name}»: болезнь, умерло {n} чел.',
  'event.builtF': '{name}: построена {building}',
  'event.builtM': '{name}: построен {building}',
  'event.builtN': '{name}: построено {building}',
  'event.village': '{name} стал деревней',
  'event.city': '{name} стал городом',
  'event.scoutHired': '«{name}»: нанят разведчик',
  'event.scoutArrived': 'Разведчик дошёл до «{name}»',
  'event.mapExplored': 'Разведчик исследовал всю доступную сушу',
  'event.settled': '«{name}»: основано новое поселение',
  'event.settleFailed': '«{name}»: поселение основать не удалось, переселенцы вернулись домой',
  'event.found': '«{name}»: найдено — {find}',
  'event.goalDone': 'Летопись: {goal}',
  'event.choiceMade': 'Решено: {choice}',

  'find.copper': 'Медь',
  'find.flint': 'Кремень',
  'find.salt': 'Соль',
  'find.amber': 'Янтарь',
  'find.obsidian': 'Обсидиан',

  'goal.firstWinter': 'Пережить первую зиму',
  'goal.pop250': 'Племя в 250 человек',
  'goal.granary': 'Построить амбар',
  'goal.secondVillage': 'Четыре поселения',
  'goal.firstFind': 'Первая находка',
  'goal.ownFind': 'Поселение у находки',
  'goal.pop400': 'Племя в 400 человек',
  'goal.fiveProvinces': 'Пять поселений',
  'goal.allWays': 'Три уклада жизни',
  'goal.eightProvinces': 'Восемь поселений',

  'choice.strangers': 'Чужаки у стоянки',
  'choice.drought': 'Засуха',
  'choice.wolves': 'Волки у стад',
  'choice.feast': 'Праздник урожая',
  'choice.fishRun': 'Рыба идёт на нерест',
  'choice.sickTraveller': 'Больной странник',

  'choice.strangers.text': 'К стоянке вышла горстка чужаков с детьми. Они просят огня и крова.',
  'choice.strangers.0': 'Принять в племя',
  'choice.strangers.1': 'Обменяться',
  'choice.strangers.2': 'Прогнать',
  'choice.drought.text': 'Река обмелела, трава жухнет. Старики твердят, что духи недовольны.',
  'choice.drought.0': 'Обряд у воды',
  'choice.drought.1': 'Затянуть пояса',
  'choice.wolves.text': 'Волчья стая кружит у стад, за ночь пропала овца. Пастухи боятся выходить.',
  'choice.wolves.0': 'Устроить охоту',
  'choice.wolves.1': 'Огородить стада',
  'choice.feast.text': 'Урожай собран, запасы полны. Люди ждут праздника у большого костра.',
  'choice.feast.0': 'Устроить праздник',
  'choice.feast.1': 'Беречь запасы',
  'choice.fishRun.text': 'Рыба идёт вверх по реке косяками. Нужны лодки, а для них дерево.',
  'choice.fishRun.0': 'Выйти на лодках',
  'choice.fishRun.1': 'Не спешить',
  'choice.sickTraveller.text': 'К стоянке вышел странник, его бьёт лихорадка. Он просит ночлега.',
  'choice.sickTraveller.0': 'Дать приют',
  'choice.sickTraveller.1': 'Не пускать',
  'choice.fx.pop': '{n} чел.',
  'choice.fx.food': '{n} еды',
  'choice.fx.foodPercent': '{n} % еды',
  'choice.fx.wood': '{n} дерева',
  'choice.fx.stone': '{n} камня',
  'choice.fx.authority': '{n} власти',
  'choice.fx.none': 'без последствий',
  'choice.need.food': 'Не хватает еды',
  'choice.need.wood': 'Не хватает дерева',
  'choice.need.stone': 'Не хватает камня',
  'choice.need.authority': 'Не хватает власти',
  'choice.need.pop': 'Слишком мало людей в селении',

  'find.effect.copper': '+1 власти в месяц',
  'find.effect.flint': '+0,5 власти в месяц, +20 % дерева и камня в провинции',
  'find.effect.salt': '+0,5 власти в месяц, еда портится медленнее',
  'find.effect.amber': '+1 власти в месяц',
  'find.effect.obsidian': '+1 власти в месяц',
  'province.find': 'Находка: {find} — {effect}',

  'goals.header': 'Летопись · {done}/{total}',
  'goals.toggle': 'Свернуть или развернуть летопись',
  'goals.done': 'Выполнено',
  'goals.progress': '{value} / {target}',
  'choice.modal': 'Выбор',

  'tip.province': 'Провинция',
  'tip.land': 'суша',
  'tip.sea': 'море',
  'tip.water': 'вода',
  'tip.seaTitle': 'Море',
  'tip.lakeTitle': 'Озеро',
  'tip.coastal': 'прибрежная',
  'tip.unknownLand': 'Неизведанная земля',
  'tip.unknownSea': 'Неизведанное море',

  'resource.population': 'Население',
  'resource.food': 'Еда',
  'resource.wood': 'Дерево',
  'resource.stone': 'Камень',
  'resource.authority': 'Власть вождя',
  'resource.authorityTitle': 'Власть вождя: за месяц {delta}. Сейчас: {income} от людей · {upkeep} за провинции.',
  'resource.authorityDelta': '{delta}/мес.',
  'resource.monthlyTitle': '{label}: прирост за месяц {delta}.',
  'resource.foodTitle': 'Еда: прирост за месяц {delta}. Люди едят по 1 в месяц.',
  'resource.seasonFood': 'Сейчас {season}: еды добывают {n}% от обычного.',
  'way.title': 'Промысел',
  'way.fields': 'Поля',
  'way.herds': 'Стада',
  'way.forage': 'Собирательство',
  'way.fish': 'Рыболовство',
  'way.bar': '{season}: {n} %',
  'way.retrain': 'Переучиваются: {n} мес.',
  'food.note': 'на {n} мес.',
  'food.ending': 'кончается',
  'food.spoiled': 'Испортилось за месяц: {n}',
  'food.lasts': 'Хватит на: {n} мес.',
  'food.lastsYear': 'Хватит больше чем на год',
  'season.winter': 'зима',
  'season.spring': 'весна',
  'season.summer': 'лето',
  'season.autumn': 'осень',

  'bar.pause': 'Пауза',
  'bar.paused': 'Пауза',
  'bar.slower': 'Медленнее',
  'bar.faster': 'Быстрее',
  'bar.speed': 'Скорость',

  'debug.title': 'Отладка',
  'debug.hint': 'F3',
  'debug.seed': 'Сид',
  'debug.fps': 'FPS',
  'debug.frame': 'Кадр',
  'debug.bench': 'Замерить кадр',
  'debug.benchRunning': 'замер…',
  'debug.benchUnavailable': 'недоступно',
  'debug.benchResult': '{avg} мс (p95 {p95} мс) ≈ {fps} к/с',
  'debug.provinces': 'Провинции',
  'debug.land': 'суша',
  'debug.sea': 'море',
  'debug.timings': 'Генерация, мс',
  'debug.total': 'Всего',
  'debug.surface': 'Рельеф, паралл.',
  'debug.newSeed': 'Новый сид',
  'debug.placeholder': 'сид, Enter',
  'debug.mapMode': 'Режим карты',
  'debug.keys': 'Клавиши',
  'debug.noFog': 'Без тумана',

  'key.closePanel': 'Закрыть карточку провинции',
  'key.debug': 'Панель отладки',
  'key.mapMode': 'Следующий режим карты',
  'key.num': 'Цифр.',
  'key.space': 'Пробел',
  'key.pause': 'Пауза / продолжить',
  'key.speed1': 'Скорость 1',
  'key.speed2': 'Скорость 2',
  'key.speed3': 'Скорость 3',
  'key.speed4': 'Скорость 4',
  'key.speed5': 'Скорость 5',
  'key.faster': 'Быстрее',
  'key.slower': 'Медленнее',
  'key.fog': 'Туман: показать весь мир',

  'mapMode.terrain': 'Рельеф',
  'mapMode.provinces': 'Провинции',

  'unit.s': 'с',

  'error.title': 'Ошибка',
  'error.init': 'Не удалось запустить графику.',
  'error.webgl2': 'Браузер не поддерживает WebGL 2. Обновите браузер или включите аппаратное ускорение.',
  'error.generation': 'Не удалось сгенерировать мир.',
  'error.province_cleanup_no_converge': 'Не удалось собрать провинции из-за сложного рельефа. Попробуйте другой сид.',
  // Generation error codes (CodedError, src/content/errors.ts): error.<code>, {name} is error data.
  'error.too_many_provinces': 'Слишком много провинций: {n} (максимум {max}).',
  'error.gen_version_mismatch': 'Мир создан другой версией генератора ({world}), а текущая — {current}.',
  'error.unknown_world_size': 'Неизвестный размер мира: {size}.',
  'error.need_water_and_land_biomes': 'Для мира нужны и водные, и сухопутные биомы.',
  'error.no_lake_biome': 'В наборе биомов нет озера.',
  'error.no_shallow_water_biome': 'В наборе биомов нет мелководья.',
  'error.no_province': 'Внутренняя ошибка: нет провинции {id} (клетка {cell}).',
  'error.no_biome_code': 'Внутренняя ошибка: нет биома с кодом {code} (клетка {cell}).',
  'error.no_start_province': 'В мире нет суши, чтобы начать игру. Попробуйте другой сид.',
  'error.invalid_pack': 'Ошибка в паке контента: {reason}',
  'error.retry': 'Перезагрузить',

  'seed.words': 'Альфа,Бета,Гамма,Дельта,Эпсилон,Дзета,Эта,Тета,Йота,Каппа,Лямбда,Сигма,Омега',

  // Pack data stores name keys (`nameKey`); translations live here. Other languages use the same
  // keys in their own file (future en.ts); external pack translations are merged into this table.
  'pack.base': 'Базовый',

  'biome.ocean': 'океан',
  'biome.coast': 'побережье',
  'biome.lake': 'озеро',
  'biome.plains': 'равнины',
  'biome.forest': 'лес',
  'biome.taiga': 'тайга',
  'biome.tundra': 'тундра',
  'biome.glacier': 'ледник',
  'biome.desert': 'пустыня',
  'biome.steppe': 'степь',
  'biome.swamp': 'болото',
  'biome.hills': 'холмы',
  'biome.mountains': 'горы',
  'biome.jungle': 'джунгли',
  'biome.mushroom_forest': 'грибной лес',
  'biome.magic_forest': 'магический лес',
  'biome.ash_wastes': 'пепельные пустоши',
  'biome.crystal_mountains': 'кристальные горы',
} as const satisfies Record<string, string>;

export type RuKey = keyof typeof ru;

export function t(key: RuKey): string {
  return ru[key];
}

/**
 * Translates a runtime key (content names from packs). Missing translations return the key
 * so the interface stays functional and shows what is missing.
 */
export function translate(key: string): string {
  return Object.hasOwn(ru, key) ? ru[key as RuKey] : key;
}

/** Month names in the genitive case ("1 марта"). */
export const MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
] as const;

/** "1 марта 3000 г. до н. э."; a negative year is BC, there is no year zero. */
export function formatDate(d: { day: number; month: number; year: number }): string {
  const era = d.year < 0 ? 'до н. э.' : 'н. э.';
  return `${d.day} ${MONTHS_GENITIVE[d.month - 1] ?? ''} ${Math.abs(d.year)} г. ${era}`;
}

export function formatDayMonth(d: { day: number; month: number }): string {
  return `${d.day} ${MONTHS_GENITIVE[d.month - 1] ?? ''}`;
}

export function formatYear(d: { year: number }): string {
  const era = d.year < 0 ? 'до н. э.' : 'н. э.';
  return `${Math.abs(d.year)} г. ${era}`;
}

/** Whole number with thin-space thousands groups (Russian style): 10850 → "10 850". */
export function formatInt(n: number): string {
  const sign = n < 0 ? '−' : '';
  return sign + String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
}
