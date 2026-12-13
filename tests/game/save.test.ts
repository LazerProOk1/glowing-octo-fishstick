import { describe, expect, it } from 'vitest';
import { disbandArmy, recruitArmy, type Army } from '../../src/game/armies';
import { stepMusters } from '../../src/game/recruitment';
import { newEconomy } from '../../src/game/economy';
import { legacyHistory } from '../../src/game/history';
import { stepReturningWarriors } from '../../src/game/occupation';
import { decodeBase64, parseGame, SAVE_VERSION, serializeGame, validSaveNeighboursForWorld } from '../../src/game/save';
import { newStats } from '../../src/game/stats';
import { restoreTribes } from '../../src/ui/tribeSession';
import { legacyPayload, line, played } from './saveFixtures';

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
    expect(saved?.eco).toEqual({ ...state.eco, constructionQueue: [{
      id: 1, province: state.eco.provinces[0]!.id, slot: 0, building: 'shrine',
      totalDays: 90, doneDays: 60, paidWood: 4000, paidStone: 1000,
    }] });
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
      stats: newStats(state.eco, 0), outcome: null, history: legacyHistory(state.clock.tick),
    });
  });

  it('migrates v3 single settler group or null into the settlers list', () => {
    const state = played();
    const v3WithGroup = { ...legacyPayload(state), version: 3, settlers: state.settlers[0]! };
    expect(parseGame(JSON.stringify(v3WithGroup))).toEqual({
      ...legacyPayload(state), version: SAVE_VERSION, tribes: null, armies: [], battles: [],
      stats: newStats(state.eco, 0), outcome: null, history: legacyHistory(state.clock.tick),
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
      stats: newStats(state.eco, 0), outcome: null, history: legacyHistory(state.clock.tick),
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

