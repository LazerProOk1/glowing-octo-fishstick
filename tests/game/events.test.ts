import { describe, expect, it } from 'vitest';
import type { BiomeDef } from '../../src/content/biomes/types';
import { newEconomy, startBuilding, stepEconomy, totalPop } from '../../src/game/economy';
import { MAX_EVENTS, type GameEvent } from '../../src/game/events';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function tiny({ seed = '1', food = 140, capacity = 220 } = {}): World {
  const biome: BiomeDef = {
    id: 'test_land', nameKey: 'biome.test_land', kind: 'land', fantasy: false,
    color: [100, 100, 100], detail: 'grass', priority: 0, when: {},
    economy: { food, wood: 20, stone: 5, capacity, travelDays: 3, ways: ['herds'] },
  };
  const province: Province = {
    id: 0, isLand: true, water: null, center: { x: 0, y: 0 }, neighbors: [],
    biome: biome.id, cellCount: 100, coastal: false, lakeside: false,
  };
  return { params: defaultParams(seed), biomes: [biome], provinces: [province] } as World;
}

describe('settlement events', () => {
  it('logs the first day of winter and spring, but not the initial spring or other months', () => {
    const world = tiny();
    let economy = newEconomy(world, []);
    for (const tick of [0, 245, 274, 275, 276, 306, 337, 364, 365]) {
      economy = stepEconomy(economy, world, tick);
    }
    expect(economy.events).toEqual([
      { kind: 'winterStarts', tick: 275 },
      { kind: 'springStarts', tick: 365 },
    ]);
  });

  it('keeps the newest 50 events in chronological order', () => {
    const world = tiny();
    let economy = newEconomy(world, []);
    const expected: GameEvent[] = [];
    for (let year = 0; year < 26; year++) {
      const winter = year * 365 + 275;
      const spring = (year + 1) * 365;
      economy = stepEconomy(economy, world, winter);
      economy = stepEconomy(economy, world, spring);
      expected.push({ kind: 'winterStarts', tick: winter }, { kind: 'springStarts', tick: spring });
    }
    expect(MAX_EVENTS).toBe(50);
    expect(economy.events).toEqual(expected.slice(-50));
  });

  it('logs famine only at the start of each shortage streak and applies its deaths', () => {
    const world = tiny({ food: 0 });
    const start = { ...newEconomy(world, [0]), food: 0 };
    const april = stepEconomy(start, world, 31);
    const may = stepEconomy(april, world, 61);
    const june = stepEconomy({ ...may, food: totalPop(may) * 100 }, world, 92);
    const july = stepEconomy(june, world, 122);

    expect([april, may, june, july].map(({ famineStreak }) => famineStreak)).toEqual([1, 2, 0, 1]);
    expect([april, may, june, july].map(totalPop)).toEqual([72, 57, 57, 45]);
    expect(june.food).toBe(0); // Exactly enough food breaks the shortage streak.
    expect(july.events).toEqual([
      { kind: 'famine', tick: 31, deaths: 18 },
      { kind: 'famine', tick: 122, deaths: 12 },
    ]);
  });

  it('repeats a seeded outbreak and subtracts exactly the reported deaths', () => {
    // This seed produces a first-month outbreak; at capacity there is no growth or decline.
    const world = tiny({ seed: 'disease-63', capacity: 90 });
    const start = newEconomy(world, [0]);
    const april = stepEconomy(start, world, 31);
    expect(april.events).toEqual([{ kind: 'disease', tick: 31, province: 0, deaths: 8 }]);
    expect(totalPop(april)).toBe(82);
    expect(totalPop(start)).toBe(90);
    expect(stepEconomy(newEconomy(world, [0]), world, 31)).toEqual(april);

    const otherWorld = tiny({ capacity: 90 });
    const other = stepEconomy(newEconomy(otherWorld, [0]), otherWorld, 31);
    expect(other.events).toEqual([]);
    expect(totalPop(other)).toBe(90);
  });

  it('logs a building only when construction finishes', () => {
    const world = tiny();
    const start = startBuilding(newEconomy(world, [0]), world, 0, 0, 'farm');
    if (typeof start === 'string') throw new Error(`Could not start farm: ${start}`);
    let economy = start;
    // The economy is stepped once per elapsed day, as in the actual session.
    for (let tick = 1; tick <= 59; tick++) {
      economy = stepEconomy(economy, world, tick);
      expect(economy.events).toEqual([]);
    }
    expect(economy.constructionQueue?.[0]?.doneDays).toBe(59);
    const completed = stepEconomy(economy, world, 60);
    expect(completed.provinces[0]?.slots[0]?.monthsLeft).toBe(0);
    expect(completed.constructionQueue).toEqual([]);
    expect(completed.events).toEqual([{ kind: 'built', tick: 60, province: 0, building: 'farm' }]);
    economy = completed;
    for (let tick = 61; tick <= 92; tick++) {
      economy = stepEconomy(economy, world, tick);
      expect(economy.events).toEqual(completed.events);
    }
  });

  it.each([{ pop: 59, tier: 2 }, { pop: 149, tier: 3 }])('logs a town growing into tier $tier only once', ({ pop, tier }) => {
    const world = tiny();
    const initial = newEconomy(world, [0]);
    // Start just below a whole person of accumulated growth so the next month crosses the tier.
    const start = {
      ...initial, goalsDone: ['bigVillage'] as typeof initial.goalsDone,
      provinces: initial.provinces.map((province) => ({ ...province, pop, carry: 219_999 })),
    };
    const april = stepEconomy(start, world, 31);
    const may = stepEconomy(april, world, 61);
    expect(april.events).toEqual([{ kind: 'townGrew', tick: 31, province: 0, tier }]);
    expect(may.events).toEqual(april.events);
  });
});
