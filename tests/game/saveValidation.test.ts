import { describe, expect, it } from 'vitest';
import { newEconomy } from '../../src/game/economy';
import { decodeBase64, encodeBase64, parseGame, SAVE_VERSION, serializeGame, validTribesForWorld } from '../../src/game/save';
import { settlerDays } from '../../src/game/settlers';
import { startVisibility } from '../../src/game/visibility';
import { createRng } from '../../src/sim/rng';
import { stepDay } from '../../src/ui/sessionStep';
import { isKnownTribeLand, restoreTribes } from '../../src/ui/tribeSession';
import { legacyPayload, line, played } from './saveFixtures';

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
    const civilian = { firstContact: 1, borderDispute: 2, defectors: 3, famineRequest: 3, marriage: 3 };
    expect(parseGame(eco((e) => { e.lastChoiceMonth = civilian; }))?.eco.lastChoiceMonth).toEqual(civilian);
    expect(parseGame(eco((e) => { e.lastChoiceMonth = { firstContact: 'x' }; }))).toBeNull();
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
