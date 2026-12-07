import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { MONTH_DAYS } from '../../src/game/calendar';
import {
  CHOICES, canAfford, choiceDef, eligibleChoices, resolveChoice, rollChoice, type ChoiceId,
} from '../../src/game/choices';
import { foodCap, newEconomy, stepEconomy, type Economy, type ProvinceEco } from '../../src/game/economy';
import { GOALS } from '../../src/game/goals';
import { pickStartGroup } from '../../src/game/start';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

const provinces: Province[] = Array.from({ length: 3 }, (_, id) => ({
  id, neighbors: [], biome: 'plains', isLand: true, water: null, center: { x: id, y: 0 },
  cellCount: 100, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;

function village(id: number, pop: number, way: ProvinceEco['way'] = 'fields'): ProvinceEco {
  return { id, pop, carry: 0, slots: [null], way };
}

function tribe(patch: Partial<Economy> = {}): Economy {
  return {
    ...newEconomy(world, []),
    provinces: [village(0, 90), village(1, 30), village(2, 50)],
    food: 50_000, wood: 5_000, stone: 0, authority: 1_000,
    ...patch,
  };
}

const ids = (eco: Economy) => eligibleChoices(eco).map(({ id }) => id);

function pending(id: ChoiceId, eco: Economy): Economy {
  const choice = eligibleChoices(eco).find((entry) => entry.id === id);
  if (!choice) throw new Error(`${id} not eligible`);
  return { ...eco, pending: { ...choice, tick: 100 }, monthsRun: 30 };
}

describe('choice events', () => {
  it('picks eligible events by season, ways and stores', () => {
    expect(ids(tribe({ season: 'spring' }))).toEqual(['strangers']);
    expect(ids(tribe({ season: 'summer' }))).toEqual(['strangers', 'drought']);
    expect(ids(tribe({ season: 'winter' }))).toEqual(['strangers', 'sickTraveller']);
    expect(ids(tribe({ season: 'autumn' }))).toEqual(['strangers']);
    const full = tribe({ season: 'autumn' });
    expect(ids({ ...full, food: foodCap(full) * 6 / 10 })).toEqual(['strangers', 'feast']);

    const herdsAndFish = tribe({
      season: 'spring', provinces: [village(0, 90, 'herds'), village(1, 30, 'fish'), village(2, 50, 'herds')],
    });
    expect(eligibleChoices(herdsAndFish)).toEqual([
      { id: 'strangers', province: 1, tick: 0 },
      { id: 'wolves', province: 0, tick: 0 },
      { id: 'fishRun', province: 1, tick: 0 },
    ]);
    expect(eligibleChoices(tribe({ season: 'winter' })).find(({ id }) => id === 'sickTraveller')?.province).toBe(0);
    expect(eligibleChoices(tribe({ provinces: [] }))).toEqual([]);
  });

  it('only offers events with at least one affordable option', () => {
    const poor = tribe({ season: 'winter', authority: 0, provinces: [village(0, 4)] });
    expect(ids(poor)).toEqual(['strangers']);
    for (const { options } of CHOICES) expect(options.length).toBeGreaterThanOrEqual(2);
  });

  it('rolls deterministically, at least eight months apart, never over a pending choice', () => {
    let rolled: Economy | null = null;
    for (let month = 0; month < 200 && !rolled; month++) {
      const eco = tribe({ monthsRun: month, lastChoiceMonth: -12 });
      const next = rollChoice(eco, 5);
      if (next.pending) rolled = next;
    }
    expect(rolled?.pending).toMatchObject({ id: 'strangers', province: 1, tick: 5 });
    const again = rollChoice({ ...rolled!, pending: null }, 5);
    expect(again.pending).toEqual(rolled!.pending);
    expect(rollChoice({ ...rolled!, pending: null, lastChoiceMonth: rolled!.monthsRun - 7 }, 5).pending).toBeNull();
    expect(rollChoice(rolled!, 6)).toBe(rolled);
  });

  it('happens 5 to 25 times over 30 years of play', () => {
    const params = defaultParams('1');
    const real = generateWorld({ ...params, options: { ...params.options, size: 'small' } });
    let eco: Economy = { ...newEconomy(real, pickStartGroup(real)), goalsDone: GOALS.map(({ id }) => id) };
    let tick = 0;
    let made = 0;
    const months: number[] = [];
    for (let i = 0; i < 30 * 12; i++) {
      tick += MONTH_DAYS[(i + 2) % 12]!;
      eco = stepEconomy(eco, real, tick);
      const { pending: choice } = eco;
      if (choice === null) continue;
      months.push(eco.monthsRun);
      const option = choiceDef(choice.id).options.findIndex((effect) => canAfford(eco, choice.province, effect));
      const resolved = resolveChoice(eco, real, option, tick);
      if (typeof resolved === 'string') throw new Error(resolved);
      eco = resolved;
      made++;
    }
    expect(made).toBeGreaterThanOrEqual(5);
    expect(made).toBeLessThanOrEqual(25);
    for (let i = 1; i < months.length; i++) expect(months[i]! - months[i - 1]!).toBeGreaterThanOrEqual(8);
    expect(eco.events.some(({ kind }) => kind === 'choiceMade')).toBe(true);
  });
});

describe('resolveChoice', () => {
  it('refuses without a pending choice', () => {
    expect(resolveChoice(tribe(), world, 0, 1)).toBe('notPending');
  });

  it('takes in strangers: +12 people in the smallest village, −20 food', () => {
    const eco = pending('strangers', tribe());
    const next = resolveChoice(eco, world, 0, 120) as Economy;
    expect(next.provinces.map(({ pop }) => pop)).toEqual([90, 42, 50]);
    expect(next.food).toBe(48_000);
    expect(next.pending).toBeNull();
    expect(next.lastChoiceMonth).toBe(30);
    expect(next.events.at(-1)).toEqual({ kind: 'choiceMade', tick: 120, choice: 'strangers', option: 0 });
    expect(eco.pending).not.toBeNull();
  });

  it('trades with strangers and drives them off', () => {
    const eco = pending('strangers', tribe());
    expect(resolveChoice(eco, world, 1, 1)).toMatchObject({ food: 56_000, wood: 3_000 });
    expect(resolveChoice(eco, world, 2, 1)).toMatchObject({ authority: 1_300, food: 50_000 });
    expect(resolveChoice({ ...eco, wood: 1_999 }, world, 1, 1)).toBe('cannotAfford');
    expect(resolveChoice(eco, world, 3, 1)).toBe('cannotAfford');
  });

  it('applies percentage losses and authority', () => {
    const summer = pending('drought', tribe({ season: 'summer' }));
    expect(resolveChoice(summer, world, 0, 1)).toMatchObject({ authority: 500, food: 50_000 });
    expect(resolveChoice(summer, world, 1, 1)).toMatchObject({ authority: 1_000, food: 37_500 });
    expect(resolveChoice({ ...summer, authority: 499 }, world, 0, 1)).toBe('cannotAfford');

    const autumn = tribe({ season: 'autumn' });
    const feast = pending('feast', { ...autumn, food: foodCap(autumn) });
    expect(resolveChoice(feast, world, 0, 1)).toMatchObject({
      food: foodCap(autumn) - foodCap(autumn) / 4, authority: 1_800,
    });
    expect(resolveChoice(feast, world, 1, 1)).toMatchObject({ food: foodCap(autumn), authority: 1_000 });
  });

  it('applies province losses and refuses ones that would empty it', () => {
    const herds = tribe({ provinces: [village(0, 90, 'herds'), village(1, 3, 'herds')] });
    const wolves = pending('wolves', herds);
    expect(wolves.pending?.province).toBe(0);
    expect(resolveChoice(wolves, world, 0, 1)).toMatchObject({ authority: 1_200 });
    expect((resolveChoice(wolves, world, 0, 1) as Economy).provinces.map(({ pop }) => pop)).toEqual([87, 3]);
    expect(resolveChoice(wolves, world, 1, 1)).toMatchObject({ wood: 2_000 });
    const small = { ...wolves, pending: { ...wolves.pending!, province: 1 } };
    expect(resolveChoice(small, world, 0, 1)).toBe('cannotAfford');
  });

  it('caps food gains at the store', () => {
    const spring = tribe({ season: 'spring', provinces: [village(0, 90, 'fish')] });
    const fish = pending('fishRun', { ...spring, food: foodCap(spring) - 100 });
    expect(resolveChoice(fish, world, 0, 1)).toMatchObject({ food: foodCap(spring), wood: 4_000 });
  });
});
