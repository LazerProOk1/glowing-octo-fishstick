export const ruOutcome = {
  'event.victory.land': 'Победа: племя заняло больше половины земли',
  'event.victory.subdued': 'Победа: все соседние племена покорены',
  'event.defeat.noLand': 'Поражение: племя потеряло последнюю землю',
  'event.defeat.scattered': 'Поражение: племя рассеялось',
} as const satisfies Record<string, string>;
