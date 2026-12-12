/** Strings of stage 2.1b UI: neighbours panel improvements, compact resources, migration place, journal filter. */
export const ruNeighboursUi = {
  'neighbours.sortLabel': 'Сортировка соседей',
  'neighbours.sortNearest': 'Близкие',
  'neighbours.sortAttitude': 'Отношение',
  'neighbours.sortStrength': 'Сила',
  'neighbours.sortPopulation': 'Население',
  'neighbours.show': 'Показать',
  'neighbours.step.one': 'шаг',
  'neighbours.step.few': 'шага',
  'neighbours.step.many': 'шагов',
  'neighbours.distance': '{n} {word}',
  'neighbours.distanceTitle': 'Расстояние от столицы: {n} {word}',

  'resource.thousands': '{n} тыс.',

  'province.movedFrom': '+{n} пришло из «{name}»',
  'province.movedTo': '−{n} ушло в «{name}»',
  'province.movedInOther': '+{n} пришло из другого селения',
  'province.movedOutOther': '−{n} ушло в другое селение',

  'log.filter.neighbours': 'Соседи',
} as const satisfies Record<string, string>;
