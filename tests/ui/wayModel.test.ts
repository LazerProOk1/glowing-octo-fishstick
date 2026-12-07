import { describe, expect, it } from 'vitest';
import type { Economy } from '../../src/game/economy';
import { foodForecastModel, seasonBars, wayChoices, waySection } from '../../src/ui/wayModel';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

const world = {
  params: { ...defaultParams, seed: 'w' },
  biomes: [{ id: 'plains', nameKey: 'biome.plains', economy: { ways: ['fields', 'herds'] } }],
  provinces: [{ id: 0, isLand: true, biome: 'plains', coastal: true, lakeside: false }],
} as unknown as World;

const eco = (food: number, spoiled = 0): Economy => ({
  provinces: [{ id: 0, pop: 30, way: 'fields', carry: 0, slots: [] }],
  food, wood: 0, stone: 0, authority: 0,
  lastMonth: { food: 0, wood: 0, stone: 0, authority: 0, spoiled },
  monthsRun: 0, seed: 'w', season: 'spring', famineStreak: 0, events: [],
  knownFinds: [], goalsDone: [], pending: null, lastChoiceMonth: -12,
}) as Economy;

describe('seasonBars', () => {
  it('scales heights to 18px at 400% and marks the current season', () => {
    const bars = seasonBars('fields', 0); // tick 0 = March = spring
    expect(bars.map((b) => b.height)).toEqual([2, 4, 8, 24]);
    expect(bars.map((b) => b.current)).toEqual([false, true, false, false]);
    expect(bars[3]?.title).toBe('осень: 400 %');
  });
});

describe('wayChoices / waySection', () => {
  it('offers allowed ways, adds fish on the coast and marks the current one', () => {
    const choices = wayChoices(world, 0, 'fields');
    expect(choices.map((c) => [c.way, c.current])).toEqual([['fields', true], ['herds', false], ['fish', false]]);
  });
  it('shows retraining months only while positive; null without a way', () => {
    expect(waySection(world, 0, 'fields', 3, 0)?.retrain).toBe('Переучиваются: 3 мес.');
    expect(waySection(world, 0, 'fields', 0, 0)?.retrain).toBeNull();
    expect(waySection(world, 0, null, 0, 0)).toBeNull();
  });
});

describe('foodForecastModel', () => {
  it('warns when the store is about to run out', () => {
    const m = foodForecastModel(eco(0, 500), world, 0);
    expect(m.note).toBe('кончается');
    expect(m.lines).toEqual(['Испортилось за месяц: 5', 'Хватит на: 0 мес.']);
  });
  it('is silent with a large store', () => {
    const m = foodForecastModel(eco(100_000_000), world, 0);
    expect(m.note).toBe('');
    expect(m.lines[1]).toBe('Хватит больше чем на год');
  });
});
