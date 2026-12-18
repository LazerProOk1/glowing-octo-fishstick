import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { MONTH_DAYS } from '../../src/game/calendar';
import { canAfford, choiceDef, resolveChoice, rollChoice } from '../../src/game/choices';
import {
  GIFT_FOOD, GIFT_WOOD, TRADE_GIVE_FOOD, TRADE_GET_MATERIAL,
  applyContactChoice, attitudeWord, checkContacts, giveGift, nextQueuedContact, stepAttitude, trade, tradeError, tradeMaterialGain,
} from '../../src/game/diplomacy';
import { authorityCap, materialCap, newEconomy, type Economy } from '../../src/game/economy';
import { ownersArray } from '../../src/game/owners';
import { newScouts } from '../../src/game/scouts';
import { changeAttitude, type Tribe } from '../../src/game/tribes';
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
    const tribes = [makeTribe(world, 2, [2, 3])];
    const hidden = new Uint8Array([VISIBLE, VISIBLE, EXPLORED, UNKNOWN]);
    const explored = new Uint8Array([VISIBLE, VISIBLE, EXPLORED, EXPLORED]);
    expect(checkContacts(eco, tribes, hidden, 5).tribes[0]!.met).toBe(false);
    expect(checkContacts(eco, tribes, explored, 6).tribes[0]!.met).toBe(false);

    const seen = new Uint8Array([VISIBLE, VISIBLE, UNKNOWN, VISIBLE]);
    const met = checkContacts(eco, tribes, seen, 7);
    expect(met.tribes[0]!.met).toBe(true);
    expect(met.eco.events).toEqual([{ kind: 'metTribe', tick: 7, tribe: 2 }]);
    expect(met.eco.pending).toEqual({ id: 'firstContact', province: null, tick: 7, tribe: 2 });
    expect(met.eco.pendingContacts).toEqual([]);
    expect(met.vis).toEqual(new Uint8Array([VISIBLE, VISIBLE, EXPLORED, VISIBLE]));
    expect(seen[2]).toBe(UNKNOWN);

    // Repeated checks do not re-trigger.
    const again = checkContacts(met.eco, met.tribes, met.vis, 8);
    expect(again.eco).toBe(met.eco);
    expect(again.tribes).toBe(met.tribes);
    expect(again.vis).toBe(met.vis);
  });

  it('reveals only new settlements of already met tribes next to known land, without chaining', () => {
    const world = graphWorld([[1], [0, 2], [1, 3, 4, 5], [2, 6], [2], [2], [3]]);
    const eco = newEconomy(world, [0]);
    const before = [makeTribe(world, 2, [2, 4], { met: true }), makeTribe(world, 3, [])];
    const tribes = [makeTribe(world, 2, [2, 4, 3, 6], { met: true }), makeTribe(world, 3, [5])];
    const vis = new Uint8Array([VISIBLE, VISIBLE, EXPLORED, UNKNOWN, UNKNOWN, UNKNOWN, UNKNOWN]);
    const result = checkContacts(eco, tribes, vis, 10, world, before);
    expect(result.vis).toEqual(new Uint8Array([VISIBLE, VISIBLE, EXPLORED, EXPLORED, UNKNOWN, UNKNOWN, UNKNOWN]));
    expect(result.eco).toBe(eco);
    expect(result.tribes[1]!.met).toBe(false);
  });

  it('keeps new contacts visible but queues their decisions during the shared quiet period', () => {
    const world = graphWorld([[1], [0, 2], [1]]);
    const eco = { ...newEconomy(world, [0]), monthsRun: 10, lastChoiceMonth: { drought: 8 } };
    const tribes = [makeTribe(world, 2, [1])];
    const met = checkContacts(eco, tribes, new Uint8Array([VISIBLE, VISIBLE, UNKNOWN]), 300);
    expect(met.tribes[0]?.met).toBe(true);
    expect(met.eco.pending).toBeNull();
    expect(met.eco.pendingContacts).toEqual([2]);
    expect(nextQueuedContact({ ...met.eco, monthsRun: 13 }, 400).pending).toBeNull();
    const ready = nextQueuedContact({ ...met.eco, monthsRun: 14 }, 430);
    expect(ready.pending).toMatchObject({ id: 'firstContact', tribe: 2 });
    const decided = resolveChoice(ready, world, 1, 430);
    if (typeof decided === 'string') throw Error(decided);
    expect(decided.lastChoiceMonth.firstContact).toBe(14);
  });

  it('defers queued contact choices for six months while keeping one pending choice at a time', () => {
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

    // The queue is preserved for five full months. Each decision starts a new quiet period.
    for (let month = 1; month < 6; month++) {
      const waiting = { ...afterDrought, monthsRun: month };
      expect(nextQueuedContact(waiting, month * 30)).toBe(waiting);
    }
    const month6 = nextQueuedContact({ ...afterDrought, monthsRun: 6 }, 184);
    expect(month6.pending).toEqual({ id: 'firstContact', province: null, tick: 184, tribe: 2 });
    expect(month6.pendingContacts).toEqual([3]);
    expect(nextQueuedContact(month6, 215)).toBe(month6);
    const resolved2 = resolveChoice(month6, world, 1, 185) as Economy;
    const waiting = { ...resolved2, monthsRun: 11 };
    expect(nextQueuedContact(waiting, 337)).toBe(waiting);
    const month12 = nextQueuedContact({ ...resolved2, monthsRun: 12 }, 365);
    expect(month12.pending).toEqual({ id: 'firstContact', province: null, tick: 365, tribe: 3 });
    expect(month12.pendingContacts).toEqual([]);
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
    expect(day31.eco.pending).toBeNull();
    expect(day31.eco.pendingContacts).toEqual([2]);
    const day184 = stepDay({ ...day31, eco: { ...day31.eco, monthsRun: 5 } }, world, 184);
    expect(day184.eco.monthsRun).toBe(6);
    expect(day184.eco.pending).toEqual({ id: 'firstContact', province: null, tick: 184, tribe: 2 });
    expect(day184.eco.pendingContacts).toEqual([]);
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
    expect(gifted.lastChoiceMonth).toEqual({ firstContact: 0 });
    expect(applyContactChoice(tribes, smallEco.pending!, 0)[0]!.attitude).toBe(25);

    // Wary: +2 authority, 0 attitude
    const wary = resolveChoice(smallEco, world, 1, 11) as Economy;
    expect(wary.authority).toBe(1_200);
    expect(applyContactChoice(tribes, smallEco.pending!, 1)[0]!.attitude).toBe(0);

    // Show strength: +6 authority, -20 attitude
    const strong = resolveChoice(fiveEco, world, 2, 11) as Economy;
    expect(strong.authority).toBe(1_600);
    expect(applyContactChoice(tribes, fiveEco.pending!, 2)[0]).toMatchObject({ attitude: -20, grudge: 15 });
    expect(applyContactChoice(tribes, fiveEco.pending!, 2, 4)[0]?.memory)
      .toEqual([{ reason: 'showStrength', value: -20, month: 4 }]);
    expect(applyContactChoice(tribes, { ...smallEco.pending!, tick: 31 }, 0)[0]?.memory)
      .toEqual([{ reason: 'contact', value: 25, month: 1 }]);
    expect(applyContactChoice(tribes, smallEco.pending!, 1)[0]?.memory).toBeUndefined();

    // rollChoice never picks firstContact randomly.
    for (let m = 0; m < 100; m++) {
      const rolled = rollChoice({ ...fiveEco, pending: null, monthsRun: m }, { world, tick: m, scouts: 0 });
      expect(rolled.pending?.id).not.toBe('firstContact');
    }
  });

  it('passes later neighbour choices to the neighbour resolver', () => {
    const world = graphWorld([[1], [0]]);
    const tribes = [makeTribe(world, 2, [1], { met: true, attitude: 30, grudge: 5 })];
    const pending = { id: 'marriage', province: null, tick: 10, tribe: 2, month: 0 } as const;
    expect(applyContactChoice(tribes, pending, 0)[0]).toMatchObject({
      kin: true, attitude: 55, grudge: 0, memory: [{ reason: 'marriage', value: 25, month: 0 }],
    });
    expect(applyContactChoice(tribes, pending, 2)).toBe(tribes);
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
    expect(next.map((t) => t.memory)).toEqual([
      [{ reason: 'borderFriction', value: -3, month: 0 }], undefined, undefined, undefined, undefined,
    ]);
  });

  it('keeps the latest twelve actual changes without mutating previous history', () => {
    const world = graphWorld([[]]);
    const before = makeTribe(world, 2, [0], { attitude: 98 });
    let after = changeAttitude(before, 10, 'pact', 0);
    expect(after.memory).toEqual([{ reason: 'pact', value: 2, month: 0 }]);
    expect(changeAttitude(after, 10, 'gift', 1)).toBe(after);
    const previous = after;
    for (let month = 1; month <= 13; month++) after = changeAttitude(after, -1, 'tribute', month);
    expect(after.memory?.map(({ month }) => month)).toEqual(Array.from({ length: 12 }, (_, i) => i + 2));
    expect(previous.memory).toEqual([{ reason: 'pact', value: 2, month: 0 }]);
    expect(before.memory).toBeUndefined();
  });

  it('drifts toward minus grudge and reduces grudge every sixth month', () => {
    const world = graphWorld([[5], [], [], [], [], [0]]);
    const eco = { ...newEconomy(world, [0]), monthsRun: 5 };
    const tribes = [
      makeTribe(world, 2, [1], { attitude: 0, grudge: 15 }),
      makeTribe(world, 3, [2], { attitude: -16, grudge: 15 }),
      makeTribe(world, 4, [3], { attitude: -15, grudge: 15 }),
      makeTribe(world, 5, [4], { attitude: 0, grudge: 0 }),
      makeTribe(world, 6, [5], { attitude: -15, grudge: 15 }),
    ];
    const owners = ownersArray({ eco, tribes, vis: new Uint8Array(world.provinces.length) });
    const next = stepAttitude(tribes, world, eco, owners);
    expect(next.map((t) => t.attitude)).toEqual([-1, -15, -15, 0, -16]);
    expect(next.map((t) => t.grudge)).toEqual([15, 15, 15, 0, 15]);
    const sixth = stepAttitude(next, world, { ...eco, monthsRun: 6 }, owners);
    expect(sixth.map((t) => t.attitude)).toEqual([-2, -14, -14, 0, -17]);
    expect(sixth.map((t) => t.grudge)).toEqual([14, 14, 14, 0, 14]);
  });
});

describe('gifts and trade', () => {
  it('previews exactly what fits in storage without changing the existing exchange price', () => {
    const world = graphWorld([[1], [0]]);
    const buyer = newEconomy(world, [0]);
    const eco = { ...buyer, food: TRADE_GIVE_FOOD, stone: materialCap(buyer) - 125 };
    const partner = makeTribe(world, 2, [1], { met: true, attitude: 20 });
    partner.eco.stone = TRADE_GET_MATERIAL;
    expect(tradeMaterialGain(eco, partner, 'stone')).toBe(125);
    expect(trade({ eco, tribes: [partner] }, 2, 'food', 'stone')).toMatchObject({
      eco: { food: 0, stone: materialCap(buyer) },
      tribes: [{ eco: { stone: 0 } }],
    });
  });

  it('rejects a purchase at full storage without spending food or starting cooldown', () => {
    const world = graphWorld([[1], [0]]);
    const buyer = newEconomy(world, [0]);
    const eco = { ...buyer, food: TRADE_GIVE_FOOD, stone: materialCap(buyer) };
    const partner = makeTribe(world, 2, [1], { met: true, attitude: 20 });
    partner.eco.stone = TRADE_GET_MATERIAL;
    const state = { eco, tribes: [partner] };
    const before = structuredClone(state);
    expect(tradeError(state, 2, 'food', 'stone')).toBe('noStorage');
    expect(trade(state, 2, 'food', 'stone')).toBe('noStorage');
    expect(state).toEqual(before);
  });

  it('handles giveGift for food and wood, cooldowns, and all errors', () => {
    const world = graphWorld([[1], [0], [3], [2]]);
    const eco = newEconomy(world, [0]);
    const unmet = makeTribe(world, 2, [2], { met: false });
    const met = makeTribe(world, 2, [2], { met: true, attitude: 0, grudge: 3 });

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
    expect(resFood.tribes[0]!.grudge).toBe(1);
    expect(resFood.tribes[0]!.lastGiftMonth).toBe(4);

    // Cooldown: 2 months
    expect(giveGift({ ...resFood, eco: { ...resFood.eco, monthsRun: 5 } }, 2, 'wood')).toBe('tooSoon');
    const resWood = giveGift({ ...resFood, eco: { ...resFood.eco, monthsRun: 6 } }, 2, 'wood');
    expect(typeof resWood).not.toBe('string');
    if (typeof resWood === 'string') throw new Error(resWood);
    expect(resWood.eco.wood).toBe(eco.wood - GIFT_WOOD);
    expect(resWood.eco.authority).toBe(resFood.eco.authority);
    expect(resWood.tribes[0]!.attitude).toBe(16);
    expect(resWood.tribes[0]!.grudge).toBe(0);
    expect(resWood.tribes[0]!.memory).toEqual([
      { reason: 'gift', value: 10, month: 4 }, { reason: 'gift', value: 6, month: 6 },
    ]);
    expect(resWood.eco.events.at(-1)).toEqual({ kind: 'giftGiven', tick: 120, tribe: 2, resource: 'wood' });
  });

  it('handles trade for stone and wood, moves stock both ways, checks cooldown and errors', () => {
    const world = graphWorld([[1], [0], [3], [2]]);
    const eco = { ...newEconomy(world, [0]), stone: 2_250 };
    const richEco: Economy = { ...newEconomy(world, [2]), food: 10_000, wood: 5_000, stone: 4_500 };
    const unmet = makeTribe(world, 2, [2], { met: false, attitude: 30, eco: richEco });
    const wary = makeTribe(world, 2, [2], { met: true, attitude: 9, eco: richEco });
    const friendly = makeTribe(world, 2, [2], { met: true, attitude: 10, eco: richEco });

    expect(trade({ eco, tribes: [unmet], tick: 5 }, 2, 'food', 'stone')).toBe('notMet');
    expect(trade({ eco, tribes: [wary], tick: 5 }, 2, 'food', 'stone')).toBe('notFriendly');
    expect(trade({ eco: { ...eco, food: TRADE_GIVE_FOOD - 1 }, tribes: [friendly], tick: 5 }, 2, 'food', 'stone')).toBe('noFood');
    expect(trade({
      eco, tribes: [{ ...friendly, eco: { ...richEco, stone: TRADE_GET_MATERIAL - 1 } }], tick: 5,
    }, 2, 'food', 'stone')).toBe('theyLack');
    expect(trade({
      eco: { ...eco, stone: 2_000 }, tribes: [{ ...friendly, eco: { ...richEco, stone: 4_499 } }],
    }, 2, 'food', 'stone')).toBe('theyLack');

    const res1 = trade({ eco: { ...eco, monthsRun: 2 }, tribes: [friendly], tick: 61 }, 2, 'food', 'stone');
    expect(typeof res1).not.toBe('string');
    if (typeof res1 === 'string') throw new Error(res1);
    expect(res1.eco.food).toBe(eco.food - TRADE_GIVE_FOOD);
    expect(res1.eco.stone).toBe(eco.stone + 4_500);
    expect(res1.tribes[0]!.eco.food).toBe(richEco.food + TRADE_GIVE_FOOD);
    expect(res1.tribes[0]!.eco.stone).toBe(0);
    expect(res1.tribes[0]!.attitude).toBe(13);
    expect(res1.tribes[0]!.lastTradeMonth).toBe(2);
    expect(res1.eco.events.at(-1)).toEqual({ kind: 'tradeDone', tick: 61, tribe: 2, give: 'food', get: 'stone' });

    // Cooldown: 3 months
    expect(trade({ ...res1, eco: { ...res1.eco, monthsRun: 4 } }, 2, 'food', 'wood')).toBe('tooSoon');
    const res2 = trade({ ...res1, eco: { ...res1.eco, monthsRun: 5 } }, 2, 'food', 'wood');
    expect(typeof res2).not.toBe('string');
    if (typeof res2 === 'string') throw new Error(res2);
    expect(res2.eco.wood).toBe(eco.wood + TRADE_GET_MATERIAL);
    expect(res2.tribes[0]!.eco.wood).toBe(richEco.wood - TRADE_GET_MATERIAL);
    expect(res2.tribes[0]!.attitude).toBe(16);
    expect(res2.eco.events.at(-1)).toEqual({ kind: 'tradeDone', tick: 61, tribe: 2, give: 'food', get: 'wood' });
    expect(res2.tribes[0]!.memory).toEqual([
      { reason: 'trade', value: 3, month: 2 }, { reason: 'trade', value: 3, month: 5 },
    ]);
  });
});
