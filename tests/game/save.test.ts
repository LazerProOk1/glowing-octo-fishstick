import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { disbandArmy, recruitArmy, type Army } from '../../src/game/armies';
import { stepMusters } from '../../src/game/recruitment';
import { newEconomy, stepEconomy } from '../../src/game/economy';
import { stepReturningWarriors } from '../../src/game/occupation';
import {
  decodeBase64, encodeBase64, parseGame, SAVE_VERSION, serializeGame, validSaveNeighboursForWorld, validTribesForWorld, type GameSnapshot,
} from '../../src/game/save';
import { newStats } from '../../src/game/stats';
import { hireScout, newScouts, orderScout, stepScouts } from '../../src/game/scouts';
import { sendSettlers, settlerDays } from '../../src/game/settlers';
import { startVisibility, updateVisibility } from '../../src/game/visibility';
import { createRng } from '../../src/sim/rng';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { stepDay } from '../../src/ui/sessionStep';
import { isKnownTribeLand, restoreTribes } from '../../src/ui/tribeSession';

function line(count: number): World {
  const provinces: Province[] = Array.from({ length: count }, (_, id) => ({
    id, neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < count), biome: 'plains', isLand: true,
    water: null, center: { x: id, y: 0 }, cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
}

function played(): GameSnapshot {
  const world = line(8);
  let eco = newEconomy(world, [0, 1]);
  let vis = startVisibility(world, [0, 1]);
  let scouts = newScouts();
  const hired = hireScout(eco, scouts, 0, 0);
  if (typeof hired === 'string') throw new Error(hired);
  eco = hired.eco;
  scouts = orderScout(hired.scouts, world, 1, 5) ?? hired.scouts;
  const sent = sendSettlers(eco, world, vis, [], 1, 2, 0);
  if (typeof sent === 'string') throw new Error(sent);
  eco = sent.eco;
  for (let tick = 1; tick <= 90; tick++) {
    eco = stepEconomy(eco, world, tick);
    const stepped = stepScouts(scouts, world, vis, tick);
    scouts = stepped.scouts;
    vis = updateVisibility(world, vis, eco.provinces.map(({ id }) => id), stepped.scouts.list.map(({ province }) => province));
  }
  eco = { ...eco, pending: { id: 'drought', province: null, tick: 90 } };
  const tribe = {
    id: 2, name: 'Сувеки', colour: 0, eco: newEconomy(world, [6, 7]), kin: false, parent: null,
    attitude: 15, met: true, lastGiftMonth: 1, lastTradeMonth: -99, grudge: 0,
    relation: 'peace' as const, wars: [], allies: [], memory: [], warEnds: {},
    settlers: [{ home: 7, province: 6, next: 5, target: 5, path: [], progress: 1 }],
  };
  return { worldKey: '#seed=1', clock: { tick: 90, speed: 3 }, eco, vis, scouts, settlers: sent.groups, tribes: [tribe] };
}

function legacyPayload({ worldKey, clock, eco, vis, scouts, settlers }: GameSnapshot) {
  return { worldKey, clock, eco, vis: encodeBase64(vis), scouts, settlers };
}

describe('save round trip', () => {
  it('parses back exactly what was serialized', () => {
    const state = played();
    const save = parseGame(serializeGame(state));
    expect(save).not.toBeNull();
    expect(save?.version).toBe(SAVE_VERSION);
    expect(save?.eco).toEqual(state.eco);
    expect(save?.scouts).toEqual(state.scouts);
    expect(save?.settlers).toEqual(state.settlers);
    expect(save?.tribes).toEqual(state.tribes);
    expect(save?.clock).toEqual(state.clock);
    expect(save?.worldKey).toBe(state.worldKey);
    expect(decodeBase64(save?.vis ?? '')).toEqual(state.vis);
    expect(state.eco.pending).not.toBeNull();
    expect(state.settlers).toHaveLength(1);
  });

  it('handles a save without settlers', () => {
    const state = { ...played(), settlers: [] };
    expect(parseGame(serializeGame(state))?.settlers).toEqual([]);
  });

  it('preserves gathering progress and lets the last disbanded army return after saving', () => {
    const state = played();
    const world = line(8);
    const eco = { ...newEconomy(world, [0]), wood: 10_000 };
    const setup = { ...state, world, eco, armies: [] as Army[], battles: [], settlers: [] };
    const recruited = recruitArmy(setup, 0, 20);
    if (typeof recruited === 'string') throw new Error(recruited);
    const first = stepMusters(recruited.eco, 1, recruited);
    const gathering = parseGame(serializeGame({ ...state, settlers: [], ...first }))!;
    expect(validSaveNeighboursForWorld(gathering, world)).toBe(true);
    expect(gathering.eco.musterOrders).toEqual(first.eco.musterOrders);
    expect(gathering.armies).toEqual([]);
    let resumedMuster = { eco: gathering.eco, armies: gathering.armies };
    let uninterrupted = first;
    for (let day = 0; day < 60; day++) {
      resumedMuster = stepMusters(resumedMuster.eco, 1, { ...recruited, ...resumedMuster });
      uninterrupted = stepMusters(uninterrupted.eco, 1, { ...recruited, ...uninterrupted });
    }
    expect(resumedMuster).toEqual(uninterrupted);
    expect(resumedMuster.armies[0]?.warriors).toBe(20);
    const disbanded = disbandArmy({ ...recruited, ...resumedMuster, armies: [{ ...resumedMuster.armies[0]!, warriors: 19 }] }, 1);
    if (typeof disbanded === 'string') throw new Error(disbanded);
    const returning = parseGame(serializeGame({ ...state, settlers: [], armies: disbanded.armies, eco: stepReturningWarriors(disbanded.eco) }))!;
    expect(validSaveNeighboursForWorld(returning, world)).toBe(true);
    expect(returning.armies).toEqual([]);
    expect(returning.eco.returningWarriors).toEqual([{ province: 0, warriors: 19, daysLeft: 19 }]);
    let resumed = returning.eco;
    for (let i = 0; i < 18; i++) resumed = stepReturningWarriors(resumed);
    expect(resumed.provinces[0]?.pop).toBe(returning.eco.provinces[0]?.pop);
    const arrived = stepReturningWarriors(resumed);
    expect(arrived.returningWarriors).toEqual([]);
    expect(arrived.provinces[0]?.pop).toBe(returning.eco.provinces[0]!.pop + 19);
  });

  it('keeps new and legacy first-contact journal entries', () => {
    const state = played();
    const events = [
      { kind: 'choiceMade', choice: 'firstContact', tick: 30, option: 1 },
      { kind: 'choiceMade', choice: 'firstContact', tick: 45, option: 0, tribe: 2 },
      { kind: 'choiceMade', choice: 'firstContact', tick: 60, option: 0, tribe: 2, tribeName: 'Сувеки' },
    ] satisfies typeof state.eco.events;
    expect(parseGame(serializeGame({ ...state, eco: { ...state.eco, events } }))?.eco.events).toEqual(events);
  });

  it('keeps optional scout exhaustion and rejects non-boolean values', () => {
    const state = played();
    const scout = state.scouts.list[0]!;
    for (const exhausted of [undefined, true, false, 'true', 1, null]) {
      const scouts = { ...state.scouts, list: [{ ...scout, exhausted }] };
      const parsed = parseGame(JSON.stringify({ ...JSON.parse(serializeGame(state)) as object, scouts }));
      if (exhausted === undefined || typeof exhausted === 'boolean') {
        expect(parsed?.scouts.list[0]?.exhausted).toBe(exhausted);
        expect(parsed?.scouts.list[0]?.id).toBe(scout.id);
      } else expect(parsed).toBeNull();
    }
  });

  it('serializes the defaults when optional economy fields are absent', () => {
    const state = played();
    expect(parseGame(serializeGame({
      ...state,
      eco: { ...state.eco, unrest: undefined, unrestMonths: undefined, lastFeastMonth: undefined, pendingContacts: undefined },
    }))?.eco).toMatchObject({ unrest: false, unrestMonths: 0, lastFeastMonth: -12, pendingContacts: [] });
  });

  it('still preserves unrest, feast cooldown, signed migration and a shrine in v8', () => {
    const state = played();
    state.eco = {
      ...state.eco, unrest: true, unrestMonths: 7, lastFeastMonth: 1,
      pending: { id: 'firstContact', province: null, tick: 90, tribe: 2 },
      pendingContacts: [2],
      provinces: state.eco.provinces.map((province, i) => ({
        ...province, moved: i === 0 ? -2 : 2,
        slots: i === 0 ? [{ building: 'shrine', monthsLeft: 1 }, ...province.slots.slice(1)] : province.slots,
      })),
      events: [...state.eco.events, { kind: 'unrestStarts', tick: 90 }],
    };
    state.tribes = [
      ...state.tribes,
      {
        id: 3, name: null, origin: 4, colour: 1, eco: newEconomy(line(8), [4]),
        settlers: [], kin: true, parent: 1, attitude: 30, met: true, lastGiftMonth: -99, lastTradeMonth: 2, grudge: 0,
        relation: 'peace', wars: [], allies: [], memory: [], warEnds: {},
      },
    ];
    const saved = parseGame(serializeGame(state));
    expect(saved?.version).toBe(SAVE_VERSION);
    expect(saved?.eco).toEqual(state.eco);
    expect(saved?.tribes).toEqual(state.tribes);
  });

  it('migrates a v5 save with default unrestMonths, pendingContacts and lastTradeMonth', () => {
    const state = played();
    const raw = JSON.parse(serializeGame(state)) as Record<string, unknown>;
    raw.version = 5;
    const rawEco = raw.eco as Record<string, unknown>;
    delete rawEco.unrestMonths;
    delete rawEco.pendingContacts;
    const rawTribe = (raw.tribes as Record<string, unknown>[])[0]!;
    delete rawTribe.lastTradeMonth;
    delete rawTribe.grudge;
    delete (rawTribe.eco as Record<string, unknown>).unrestMonths;
    delete (rawTribe.eco as Record<string, unknown>).pendingContacts;
    const parsed = parseGame(JSON.stringify(raw));
    expect(parsed?.version).toBe(SAVE_VERSION);
    expect(parsed?.eco).toEqual(state.eco);
    expect(parsed?.tribes).toEqual(state.tribes);
  });

  it.each([6, 7])('defaults missing grudge and relations in a v%i save', (version) => {
    const state = played();
    const tribes = state.tribes.map((tribe) => ({
      ...tribe, grudge: undefined, relation: undefined, wars: undefined, allies: undefined, memory: undefined, warEnds: undefined,
    }));
    const raw = { ...legacyPayload(state), version, tribes };
    const parsed = parseGame(JSON.stringify(raw));
    expect(parsed?.version).toBe(SAVE_VERSION);
    expect(parsed?.tribes).toEqual(state.tribes);
    expect(parseGame(serializeGame({ ...state, tribes: raw.tribes }))?.tribes).toEqual(state.tribes);
  });

  it('preserves grudge, neighbour cooldowns and reservations', () => {
    const state = played();
    state.tribes = [{ ...state.tribes[0]!, grudge: 15, neighbourMonths: { marriage: 3 }, reservations: { 5: 15 } }];
    const saved = parseGame(serializeGame(state))!;
    expect(saved.tribes).toEqual(state.tribes);
    expect(restoreTribes(saved, line(8), [0, 1])).toEqual(state.tribes);
  });

  it('preserves pending neighbour choices and their journal entries', () => {
    const state = played();
    const world = line(8);
    state.tribes = [{ ...state.tribes[0]!, eco: newEconomy(world, [3, 6, 7]) }];
    state.settlers = [];
    state.eco = {
      ...state.eco,
      pending: { id: 'borderDispute', tick: 90, month: state.eco.monthsRun, tribe: 2, province: 2, settleSlots: 3, settleWay: 'fields' },
      events: [
        { kind: 'neighbourChoice', tick: 80, choice: 'defectors', option: 0, tribe: 2, province: 1, people: 13 },
        { kind: 'neighbourChoice', tick: 85, choice: 'famineRequest', option: 1, tribe: 2 },
      ],
    };
    const saved = parseGame(serializeGame(state))!;
    expect(saved.eco).toEqual(state.eco);
    expect(restoreTribes(saved, world, [0, 1])).toEqual(state.tribes);
  });

  it('distinguishes a v5 world without tribes from a v4 save that has never spawned them', () => {
    const state = played();
    expect(parseGame(serializeGame({ ...state, tribes: [] }))?.tribes).toEqual([]);
    const v4 = { ...legacyPayload(state), version: 4 };
    expect(parseGame(JSON.stringify(v4))).toEqual({
      ...v4, version: SAVE_VERSION, tribes: null, armies: [], battles: [],
      stats: newStats(state.eco, 0), outcome: null,
    });
  });

  it('migrates v3 single settler group or null into the settlers list', () => {
    const state = played();
    const v3WithGroup = { ...legacyPayload(state), version: 3, settlers: state.settlers[0]! };
    expect(parseGame(JSON.stringify(v3WithGroup))).toEqual({
      ...legacyPayload(state), version: SAVE_VERSION, tribes: null, armies: [], battles: [],
      stats: newStats(state.eco, 0), outcome: null,
    });
    const v3Empty = { ...v3WithGroup, settlers: null };
    expect(parseGame(JSON.stringify(v3Empty))?.settlers).toEqual([]);
  });

  it('migrates v2 without losing economy, travel or choice state', () => {
    const state = played();
    const oldEco: Partial<typeof state.eco> = { ...state.eco };
    delete oldEco.unrest;
    delete oldEco.lastFeastMonth;
    const provinces = state.eco.provinces.map((province) => {
      const old = { ...province };
      delete old.moved;
      return old;
    });
    const previous = {
      ...legacyPayload(state), version: 2, eco: { ...oldEco, provinces }, settlers: state.settlers[0]!,
    };
    expect(parseGame(JSON.stringify(previous))).toEqual({
      ...previous, version: SAVE_VERSION, eco: { ...previous.eco, unrest: false, lastFeastMonth: -12 },
      settlers: state.settlers, tribes: null, armies: [], battles: [],
      stats: newStats(state.eco, 0), outcome: null,
    });
  });

  it('round-trips v10 stats, outcome and victory/defeat journal events and rejects malformed ones', () => {
    const state = played();
    const stats = {
      startTick: 0, peakPop: 420, peakProvinces: 9, battlesWon: 4, battlesLost: 1,
      provincesCaptured: 3, provincesLost: 1, tribesDestroyed: 2, tribesMet: 5,
      wars: 3, tributesReceived: 12000, choicesMade: 7,
    };
    const outcome = { kind: 'victory' as const, reason: 'land' as const };
    state.eco = {
      ...state.eco,
      events: [
        ...state.eco.events,
        { kind: 'victory', tick: 90, reason: 'land' },
        { kind: 'defeat', tick: 95, reason: 'scattered' },
      ],
    };
    const parsed = parseGame(serializeGame({ ...state, stats, outcome }));
    expect(parsed?.version).toBe(SAVE_VERSION);
    expect(parsed?.stats).toEqual(stats);
    expect(parsed?.outcome).toEqual(outcome);
    expect(parsed?.eco.events.slice(-2)).toEqual(state.eco.events.slice(-2));

    const badStats = JSON.parse(serializeGame({ ...state, stats, outcome })) as Record<string, unknown>;
    (badStats.stats as Record<string, unknown>).wars = -1;
    expect(parseGame(JSON.stringify(badStats))).toBeNull();

    const badOutcome = JSON.parse(serializeGame({ ...state, stats, outcome })) as Record<string, unknown>;
    badOutcome.outcome = { kind: 'victory', reason: 'invalid' };
    expect(parseGame(JSON.stringify(badOutcome))).toBeNull();

    const badEvent = JSON.parse(serializeGame({ ...state, stats, outcome })) as Record<string, unknown>;
    ((badEvent.eco as Record<string, unknown>).events as unknown[]).push({ kind: 'victory', tick: 90, reason: 'bogus' });
    expect(parseGame(JSON.stringify(badEvent))).toBeNull();
  });
});

describe('parseGame rejects', () => {
  const good = serializeGame(played());
  const mutate = (f: (raw: Record<string, unknown>) => void): string => {
    const raw = JSON.parse(good) as Record<string, unknown>;
    f(raw);
    return JSON.stringify(raw);
  };

  it('garbage and truncated text', () => {
    expect(parseGame('')).toBeNull();
    expect(parseGame('not json')).toBeNull();
    expect(parseGame('null')).toBeNull();
    expect(parseGame('[1,2]')).toBeNull();
    expect(parseGame(good.slice(0, good.length >> 1))).toBeNull();
  });

  it('a wrong version', () => {
    expect(parseGame(mutate((raw) => { raw.version = SAVE_VERSION + 1; }))).toBeNull();
    expect(parseGame(mutate((raw) => { delete raw.version; }))).toBeNull();
    // Version 1 kept a single `lastChoiceMonth` number.
    expect(parseGame(mutate((raw) => {
      raw.version = 1;
      (raw.eco as Record<string, unknown>).lastChoiceMonth = 12;
    }))).toBeNull();
  });

  it('a bad choice history', () => {
    const eco = (f: (e: Record<string, unknown>) => void) => mutate((raw) => f(raw.eco as Record<string, unknown>));
    expect(parseGame(eco((e) => { e.lastChoiceMonth = 12; }))).toBeNull();
    expect(parseGame(eco((e) => { e.lastChoiceMonth = { nope: 3 }; }))).toBeNull();
    expect(parseGame(eco((e) => { e.lastChoiceMonth = { quarrel: 'x' }; }))).toBeNull();
    expect(parseGame(eco((e) => { e.lastChoiceMonth = { quarrel: 30 }; }))?.eco.lastChoiceMonth).toEqual({ quarrel: 30 });
  });

  it('a wrong shape', () => {
    expect(parseGame(mutate((raw) => { raw.eco = {}; }))).toBeNull();
    expect(parseGame(mutate((raw) => { raw.clock = { tick: 'x', speed: 1 }; }))).toBeNull();
    expect(parseGame(mutate((raw) => { raw.vis = '!!!'; }))).toBeNull();
    expect(parseGame(mutate((raw) => { raw.scouts = { list: [{}], nextId: 1 }; }))).toBeNull();
    expect(parseGame(mutate((raw) => { raw.settlers = 5; }))).toBeNull();
    expect(parseGame(mutate((raw) => { delete raw.worldKey; }))).toBeNull();
  });

  it('malformed tribe records, including AI economy and settler groups', () => {
    const tribe = played().tribes[0]!;
    for (const tribes of [undefined, null, {}, [null], [tribe, tribe], [{ ...tribe, id: 1 }],
      [{ ...tribe, id: 256 }], [{ ...tribe, attitude: 101 }], [{ ...tribe, colour: -1 }],
      [{ ...tribe, parent: 0 }], [{ ...tribe, met: 1 }], [{ ...tribe, settlers: [{}] }],
      [{ ...tribe, eco: { ...tribe.eco, food: 'bad' } }]]) {
      expect(parseGame(mutate((raw) => { raw.tribes = tribes; }))).toBeNull();
    }
  });

  it.each([
    { grudge: -1 }, { grudge: 1.5 }, { grudge: null }, { grudge: '1' },
    { neighbourMonths: [] }, { neighbourMonths: { drought: 1 } }, { neighbourMonths: { marriage: '1' } },
    { reservations: [] }, { reservations: { '05': 12 } }, { reservations: { '-1': 12 } },
    { reservations: { 5: -1 } }, { reservations: { 5: 1.5 } },
  ])('rejects malformed neighbour memory: %j', (patch) => {
    expect(parseGame(mutate((raw) => { raw.tribes = [{ ...played().tribes[0]!, ...patch }]; }))).toBeNull();
  });

  it('malformed v3 and v6 economy additions', () => {
    const eco = (f: (e: Record<string, unknown>) => void) => mutate((raw) => f(raw.eco as Record<string, unknown>));
    expect(parseGame(eco((e) => { delete e.unrest; }))).toBeNull();
    expect(parseGame(eco((e) => { e.unrest = 'false'; }))).toBeNull();
    expect(parseGame(eco((e) => { delete e.lastFeastMonth; }))).toBeNull();
    expect(parseGame(eco((e) => { e.lastFeastMonth = 1.5; }))).toBeNull();
    expect(parseGame(eco((e) => { (e.provinces as Record<string, unknown>[])[0]!.moved = '2'; }))).toBeNull();
    expect(parseGame(eco((e) => { delete e.unrestMonths; }))).toBeNull();
    expect(parseGame(eco((e) => { e.unrestMonths = -1; }))).toBeNull();
    expect(parseGame(eco((e) => { delete e.pendingContacts; }))).toBeNull();
    expect(parseGame(eco((e) => { e.pendingContacts = [1]; }))).toBeNull();
    expect(parseGame(eco((e) => { e.pending = { id: 'firstContact', province: null, tick: 90 }; }))).toBeNull();
  });

  it('rejects malformed pending neighbour choices', () => {
    const base = { tick: 90, month: 2, tribe: 2, province: 4 };
    for (const patch of [
      { id: 'marriage', province: null, tribe: 1 }, { id: 'marriage', province: 4 },
      { id: 'famineRequest', province: null, people: 9 }, { id: 'borderDispute', settleWay: 'fields' },
      { id: 'borderDispute', settleWay: 'unknown', settleSlots: 3 },
      { id: 'borderDispute', settleWay: null, settleSlots: 7 },
      { id: 'defectors' }, { id: 'defectors', people: 16 }, { id: 'defectors', people: 8, province: null },
      { id: 'marriage', province: null, month: undefined }, { id: 'marriage', province: null, month: -1 },
      { id: 'marriage', province: null, month: 1.5 },
    ]) expect(parseGame(mutate((raw) => { (raw.eco as Record<string, unknown>).pending = { ...base, ...patch }; }))).toBeNull();
  });

  it('rejects malformed neighbour journal entries', () => {
    const base = { kind: 'neighbourChoice', tick: 90, tribe: 2, option: 0 };
    for (const patch of [
      { choice: 'quarrel' }, { choice: 'marriage', option: 2 }, { choice: 'marriage', tribe: 1 },
      { choice: 'famineRequest', province: 0 }, { choice: 'borderDispute' }, { choice: 'defectors', province: 1 },
      { choice: 'defectors', province: 1, people: 10, option: 1 }, { kind: 'choiceMade', choice: 'marriage' },
    ]) expect(parseGame(mutate((raw) => { (raw.eco as Record<string, unknown>).events = [{ ...base, ...patch }]; }))).toBeNull();
  });

  it('rejects malformed domestic and first-contact journal entries', () => {
    const base = { kind: 'choiceMade', tick: 90, choice: 'firstContact', option: 0, tribe: 2 };
    for (const patch of [
      { tribe: 1 }, { tribe: 256 }, { tribe: '2' }, { choice: 'strangers' }, { choice: 'unknown', tribe: undefined },
      { option: -1 }, { option: 0.5 }, { option: 3 }, { option: undefined }, { tick: -1 }, { province: 0 },
      { tribeName: '' }, { tribeName: '   ' }, { tribeName: 2 }, { tribeName: null },
      { tribe: undefined, tribeName: 'Сувеки' },
    ]) expect(parseGame(mutate((raw) => { (raw.eco as Record<string, unknown>).events = [{ ...base, ...patch }]; }))).toBeNull();
  });

  it('rejects null tribe name without origin and missing trade cooldown', () => {
    const tribe = played().tribes[0]!;
    expect(parseGame(mutate((raw) => { raw.tribes = [{ ...tribe, name: null }]; }))).toBeNull();
    expect(parseGame(mutate((raw) => { raw.tribes = [{ ...tribe, name: null, origin: -1 }]; }))).toBeNull();
    expect(parseGame(mutate((raw) => {
      const copy = { ...tribe } as Record<string, unknown>;
      delete copy.lastTradeMonth;
      raw.tribes = [copy];
    }))).toBeNull();
  });
});

describe('tribes fit the saved world', () => {
  it('rejects neighbour choices or journal entries pointing to a missing tribe or invalid province', () => {
    const state = played();
    const world = line(8);
    world.provinces[4]!.isLand = false;
    const pending = { id: 'defectors', tick: 90, month: 2, tribe: 2, province: 1, people: 10 } as const;
    const event = { kind: 'neighbourChoice', tick: 90, choice: 'defectors', option: 0, tribe: 2, province: 1, people: 10 } as const;
    const dispute = { id: 'borderDispute', tick: 90, month: 2, tribe: 2, province: 3, settleWay: 'fields', settleSlots: 3 } as const;
    for (const eco of [
      { ...state.eco, pending: { ...pending, tribe: 3 } }, { ...state.eco, pending: { ...pending, province: 4 } },
      { ...state.eco, pending: { ...pending, province: 3 } },
      { ...state.eco, pending: { ...dispute, province: 6 } },
      { ...state.eco, pending: { ...dispute, settleSlots: 2 } },
      { ...state.eco, events: [{ ...event, tribe: 3 }] }, { ...state.eco, events: [{ ...event, province: 8 }] },
    ]) {
      const saved = parseGame(serializeGame({ ...state, eco }))!;
      expect(restoreTribes(saved, world, [0, 1])).toBeNull();
    }
  });

  it('rejects reservations outside the map or at sea on restore', () => {
    const state = played();
    const world = line(8);
    world.provinces[4]!.isLand = false;
    for (const province of [4, 8]) {
      state.tribes = [{ ...state.tribes[0]!, reservations: { [province]: 12 } }];
      expect(restoreTribes(parseGame(serializeGame(state))!, world, [0, 1])).toBeNull();
    }
  });

  it('checks tribe territory and every province in a travelling group', () => {
    const state = played();
    const tribe = state.tribes[0]!;
    const group = tribe.settlers[0]!;
    const playerIds = state.eco.provinces.map(({ id }) => id);
    const world = line(8);
    expect(validTribesForWorld([tribe], world, playerIds)).toBe(true);
    expect(validTribesForWorld([tribe], line(7), playerIds)).toBe(false);
    expect(validTribesForWorld([tribe], world, [0, 6])).toBe(false);
    expect(validTribesForWorld([tribe, { ...tribe, id: 3 }], world, playerIds)).toBe(false);
    for (const patch of [{ home: 8 }, { province: -1 }, { next: 8 }, { target: 8 }, { path: [8] }]) {
      expect(validTribesForWorld([{ ...tribe, settlers: [{ ...group, ...patch }] }], world, playerIds)).toBe(false);
    }
  });

  it('checks the home, progress and all remaining legs of an AI route', () => {
    const world = line(8);
    const tribe = played().tribes[0]!;
    const group = { ...tribe.settlers[0]!, path: [4, 3], target: 3 };
    const fits = (patch: Partial<typeof group>) =>
      validTribesForWorld([{ ...tribe, settlers: [{ ...group, ...patch }] }], world, [0, 1]);
    expect(fits({ progress: 0 })).toBe(true);
    expect(fits({ progress: settlerDays(world, group.next!) - 1 })).toBe(true);
    for (const patch of [{ next: null }, { home: 0 }, { home: 4 }, { progress: -1 }, { progress: 0.5 },
      { progress: settlerDays(world, group.next!) }, { next: 4, path: [3] }, { path: [3] },
      { path: [4] }, { path: [] }, { path: [4, 3, 4, 3] }]) {
      expect(fits(patch), JSON.stringify(patch)).toBe(false);
    }
  });

  it('spawns neighbours for a legacy save but preserves an empty v5 world', () => {
    const world = line(90);
    const playerIds = [0, 1];
    const state = { ...played(), vis: startVisibility(world, playerIds), tribes: [] };
    const legacy = parseGame(JSON.stringify({ ...legacyPayload(state), version: 4 }))!;
    const spawned = restoreTribes(legacy, world, playerIds);
    expect(spawned?.length).toBeGreaterThan(0);
    expect(restoreTribes(legacy, world, playerIds)).toEqual(spawned);
    expect(restoreTribes(parseGame(serializeGame(state))!, world, playerIds)).toEqual([]);
  });

  it('suppresses the settler hover preview only for known neighbour land', () => {
    const { tribes } = played();
    const vis = new Uint8Array([2, 2, 2, 0, 0, 0, 1, 0]);
    expect(isKnownTribeLand(tribes, vis, 6)).toBe(true);
    expect(isKnownTribeLand(tribes, vis, 7)).toBe(false);
    expect(isKnownTribeLand(tribes, vis, 2)).toBe(false);
  });

  it('rejects a saved tribe whose route leaves the map instead of spawning a replacement', () => {
    const state = played();
    const tribe = state.tribes[0]!;
    tribe.settlers[0]!.path = [8];
    expect(restoreTribes(parseGame(serializeGame(state))!, line(8), [0, 1])).toBeNull();
  });

  it('continues both saved settler groups and resolves a same-day claim for the player first', () => {
    const world = line(8);
    const state = played();
    const target = 2;
    const progress = settlerDays(world, target) - 1;
    state.settlers = [{ ...state.settlers[0]!, progress }];
    const tribe = state.tribes[0]!;
    state.tribes = [{ ...tribe, eco: newEconomy(world, [3]), settlers: [
      { home: 3, province: 3, next: target, target, path: [], progress },
    ] }];
    const saved = parseGame(serializeGame(state))!;
    const tribes = restoreTribes(saved, world, [0, 1])!;
    const next = stepDay({ ...saved, vis: decodeBase64(saved.vis)!, tribes }, world, 2);
    expect(next.eco.provinces.map(({ id }) => id)).toEqual([0, 1, target]);
    expect(next.tribes[0]?.eco.provinces.map(({ id }) => id)).toEqual([3]);
    expect(next.tribes[0]?.settlers).toEqual([]);
  });

  it('prevents a saved player group from settling an already claimed province', () => {
    const world = line(8);
    const state = played();
    const target = 2;
    state.settlers = [{ ...state.settlers[0]!, progress: settlerDays(world, target) - 1 }];
    state.tribes = [{ ...state.tribes[0]!, eco: newEconomy(world, [target]), settlers: [] }];
    const saved = parseGame(serializeGame(state))!;
    const tribes = restoreTribes(saved, world, [0, 1])!;
    const next = stepDay({ ...saved, vis: decodeBase64(saved.vis)!, tribes }, world, 2);
    expect(next.eco.provinces.map(({ id }) => id)).toEqual([0, 1]);
    expect(next.eco.events.at(-1)).toEqual({ kind: 'settleFailed', province: target, tick: 2 });
    expect(next.settlers).toEqual([]);
  });
});

describe('base64', () => {
  it('round-trips seeded random bytes of every length mod 3', () => {
    const rng = createRng('base64');
    for (let length = 0; length < 40; length++) {
      const bytes = Uint8Array.from({ length }, () => rng.int(0, 256));
      expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes);
    }
  });

  it('matches known vectors and rejects bad input', () => {
    expect(encodeBase64(new TextEncoder().encode('Man'))).toBe('TWFu');
    expect(encodeBase64(new TextEncoder().encode('Ma'))).toBe('TWE=');
    expect(encodeBase64(new TextEncoder().encode('M'))).toBe('TQ==');
    expect(decodeBase64('TQ=')).toBeNull();
    expect(decodeBase64('T*==')).toBeNull();
  });
});
