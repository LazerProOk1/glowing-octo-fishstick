import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { choiceOptions, resolveChoice, type NeighbourChoiceId } from '../../src/game/choices';
import { applyContactChoice } from '../../src/game/diplomacy';
import { defaultWay, newEconomy, type Economy } from '../../src/game/economy';
import { rollNeighbourChoice } from '../../src/game/neighbourEvents';
import type { Tribe } from '../../src/game/tribes';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { choiceModel } from '../../src/ui/choiceModal';
import { eventRow } from '../../src/ui/eventFeed';

function line(): World {
  const provinces: Province[] = Array.from({ length: 9 }, (_, id) => ({
    id, neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < 9), biome: 'plains',
    isLand: true, water: null, center: { x: id, y: 0 }, cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('neighbour-events'), biomes: BASE_BIOMES, provinces } as World;
}

function neighbour(world: World, home: number, patch: Partial<Tribe> = {}): Tribe {
  return {
    id: 2, name: 'Боряне', colour: 0, kin: false, parent: null, attitude: 0, met: true,
    lastGiftMonth: -99, eco: newEconomy(world, [home]), settlers: [], ...patch,
  };
}

function firstRoll(world: World, eco: Economy, tribe: Tribe, busy?: Iterable<number>): Economy {
  for (let n = 0; n < 200; n++) {
    const state = { ...eco, seed: `neighbour-test-${n}` };
    const rolled = rollNeighbourChoice(state, [tribe], world, 700, busy);
    if (rolled.pending !== null) return rolled;
  }
  throw new Error('Expected a deterministic roll within 200 seeds');
}

function decide(world: World, rolled: Economy, tribes: Tribe[], index: number) {
  if (!rolled.pending) throw new Error('Expected a pending choice');
  const eco = resolveChoice(rolled, world, index, 702);
  if (typeof eco === 'string') throw new Error(eco);
  return { eco, tribes: applyContactChoice(tribes, rolled.pending, index) };
}

describe('neighbour choices', () => {
  it('shares a six-month quiet period with ordinary and other neighbour decisions', () => {
    const world = line();
    const eco = { ...newEconomy(world, [0]), monthsRun: 26 };
    const tribe = neighbour(world, 6, { attitude: 40 });
    const rolled = firstRoll(world, eco, tribe);
    const game = { ...eco, seed: rolled.seed };
    expect(rollNeighbourChoice({ ...game, lastChoiceMonth: { drought: 21 } }, [tribe], world, 700).pending).toBeNull();
    expect(rollNeighbourChoice({ ...game, lastChoiceMonth: { defectors: 21 } }, [tribe], world, 700).pending).toBeNull();
    expect(rollNeighbourChoice({ ...game, lastChoiceMonth: { firstContact: 21 } }, [tribe], world, 700).pending).toBeNull();
    expect(rollNeighbourChoice({ ...game, lastChoiceMonth: { drought: 20 } }, [tribe], world, 700).pending?.id).toBe('marriage');
    expect(decide(world, rolled, [tribe], 1).eco.lastChoiceMonth.marriage).toBe(26);
  });

  it('rolls deterministically within six land steps and leaves the shared slot and contact queue alone', () => {
    const world = line();
    const eco = { ...newEconomy(world, [0]), monthsRun: 20 };
    const tribe = neighbour(world, 6, { attitude: 40 });
    const rolled = firstRoll(world, eco, tribe);
    const game = { ...eco, seed: rolled.seed };
    expect(rollNeighbourChoice(game, [tribe], world, 700)).toEqual(rolled);
    expect(rolled.pending).toEqual({ id: 'marriage', tribe: 2, province: null, tick: 700, month: 20 });
    expect(rollNeighbourChoice(game, [neighbour(world, 7, { attitude: 40 })], world, 700)).toBe(game);
    expect(rollNeighbourChoice(game, [{ ...tribe, met: false }], world, 700)).toBe(game);
    expect(rollNeighbourChoice(game, [{ ...tribe, kin: true }], world, 700)).toBe(game);
    expect(rollNeighbourChoice(rolled, [tribe], world, 700)).toBe(rolled);
    const queued = { ...game, pendingContacts: [2] };
    expect(rollNeighbourChoice(queued, [tribe], world, 700)).toBe(queued);
  });

  it('checks famine season, strict food threshold and affordability before recording either outcome', () => {
    const world = line();
    const eco = { ...newEconomy(world, [0]), monthsRun: 22, season: 'winter' as const };
    const tribe = neighbour(world, 4, { grudge: 3, eco: { ...newEconomy(world, [4]), food: 17_999 } });
    const rolled = firstRoll(world, eco, tribe);
    expect(rolled.pending?.id).toBe('famineRequest');
    const short = { ...rolled, food: 7999 };
    expect(resolveChoice(short, world, 0, 702)).toBe('cannotAfford');
    const gave = decide(world, rolled, [tribe], 0);
    expect(gave.eco.food).toBe(rolled.food - 8000);
    expect(gave.tribes[0]).toMatchObject({ attitude: 20, grudge: 0, eco: { food: 25_999 } });
    const refused = decide(world, short, [tribe], 1);
    expect(refused.eco.food).toBe(short.food);
    expect(refused.tribes[0]).toMatchObject({ attitude: -10, grudge: 3 });
    expect(refused.eco.events).toEqual([{ kind: 'neighbourChoice', choice: 'famineRequest', option: 1, tribe: 2, tick: 702 }]);
    expect(refused.eco.lastChoiceMonth).toEqual({ ...eco.lastChoiceMonth, famineRequest: 22 });
    const game = { ...eco, seed: rolled.seed };
    const summer = { ...game, season: 'summer' as const };
    const fed = { ...tribe, eco: { ...tribe.eco, food: 18_000 } };
    expect(rollNeighbourChoice(summer, [tribe], world, 700)).toBe(summer);
    expect(rollNeighbourChoice(game, [fed], world, 700)).toBe(game);
  });

  it('settles a ceded site immediately or reserves it for twelve player months despite differing tribe clocks', () => {
    const world = line();
    const eco = { ...newEconomy(world, [0]), monthsRun: 250 };
    const tribe = neighbour(world, 2, { grudge: 2 });
    expect(tribe.eco.monthsRun).toBe(0);
    const rolled = firstRoll(world, eco, tribe);
    expect(rolled.pending).toMatchObject({ id: 'borderDispute', province: 1 });
    const ceded = decide(world, rolled, [tribe], 0);
    const village = ceded.tribes[0]?.eco.provinces[1];
    expect(village).toMatchObject({ id: 1, pop: 15, way: defaultWay(world, 1) });
    expect(village?.slots.every((slot) => slot === null)).toBe(true);
    expect(ceded.tribes[0]?.attitude).toBe(15);
    expect(ceded.eco.provinces).toEqual(eco.provinces);

    const claimed = decide(world, rolled, [tribe], 1);
    expect(claimed.tribes[0]).toMatchObject({
      attitude: -15, grudge: 7, neighbourMonths: { borderDispute: 250 }, reservations: { 1: 262 },
    });
    expect(claimed.tribes[0]?.eco).toBe(tribe.eco);
    const game = { ...eco, seed: rolled.seed, monthsRun: 261 };
    const claimant = { ...claimed.tribes[0]!, attitude: 0 };
    for (let n = 0; n < 50; n++) {
      const before = { ...game, seed: `cooldown-${n}` };
      expect(rollNeighbourChoice(before, [claimant], world, 700)).toBe(before);
    }
    expect(firstRoll(world, { ...game, monthsRun: 262 }, claimant).pending?.id).toBe('borderDispute');

    const original = { ...eco, seed: rolled.seed };
    expect(rollNeighbourChoice(original, [tribe], world, 700, [1])).toBe(original);
    const other = neighbour(world, 7, { id: 3, reservations: { 1: 251 } });
    expect(rollNeighbourChoice(original, [tribe, other], world, 700)).toBe(original);
  });

  it('shows the exact number of defectors and settles them in the nearest player village', () => {
    const world = line();
    const eco = { ...newEconomy(world, [0, 1]), monthsRun: 20 };
    const tribe = neighbour(world, 3, { attitude: -10 });
    const rolled = firstRoll(world, eco, tribe, [2]);
    const pending = rolled.pending!;
    const people = pending.people!;
    expect(pending).toMatchObject({ id: 'defectors', province: 1 });
    expect(people).toBeGreaterThanOrEqual(8);
    expect(people).toBeLessThanOrEqual(15);
    expect(choiceOptions(pending)[0]?.pop).toBe(people);
    expect(choiceModel(rolled, pending, world, 700, [tribe]).options[0]?.effect).toContain(`+${people}`);
    const { eco: next, tribes } = decide(world, rolled, [tribe], 0);
    expect(next.provinces[0]).toBe(eco.provinces[0]);
    expect(next.provinces[1]?.pop).toBe(40 + people);
    expect(tribes[0]?.attitude).toBe(-15);
    expect(eventRow(next.events[0]!, eco.seed, [tribe]).text).toContain(`«Боряне» (+${people} чел.)`);
    expect(firstRoll(world, eco, { ...tribe, attitude: 0, eco: { ...tribe.eco, unrest: true } }, [2]).pending?.id)
      .toBe('defectors');
  });

  it('remembers marriage proposals even when refused and makes acceptance kinship with forgiveness', () => {
    const world = line();
    const eco = { ...newEconomy(world, [0]), monthsRun: 20 };
    const tribe = neighbour(world, 6, { attitude: 80, grudge: 40 });
    const rolled = firstRoll(world, eco, tribe);
    const accepted = decide(world, rolled, [tribe], 0);
    expect(accepted.eco.food).toBe(eco.food - 3000);
    expect(accepted.tribes[0]).toMatchObject({ attitude: 100, grudge: 0, kin: true });
    const refused = decide(world, rolled, [tribe], 1);
    expect(refused.tribes[0]).toMatchObject({ attitude: 70, grudge: 40, kin: false, neighbourMonths: { marriage: 20 } });
    for (let n = 0; n < 50; n++) {
      const future = { ...eco, monthsRun: 100, seed: `future-${n}` };
      expect(rollNeighbourChoice(future, refused.tribes, world, 700)).toBe(future);
    }
  });

  it('tracks the cooldown by event kind and by tribe', () => {
    const world = line();
    const eco = { ...newEconomy(world, [0]), monthsRun: 50, season: 'spring' as const };
    const last: Partial<Record<NeighbourChoiceId, number>> = { famineRequest: 49 };
    const tribe = neighbour(world, 2, { neighbourMonths: last, eco: { ...newEconomy(world, [2]), food: 0 } });
    expect(firstRoll(world, eco, tribe).pending?.id).toBe('borderDispute');
    const other = neighbour(world, 3, { id: 3, eco: { ...newEconomy(world, [3]), food: 0 } });
    const game = { ...firstRoll(world, eco, other), pending: null };
    expect(rollNeighbourChoice(game, [tribe, other], world, 700, [1]).pending).toMatchObject({ id: 'famineRequest', tribe: 3 });
  });
});
