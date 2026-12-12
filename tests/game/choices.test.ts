import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { MONTH_DAYS } from '../../src/game/calendar';
import {
  CHOICES, REPEAT_MONTHS, canAfford, choiceDef, choiceVars, eligibleChoices, fillText, resolveChoice, rollChoice,
  type ChoiceContext, type ChoiceId,
} from '../../src/game/choices';
import { foodCap, foodForecast, newEconomy, stepEconomy, type Economy, type ProvinceEco } from '../../src/game/economy';
import { findsOf } from '../../src/game/finds';
import { provinceName } from '../../src/game/names';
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
const realParams = defaultParams('1');
const real = generateWorld({ ...realParams, options: { ...realParams.options, size: 'small' } });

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

const ctx = (patch: Partial<ChoiceContext> = {}): ChoiceContext => ({ world, tick: 0, scouts: 0, ...patch });
const ids = (eco: Economy, context = ctx()) => eligibleChoices(eco, context).map(({ id }) => id);

function pending(id: ChoiceId, eco: Economy, context = ctx()): Economy {
  const choice = eligibleChoices(eco, context).find((entry) => entry.id === id);
  if (!choice) throw new Error(`${id} not eligible`);
  return { ...eco, pending: { ...choice, tick: 100 }, monthsRun: 30 };
}

describe('choice events', () => {
  it('picks eligible events by season, ways and stores', () => {
    expect(ids(tribe({ season: 'spring' }))).toEqual(['strangers', 'quarrel']);
    expect(ids(tribe({ season: 'summer' }))).toEqual(['strangers', 'drought', 'quarrel']);
    expect(ids(tribe({ season: 'winter' }))).toEqual(['strangers', 'sickTraveller', 'quarrel']);
    expect(ids(tribe({ season: 'autumn' }))).toEqual(['strangers', 'quarrel', 'richHarvest']);
    const full = tribe({ season: 'autumn' });
    expect(ids({ ...full, food: foodCap(full) * 6 / 10 })).toEqual(['strangers', 'feast', 'quarrel', 'richHarvest']);

    const herdsAndFish = tribe({
      season: 'spring', provinces: [village(0, 90, 'herds'), village(1, 30, 'fish'), village(2, 50, 'herds')],
    });
    expect(eligibleChoices(herdsAndFish, ctx())).toEqual([
      { id: 'strangers', province: 1, tick: 0 },
      { id: 'wolves', province: 0, tick: 0 },
      { id: 'fishRun', province: 1, tick: 0 },
      { id: 'quarrel', province: 2, tick: 0 },
    ]);
    expect(eligibleChoices(tribe({ season: 'winter' }), ctx()).find(({ id }) => id === 'sickTraveller')?.province).toBe(0);
    expect(eligibleChoices(tribe({ provinces: [] }), ctx())).toEqual([]);
  });

  it('only offers events with at least one affordable option', () => {
    const poor = tribe({ season: 'winter', authority: 0, provinces: [village(0, 4)] });
    expect(ids(poor)).toEqual(['strangers']);
    for (const { options } of CHOICES) expect(options.length).toBeGreaterThanOrEqual(2);
  });

  it('rolls deterministically, at least eight months apart, never over a pending choice', () => {
    let rolled: Economy | null = null;
    for (let month = 0; month < 200 && !rolled; month++) {
      const eco = tribe({ monthsRun: month });
      const next = rollChoice(eco, ctx({ tick: 5 }));
      if (next.pending) rolled = next;
    }
    expect(rolled?.pending).toMatchObject({ id: 'quarrel', province: 2, tick: 5 });
    const again = rollChoice({ ...rolled!, pending: null }, ctx({ tick: 5 }));
    expect(again.pending).toEqual(rolled!.pending);
    const recent = { ...rolled!, pending: null, lastChoiceMonth: { drought: rolled!.monthsRun - 7 } };
    expect(rollChoice(recent, ctx({ tick: 5 })).pending).toBeNull();
    expect(rollChoice(rolled!, ctx({ tick: 6 }))).toBe(rolled);
  });

  it('over 60 years comes now and then, never the same event twice within ten years', () => {
    const params = defaultParams('1');
    const real = generateWorld({ ...params, options: { ...params.options, size: 'small' } });
    let eco: Economy = { ...newEconomy(real, pickStartGroup(real)), goalsDone: GOALS.map(({ id }) => id) };
    let tick = 0;
    const made: { id: ChoiceId; month: number }[] = [];
    for (let i = 0; i < 60 * 12; i++) {
      tick += MONTH_DAYS[(i + 2) % 12]!;
      eco = rollChoice(stepEconomy(eco, real, tick), { world: real, tick, scouts: 1 });
      const { pending: choice } = eco;
      if (choice === null) continue;
      made.push({ id: choice.id, month: eco.monthsRun });
      const option = choiceDef(choice.id).options.findIndex((effect) => canAfford(eco, choice.province, effect));
      const resolved = resolveChoice(eco, real, option, tick);
      if (typeof resolved === 'string') throw new Error(resolved);
      eco = resolved;
    }
    expect(made.length).toBeGreaterThanOrEqual(6);
    expect(made.length).toBeLessThanOrEqual(40);
    expect(new Set(made.map(({ id }) => id)).size).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < made.length; i++) expect(made[i]!.month - made[i - 1]!.month).toBeGreaterThanOrEqual(8);
    for (const [i, { id, month }] of made.entries()) {
      const previous = made.slice(0, i).filter((entry) => entry.id === id).at(-1);
      if (previous) expect(month - previous.month, id).toBeGreaterThanOrEqual(REPEAT_MONTHS);
    }
    expect(eco.events.some(({ kind }) => kind === 'choiceMade')).toBe(true);
  });

  it('does not offer an event decided less than ten years ago', () => {
    const eco = tribe({ season: 'summer', monthsRun: 160 });
    expect(ids({ ...eco, lastChoiceMonth: { drought: 41 } })).not.toContain('drought');
    expect(ids({ ...eco, lastChoiceMonth: { drought: 40 } })).toContain('drought');
  });

  it('triggers about one in ten eligible months when not in cooldown', () => {
    let hits = 0;
    for (let month = 10; month < 1010; month++) {
      const next = rollChoice(tribe({ monthsRun: month }), ctx({ tick: month }));
      if (next.pending !== null) hits++;
    }
    expect(hits).toBeGreaterThan(75);
    expect(hits).toBeLessThan(125);
  });
});

describe('new events', () => {
  it('quarrel needs two villages and sets the two largest against each other', () => {
    expect(ids(tribe({ provinces: [village(0, 90)] }))).not.toContain('quarrel');
    const eco = pending('quarrel', tribe());
    expect(eco.pending?.province).toBe(2);
    expect(choiceVars(eco, eco.pending!, world, 0)).toMatchObject({
      name: provinceName(eco.seed, 2), other: provinceName(eco.seed, 0), pop: '50',
    });
    expect((resolveChoice(eco, world, 0, 1) as Economy).provinces.map(({ pop }) => pop)).toEqual([90, 30, 45]);
  });

  it('rich harvest needs fields in autumn', () => {
    expect(ids(tribe({ season: 'autumn' }))).toContain('richHarvest');
    expect(ids(tribe({ season: 'summer' }))).not.toContain('richHarvest');
    const herds = tribe({ season: 'autumn', provinces: [village(0, 90, 'herds'), village(1, 30, 'fish')] });
    expect(ids(herds)).not.toContain('richHarvest');
    expect(pending('richHarvest', tribe({ season: 'autumn' })).pending?.province).toBe(0);
  });

  it('lost child needs a scout', () => {
    expect(ids(tribe())).not.toContain('lostChild');
    expect(ids(tribe(), ctx({ scouts: 1 }))).toContain('lostChild');
    const eco = pending('lostChild', tribe(), ctx({ scouts: 1 }));
    expect((resolveChoice(eco, world, 1, 1) as Economy).provinces[0]?.pop).toBe(98);
  });

  it('flint traders need an owned, known flint find', () => {
    const finds = findsOf(real);
    const flint = [...finds].find(([, find]) => find === 'flint')?.[0];
    expect(flint).toBeDefined();
    const base: Economy = {
      ...newEconomy(real, [flint!]), food: 50_000, wood: 5_000, stone: 2_000, authority: 1_000,
    };
    const context = ctx({ world: real });
    expect(ids({ ...base, knownFinds: [] }, context)).not.toContain('flintTraders');
    const known = { ...base, knownFinds: [flint!] };
    expect(eligibleChoices(known, context).find(({ id }) => id === 'flintTraders')?.province).toBe(flint);
  });

  it('hard winter needs winter and food for less than four months', () => {
    const hungry = tribe({ season: 'winter', food: 10_000 });
    const january = 300;
    expect(foodForecast(hungry, world, january)).toBeLessThan(4);
    expect(ids(hungry, ctx({ tick: january }))).toContain('hardWinter');
    expect(ids({ ...hungry, season: 'autumn' }, ctx({ tick: january }))).not.toContain('hardWinter');
    expect(ids(tribe({ season: 'winter', food: 200_000 }), ctx({ tick: january }))).not.toContain('hardWinter');
    const eco = pending('hardWinter', hungry, ctx({ tick: january }));
    expect(choiceVars(eco, eco.pending!, world, january).months).toBe(String(foodForecast(hungry, world, january)));
  });

  it('hard winter accounts for player army warriors in food forecast', () => {
    const january = 300;
    // Civilians alone last through four months, so the event is not offered; a 300-warrior
    // army eats that reserve in three, and both eligibility and the shown estimate change.
    const marginal = tribe({ season: 'winter', food: 70_000 });
    expect(foodForecast(marginal, world, january)).toBeGreaterThanOrEqual(4);
    expect(ids(marginal, ctx({ tick: january }))).not.toContain('hardWinter');
    expect(foodForecast(marginal, world, january, 300)).toBeLessThan(4);
    expect(ids(marginal, ctx({ tick: january, armyWarriors: 300 }))).toContain('hardWinter');
    const eco = pending('hardWinter', marginal, ctx({ tick: january, armyWarriors: 300 }));
    expect(choiceVars(eco, eco.pending!, world, january, undefined, 300).months)
      .toBe(String(foodForecast(marginal, world, january, 300)));
  });

  it('stone circle needs 40 stone', () => {
    expect(ids(tribe({ stone: 3_999 }))).not.toContain('stoneCircle');
    const eco = pending('stoneCircle', tribe({ stone: 4_000 }));
    expect(resolveChoice(eco, world, 0, 1)).toMatchObject({ stone: 0, authority: 2_000 });
  });

  it('gives every option a different mix of costs', () => {
    for (const { id, options } of CHOICES.slice(6)) {
      const kinds = options.map((effect) => Object.keys(effect).sort().join('+'));
      expect(new Set(kinds).size, id).toBe(options.length);
      expect(options.length, id).toBe(3);
    }
  });
});

describe('choice texts', () => {
  it('fills names and numbers, leaving unknown keys', () => {
    expect(fillText('В «{name}» {pop} чел., {x}', { name: 'Уда', pop: '40' })).toBe('В «Уда» 40 чел., {x}');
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
    expect(next.lastChoiceMonth).toEqual({ strangers: 30 });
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

  it('records both the option and recipient of a first-contact gift', () => {
    const eco = { ...tribe(), pending: { id: 'firstContact', province: null, tick: 119, tribe: 2 } } satisfies Economy;
    const next = resolveChoice(eco, world, 0, 120) as Economy;
    expect(next.food).toBe(eco.food - 4_000);
    expect(next.events.at(-1)).toEqual({ kind: 'choiceMade', tick: 120, choice: 'firstContact', option: 0, tribe: 2 });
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
