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

  'tip.province': 'Провинция',
  'tip.land': 'суша',
  'tip.sea': 'море',
  'tip.water': 'вода',
  'tip.coastal': 'прибрежная',
  'tip.unknownLand': 'Неизведанная земля',
  'tip.unknownSea': 'Неизведанное море',

  'resource.population': 'Население',
  'resource.food': 'Еда',
  'resource.wood': 'Дерево',
  'resource.stone': 'Камень',
  'resource.monthlyTitle': '{label}: прирост за месяц {delta}.',
  'resource.foodTitle': 'Еда: прирост за месяц {delta}. Люди едят по 1 в месяц.',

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
  // Коды ошибок генерации (CodedError, src/content/errors.ts): error.<код>, {имя} — данные из ошибки.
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

  // Контент: в данных паков названия — ключи (`nameKey`), перевод — здесь. Другой язык —
  // файл с теми же ключами (будущий en.ts); переводы внешних паков подмешиваются к этой таблице.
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
 * Перевод ключа, известного только во время выполнения (названия контента из паков).
 * Нет перевода — возвращается сам ключ: видно, чего не хватает, и интерфейс не падает.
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
