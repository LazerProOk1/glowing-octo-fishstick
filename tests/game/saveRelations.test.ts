import { describe, expect, it } from 'vitest';
import { newEconomy } from '../../src/game/economy';
import { parseGame, SAVE_VERSION, serializeGame, validSaveNeighboursForWorld, type GameSnapshot } from '../../src/game/save';
import { newScouts } from '../../src/game/scouts';
import { defaultParams } from '../../src/sim/world/params';
import type { World } from '../../src/sim/world/types';

const world: World = {
  params: defaultParams('relations-save'), w: 0, h: 0,
  height: new Float32Array(), temperature: new Float32Array(), moisture: new Float32Array(), arcana: new Float32Array(),
  biomes: [], biome: new Uint8Array(), riverMask: new Uint8Array(), rivers: [],
  provinceOf: new Uint16Array(), provinces: [], adjacency: [], edgesOf: [],
};

function snapshot(): GameSnapshot {
  const eco = { ...newEconomy(world, []), monthsRun: 20 };
  return {
    worldKey: 'relations-save', clock: { tick: 610, speed: 2 }, eco, vis: new Uint8Array(), scouts: newScouts(), settlers: [],
    tribes: [2, 3].map((id) => ({
      id, name: `Tribe ${id}`, colour: id - 2, eco, settlers: [], kin: false, parent: null,
      attitude: -60, met: true, lastGiftMonth: -99,
    })),
  };
}

describe('save v8 relations', () => {
  it('round-trips relations, offers and the journal', () => {
    const state = snapshot();
    Object.assign(state.tribes[0]!, {
      relation: 'war', warSince: 8, wars: [3], warEnds: { 3: 31 }, lastOfferMonth: 20,
      memory: [{ reason: 'war', value: -90, month: 8 }],
    });
    Object.assign(state.tribes[1]!, {
      relation: 'truce', truceUntil: 30, pactUntil: 40, wars: [2], warEnds: { 2: 31 },
      tribute: { payer: 'tribe', food: 1200, until: 24 },
    });
    state.eco.pending = { id: 'peaceOffer', province: null, tick: 610, tribe: 2, month: 20, peaceKind: 'tribute' };
    state.eco.events = [
      { kind: 'warDeclared', tick: 600, tribe: 2, by: 'player' },
      { kind: 'raid', tick: 610, tribe: 2, by: 'tribe', raids: 1, people: 8, food: 400 },
      { kind: 'peaceMade', tick: 250, tribe: 3, peaceKind: 'tribute' },
      { kind: 'pactSigned', tick: 400, tribe: 3, until: 40 },
      { kind: 'tributeStarts', tick: 250, tribe: 3, payer: 'tribe', food: 1200, until: 24 },
      { kind: 'tributeEnds', tick: 230, tribe: 3, payer: 'player' },
      { kind: 'allianceFormed', tick: 80, tribe: 2, other: 3 },
      { kind: 'tribeWar', tick: 400, tribe: 2, other: 3, atWar: true },
    ];
    const saved = parseGame(serializeGame(state));
    expect(saved?.version).toBe(SAVE_VERSION);
    expect(saved?.eco).toEqual(state.eco);
    expect(Object.hasOwn(state.eco, 'capitalId')).toBe(false);
    expect(Object.hasOwn(saved!.eco, 'capitalId')).toBe(false);
    expect(Object.hasOwn(saved!.tribes![0]!.eco, 'capitalId')).toBe(false);
    expect(saved?.tribes?.[0]).toMatchObject(state.tribes[0]!);
    expect(saved?.tribes?.[1]).toMatchObject(state.tribes[1]!);
    expect(saved && validSaveNeighboursForWorld(saved, world)).toBe(true);
  });

  it.each(['white', undefined] as const)('round-trips a peace offer with peaceKind %s', (peaceKind) => {
    const state = snapshot();
    state.tribes[0] = { ...state.tribes[0]!, relation: 'war', warSince: 8 };
    state.eco.pending = { id: 'peaceOffer', province: null, tick: 610, tribe: 2, month: 20, peaceKind };
    expect(parseGame(serializeGame(state))?.eco.pending).toEqual(state.eco.pending);
  });

  it('fills v7 relation defaults and round-trips the migrated state as v8', () => {
    const state = snapshot();
    const raw = JSON.parse(serializeGame(state)) as { version: number; tribes: Record<string, unknown>[] };
    for (const tribe of raw.tribes) {
      for (const key of ['relation', 'wars', 'allies', 'memory', 'warEnds']) delete tribe[key];
    }
    expect(parseGame(JSON.stringify(raw))).toBeNull();
    raw.version = 7;
    const saved = parseGame(JSON.stringify(raw))!;
    expect(saved.tribes?.[0]).toMatchObject({ relation: 'peace', wars: [], allies: [], memory: [], warEnds: {} });
    expect(parseGame(serializeGame({ ...state, eco: saved.eco, tribes: saved.tribes! }))).toEqual(saved);
  });

  it.each([
    { relation: 'friendly' }, { relation: 'war' }, { relation: 'truce' }, { warSince: -1 },
    { truceUntil: 2.5 }, { pactUntil: null }, { lastOfferMonth: '4' },
    { tribute: { payer: 'other', food: 10, until: 8 } }, { tribute: { payer: 'tribe', food: -1, until: 8 } },
    { tribute: { payer: 'player', food: 10, until: null } },
    { wars: [2] }, { wars: [3, 3] }, { wars: [1] }, { allies: [256] }, { allies: {} },
    { warEnds: { '03': 12 } }, { warEnds: { 2: 12 } }, { warEnds: { 3: -12 } },
    { memory: [{ reason: 'unknown', value: 10, month: 0 }] }, { memory: [{ reason: 'trade', value: 0, month: 0 }] },
    { memory: [{ reason: 'trade', value: 201, month: 0 }] }, { memory: [{ reason: 'trade', value: 1, month: -1 }] },
    { memory: Array.from({ length: 13 }, () => ({ reason: 'trade', value: 3, month: 0 })) },
  ])('rejects malformed relation state: %j', (patch) => {
    const state = snapshot();
    Object.assign(state.tribes[0]!, patch);
    expect(parseGame(serializeGame(state))).toBeNull();
  });

  it('rejects invalid relationship references after restore', () => {
    const state = snapshot();
    state.tribes[0]!.allies = [4];
    expect(validSaveNeighboursForWorld(parseGame(serializeGame(state))!, world)).toBe(false);
    state.tribes[0]!.allies = [];
    state.eco.pending = { id: 'tributeDemand', province: null, tick: 610, tribe: 4, month: 20 };
    expect(validSaveNeighboursForWorld(parseGame(serializeGame(state))!, world)).toBe(false);
    state.eco.pending = { ...state.eco.pending, tribe: 2 };
    expect(validSaveNeighboursForWorld(parseGame(serializeGame(state))!, world)).toBe(true);
    state.eco.events.push({ kind: 'allianceFormed', tick: 610, tribe: 2, other: 4 });
    expect(validSaveNeighboursForWorld(parseGame(serializeGame(state))!, world)).toBe(false);
  });

  it('rejects malformed relationship offers and events', () => {
    const raw = JSON.parse(serializeGame(snapshot())) as { eco: { pending: unknown; events: unknown[] } };
    for (const patch of [{ tribe: 1 }, { tick: -1 }, { month: undefined }, { month: 1.5 }, { province: 0 }, { people: 10 },
      { peaceKind: 'invalid' }, { id: 'tributeDemand', peaceKind: 'white' }]) {
      raw.eco.pending = { id: 'peaceOffer', province: null, tick: 610, tribe: 2, month: 20, ...patch };
      expect(parseGame(JSON.stringify(raw))).toBeNull();
    }
    raw.eco.pending = null;
    for (const patch of [
      { kind: 'warDeclared', by: 'self' }, { kind: 'raid', raids: 1, food: 0, people: -1, by: 'tribe' },
      { kind: 'raid', raids: 4, food: 0, people: 0, by: 'player' }, { kind: 'peaceMade', peaceKind: 'alliance' },
      { kind: 'pactSigned', until: -1 }, { kind: 'tributeStarts', payer: 'player', food: 4 }, { kind: 'tributeEnds' },
      { kind: 'allianceFormed', other: 2 }, { kind: 'tribeWar', other: 3, atWar: 0 },
    ]) {
      raw.eco.events = [{ tick: 610, tribe: 2, ...patch }];
      expect(parseGame(JSON.stringify(raw))).toBeNull();
    }
  });
});
