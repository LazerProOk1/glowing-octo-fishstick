import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { MONTH_DAYS } from '../../src/game/calendar';
import { canAfford, choiceDef, resolveChoice, rollChoice } from '../../src/game/choices';
import {
  GIFT_FOOD, GIFT_WOOD, TRADE_GIVE_FOOD, TRADE_GET_MATERIAL,
  applyContactChoice, attitudeWord, checkContacts, giveGift, nextQueuedContact, stepAttitude, trade,
} from '../../src/game/diplomacy';
import { authorityCap, newEconomy, type Economy } from '../../src/game/economy';
import { ownersArray } from '../../src/game/owners';
import { newScouts } from '../../src/game/scouts';
import type { Tribe } from '../../src/game/tribes';
import { EXPLORED, UNKNOWN, VISIBLE } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { stepDay } from '../../src/ui/sessionStep';

function graphWorld(edges: number[][]): World {
  const provinces: Province[] = edges.map((neighbors, id) => ({
    id, neighbors, biome: 'plains', isLand: true, water: null, center: { x: id, y: 0 },
    cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('diplo'), biomes: BASE_BIOMES, provinces } as World;
}

function makeTribe(world: World, id: number, provinces: number[], patch: Partial<Tribe> = {}): Tribe {
  return {
    id,
    name: `Племя ${id}`,
    colour: id - 2,
    eco: newEconomy(world, provinces),
    settlers: [],
    kin: false,
    parent: null,
    attitude: 0,
    met: false,
    lastGiftMonth: -99,
    lastTradeMonth: -99,
    ...patch,
  };
}

describe('contact and firstContact choice', () => {
  it('marks tribe met only when a province is VISIBLE, never for EXPLORED or UNKNOWN', () => {
    const world = graphWorld([[1], [0, 2], [1, 3], [2]]);
    const eco = newEconomy(world, [0]);
    const tribes = [makeTribe(world, 2, [3])];
    const hidden = new Uint8Array([VISIBLE, VISIBLE, EXPLORED, UNKNOWN]);
    const explored = new Uint8Array([VISIBLE, VISIBLE, EXPLORED, EXPLORED]);
    expect(checkContacts(eco, tribes, hidden, 5).tribes[0]!.met).toBe(false);
    expect(checkContacts(eco, tribes, explored, 6).tribes[0]!.met).toBe(false);

    const seen = new Uint8Array([VISIBLE, VISIBLE, EXPLORED, VISIBLE]);
    const met = checkContacts(eco, tribes, seen, 7);
    expect(met.tribes[0]!.met).toBe(true);
    expect(met.eco.events).toEqual([{ kind: 'metTribe', tick: 7, tribe: 2 }]);
    expect(met.eco.pending).toEqual({ id: 'firstContact', province: null, tick: 7, tribe: 2 });
    expect(met.eco.pendingContacts).toEqual([]);

    // Repeated checks do not re-trigger.
    const again = checkContacts(met.eco, met.tribes, seen, 8);
    expect(again.eco).toBe(met.eco);
    expect(again.tribes).toBe(met.tribes);
  });

  it('defers queued contact choices until next month while keeping one pending choice at a time', () => {
    const world = graphWorld([[1], [0], [3], [2], []]);
    const base = { ...newEconomy(world, [0]), pending: { id: 'drought' as const, province: null, tick: 1 } };
    const tribes = [makeTribe(world, 2, [2]), makeTribe(world, 3, [3])];
    const vis = new Uint8Array([VISIBLE, VISIBLE, VISIBLE, VISIBLE, UNKNOWN]);

    const res = checkContacts(base, tribes, vis, 10);
    expect(res.tribes.every((t) => t.met)).toBe(true);
    expect(res.eco.events).toEqual([
      { kind: 'metTribe', tick: 10, tribe: 2 },
      { kind: 'metTribe', tick: 10, tribe: 3 },
    ]);
    expect(res.eco.pending).toEqual({ id: 'drought', province: null, tick: 1 });
    expect(res.eco.pendingContacts).toEqual([2, 3]);

    // Resolving drought mid-month does not immediately pop the queue.
    const afterDrought = resolveChoice(res.eco, world, 1, 15) as Economy;
    expect(afterDrought.pending).toBeNull();
    expect(afterDrought.pendingContacts).toEqual([2, 3]);

    // Next month pops tribe 2, then the month after pops tribe 3.
    const month1 = nextQueuedContact(afterDrought, 31);
    expect(month1.pending).toEqual({ id: 'firstContact', province: null, tick: 31, tribe: 2 });
    expect(month1.pendingContacts).toEqual([3]);
    // Still pending -> stays 3 in queue.
    expect(nextQueuedContact(month1, 61)).toBe(month1);
    const resolved2 = resolveChoice(month1, world, 1, 35) as Economy;
    const month2 = nextQueuedContact(resolved2, 61);
    expect(month2.pending).toEqual({ id: 'firstContact', province: null, tick: 61, tribe: 3 });
    expect(month2.pendingContacts).toEqual([]);
  });

  it('flushes deferred firstContact on monthly stepDay instead of rolling a random choice', () => {
    const world = graphWorld([[1], [0, 2], [1, 3], [2, 4], [3]]);
    let eco = newEconomy(world, [0]);
    const vis = new Uint8Array([VISIBLE, VISIBLE, VISIBLE, VISIBLE, UNKNOWN]);
    const tribes = [makeTribe(world, 2, [3])];
    eco = { ...eco, pending: { id: 'strangers', province: 0, tick: 1 } };
    const contacted = checkContacts(eco, tribes, vis, 5);
    const resolved = resolveChoice(contacted.eco, world, 2, 10) as Economy;
    expect(resolved.pendingContacts).toEqual([2]);

    const day31 = stepDay(
      { eco: resolved, vis, scouts: newScouts(), settlers: [], tribes: contacted.tribes },
      world, MONTH_DAYS[0]!,
    );
    expect(day31.eco.pending).toEqual({ id: 'firstContact', province: null, tick: 31, tribe: 2 });
    expect(day31.eco.pendingContacts).toEqual([]);
  });

  it('resolves all three firstContact options and checks >= 5 provinces requirement', () => {
    const world = graphWorld([[1], [0], [3], [2], [], [], []]);
    const smallEco: Economy = {
      ...newEconomy(world, [0, 1, 2, 3]),
      food: 10_000,
      authority: 1_000,
      pending: { id: 'firstContact', province: null, tick: 10, tribe: 2 },
    };
    const fiveEco: Economy = {
      ...newEconomy(world, [0, 1, 2, 3, 4]),
      food: 10_000,
      authority: 1_000,
      pending: { id: 'firstContact', province: null, tick: 10, tribe: 2 },
    };
    const options = choiceDef('firstContact').options;
    expect(canAfford(smallEco, null, options[2]!)).toBe(false);
    expect(canAfford(fiveEco, null, options[2]!)).toBe(true);
    expect(resolveChoice(smallEco, world, 2, 11)).toBe('cannotAfford');
    expect(resolveChoice({ ...smallEco, food: 3999 }, world, 0, 11)).toBe('cannotAfford');

    const tribes = [makeTribe(world, 2, [5], { met: true, attitude: 0 })];

    // Gifts: -40 food, +25 attitude
    const gifted = resolveChoice(smallEco, world, 0, 11) as Economy;
    expect(gifted.food).toBe(6_000);
    expect(gifted.lastChoiceMonth).toEqual({});
    expect(applyContactChoice(tribes, smallEco.pending!, 0)[0]!.attitude).toBe(25);

    // Wary: +2 authority, 0 attitude
    const wary = resolveChoice(smallEco, world, 1, 11) as Economy;
    expect(wary.authority).toBe(1_200);
    expect(applyContactChoice(tribes, smallEco.pending!, 1)[0]!.attitude).toBe(0);

    // Show strength: +6 authority, -20 attitude
    const strong = resolveChoice(fiveEco, world, 2, 11) as Economy;
    expect(strong.authority).toBe(1_600);
    expect(applyContactChoice(tribes, fiveEco.pending!, 2)[0]!.attitude).toBe(-20);

    // rollChoice never picks firstContact randomly.
    for (let m = 0; m < 100; m++) {
      const rolled = rollChoice({ ...fiveEco, pending: null, monthsRun: m }, { world, tick: m, scouts: 0 });
      expect(rolled.pending?.id).not.toBe('firstContact');
    }
  });
});

describe('attitude', () => {
  it('maps attitude numbers to words at exact thresholds', () => {
    expect(attitudeWord(-100)).toBe('hostile');
    expect(attitudeWord(-50)).toBe('hostile');
    expect(attitudeWord(-49)).toBe('wary');
    expect(attitudeWord(-10)).toBe('wary');
    expect(attitudeWord(-9)).toBe('calm');
    expect(attitudeWord(0)).toBe('calm');
    expect(attitudeWord(29)).toBe('calm');
    expect(attitudeWord(30)).toBe('friendly');
    expect(attitudeWord(100)).toBe('friendly');
  });

  it('applies border friction up to -3/month, drifts 1 toward 0 without borders, and clamps -100..100', () => {
    // 0 borders 2; 0,1,2,3 border 4; 5 is isolated from 0..3.
    const world = graphWorld([
      [4, 2], // 0 (player)
      [4],    // 1 (player)
      [4, 0], // 2 (player)
      [4],    // 3 (player)
      [0, 1, 2, 3], // 4 (tribe 2: 4 shared border pairs!)
      [],     // 5 (tribe 3: no border, attitude +10)
      [],     // 6 (tribe 4: no border, attitude -10)
      [8],    // 7 (player)
      [7],    // 8 (tribe 5: 1 shared border pair, clamped at -100)
    ]);
    const eco = newEconomy(world, [0, 1, 2, 3, 7]);
    const vis = new Uint8Array(world.provinces.length);
    const tribes = [
      makeTribe(world, 2, [4], { attitude: 10 }),
      makeTribe(world, 3, [5], { attitude: 10 }),
      makeTribe(world, 4, [6], { attitude: -10 }),
      makeTribe(world, 5, [8], { attitude: -100 }),
      makeTribe(world, 6, [], { attitude: 0 }),
    ];
    const owners = ownersArray({ eco, tribes, vis });
    const next = stepAttitude(tribes, world, eco, owners);
    expect(next.map((t) => t.attitude)).toEqual([7, 9, -9, -100, 0]);
  });
});

describe('gifts and trade', () => {
  it('handles giveGift for food and wood, cooldowns, and all errors', () => {
    const world = graphWorld([[1], [0], [3], [2]]);
    const eco = newEconomy(world, [0]);
    const unmet = makeTribe(world, 2, [2], { met: false });
    const met = makeTribe(world, 2, [2], { met: true, attitude: 0 });

    expect(giveGift({ eco, tribes: [unmet], tick: 5 }, 2, 'food')).toBe('notMet');
    expect(giveGift({ eco, tribes: [met], tick: 5 }, 99, 'food')).toBe('notMet');
    expect(giveGift({ eco: { ...eco, food: GIFT_FOOD - 1 }, tribes: [met], tick: 5 }, 2, 'food')).toBe('noFood');
    expect(giveGift({ eco: { ...eco, wood: GIFT_WOOD - 1 }, tribes: [met], tick: 5 }, 2, 'wood')).toBe('noWood');

    const resFood = giveGift({ eco: { ...eco, monthsRun: 4 }, tribes: [met], tick: 120 }, 2, 'food');
    expect(typeof resFood).not.toBe('string');
    if (typeof resFood === 'string') throw new Error(resFood);
    expect(resFood.eco.food).toBe(eco.food - GIFT_FOOD);
    expect(resFood.eco.authority).toBe(Math.min(authorityCap(eco), eco.authority + 100));
    expect(resFood.eco.events.at(-1)).toEqual({ kind: 'giftGiven', tick: 120, tribe: 2, resource: 'food' });
    expect(resFood.tribes[0]!.attitude).toBe(10);
    expect(resFood.tribes[0]!.lastGiftMonth).toBe(4);

    // Cooldown: 3 months
    expect(giveGift({ ...resFood, eco: { ...resFood.eco, monthsRun: 6 } }, 2, 'wood')).toBe('tooSoon');
    const resWood = giveGift({ ...resFood, eco: { ...resFood.eco, monthsRun: 7 } }, 2, 'wood');
    expect(typeof resWood).not.toBe('string');
    if (typeof resWood === 'string') throw new Error(resWood);
    expect(resWood.eco.wood).toBe(eco.wood - GIFT_WOOD);
    expect(resWood.eco.authority).toBe(resFood.eco.authority);
    expect(resWood.tribes[0]!.attitude).toBe(16);
    expect(resWood.eco.events.at(-1)).toEqual({ kind: 'giftGiven', tick: 120, tribe: 2, resource: 'wood' });
  });

  it('handles trade for stone and wood, moves stock both ways, checks cooldown and errors', () => {
    const world = graphWorld([[1], [0], [3], [2]]);
    const eco = newEconomy(world, [0]);
    const richEco: Economy = { ...newEconomy(world, [2]), food: 10_000, wood: 5_000, stone: 4_000 };
    const unmet = makeTribe(world, 2, [2], { met: false, attitude: 30, eco: richEco });
    const wary = makeTribe(world, 2, [2], { met: true, attitude: 19, eco: richEco });
    const friendly = makeTribe(world, 2, [2], { met: true, attitude: 20, eco: richEco });

    expect(trade({ eco, tribes: [unmet], tick: 5 }, 2, 'food', 'stone')).toBe('notMet');
    expect(trade({ eco, tribes: [wary], tick: 5 }, 2, 'food', 'stone')).toBe('notFriendly');
    expect(trade({ eco: { ...eco, food: TRADE_GIVE_FOOD - 1 }, tribes: [friendly], tick: 5 }, 2, 'food', 'stone')).toBe('noFood');
    expect(trade({
      eco, tribes: [{ ...friendly, eco: { ...richEco, stone: TRADE_GET_MATERIAL - 1 } }], tick: 5,
    }, 2, 'food', 'stone')).toBe('theyLack');

    const res1 = trade({ eco: { ...eco, monthsRun: 2 }, tribes: [friendly], tick: 61 }, 2, 'food', 'stone');
    expect(typeof res1).not.toBe('string');
    if (typeof res1 === 'string') throw new Error(res1);
    expect(res1.eco.food).toBe(eco.food - TRADE_GIVE_FOOD);
    expect(res1.eco.stone).toBe(TRADE_GET_MATERIAL);
    expect(res1.tribes[0]!.eco.food).toBe(richEco.food + TRADE_GIVE_FOOD);
    expect(res1.tribes[0]!.eco.stone).toBe(richEco.stone - TRADE_GET_MATERIAL);
    expect(res1.tribes[0]!.attitude).toBe(23);
    expect(res1.tribes[0]!.lastTradeMonth).toBe(2);
    expect(res1.eco.events.at(-1)).toEqual({ kind: 'tradeDone', tick: 61, tribe: 2, give: 'food', get: 'stone' });

    // Cooldown: 6 months
    expect(trade({ ...res1, eco: { ...res1.eco, monthsRun: 7 } }, 2, 'food', 'wood')).toBe('tooSoon');
    const res2 = trade({ ...res1, eco: { ...res1.eco, monthsRun: 8 } }, 2, 'food', 'wood');
    expect(typeof res2).not.toBe('string');
    if (typeof res2 === 'string') throw new Error(res2);
    expect(res2.eco.wood).toBe(eco.wood + TRADE_GET_MATERIAL);
    expect(res2.tribes[0]!.eco.wood).toBe(richEco.wood - TRADE_GET_MATERIAL);
    expect(res2.tribes[0]!.attitude).toBe(26);
    expect(res2.eco.events.at(-1)).toEqual({ kind: 'tradeDone', tick: 61, tribe: 2, give: 'food', get: 'wood' });
  });
});
