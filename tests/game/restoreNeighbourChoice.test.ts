import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import type { PendingChoice } from '../../src/game/choices';
import { newEconomy } from '../../src/game/economy';
import { applyNeighbourChoice } from '../../src/game/neighbourEvents';
import { parseGame, serializeGame, type GameSnapshot } from '../../src/game/save';
import { newScouts } from '../../src/game/scouts';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { logEntries } from '../../src/ui/logModel';
import { performChoice, restoreTribes } from '../../src/ui/tribeSession';

const playerIds = [0, 1];
const dispute: PendingChoice = {
  id: 'borderDispute', tribe: 2, tick: 90, month: 3, province: 2, settleWay: 'fields', settleSlots: 3,
};
const defectors: PendingChoice = { id: 'defectors', tribe: 2, tick: 90, month: 3, province: 1, people: 12 };

function fixture(pending = dispute, biome: Province['biome'] = 'plains') {
  const provinces: Province[] = Array.from({ length: 8 }, (_, id) => ({
    id, neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < 8), biome: id === 2 ? biome : 'plains', isLand: true,
    water: null, center: { x: id, y: 0 }, cellCount: 320, coastal: false, lakeside: false,
  }));
  const world = { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
  const snapshot: GameSnapshot = {
    worldKey: '#seed=1', clock: { tick: 90, speed: 0 }, eco: { ...newEconomy(world, playerIds), monthsRun: 3, pending },
    vis: new Uint8Array(8), scouts: newScouts(), settlers: [], tribes: [{
      id: 2, name: 'Сувеки', colour: 0, eco: newEconomy(world, [3, 4]), kin: false, parent: null,
      attitude: -10, met: true, lastGiftMonth: -99, lastTradeMonth: -99, grudge: 0, settlers: [],
      relation: 'peace', wars: [], allies: [], memory: [], warEnds: {},
    }],
  };
  const load = () => {
    const save = parseGame(serializeGame(snapshot));
    if (!save) throw new Error('Expected a structurally valid save');
    return { save, tribes: restoreTribes(save, world, playerIds) };
  };
  return { snapshot, world, load };
}

describe('restoring neighbour choices', () => {
  it.each([dispute, defectors, { ...defectors, id: 'famineRequest', province: null, people: undefined },
    { ...defectors, id: 'marriage', province: null, people: undefined }] satisfies PendingChoice[])(
    'round-trips a valid $id choice', (pending) => {
      const { snapshot, load } = fixture(pending);
      const { save, tribes } = load();
      expect(save.eco.pending).toEqual(snapshot.eco.pending);
      expect(tribes).toEqual(snapshot.tribes);
    },
  );

  it('allows a valid cession to grant the province exactly once', () => {
    const { save, tribes } = fixture().load();
    if (!tribes || !save.eco.pending) throw new Error('Expected a restored border dispute');
    const settled = applyNeighbourChoice(tribes, save.eco.pending, 0);
    const claims = [...save.eco.provinces, ...settled.flatMap(({ eco }) => eco.provinces)].map(({ id }) => id);
    expect(claims).toEqual([0, 1, 3, 4, 2]);
  });

  it.each([1, 3, 5, 6])('rejects owned or one-sided/nonadjacent dispute sites (province %i)', (province) => {
    expect(fixture({ ...dispute, province }).load().tribes).toBeNull();
  });

  it('rejects a site that borders the player but not the tribe making the claim', () => {
    const { world, snapshot, load } = fixture();
    snapshot.tribes[0]!.eco = newEconomy(world, [4, 5]);
    expect(load().tribes).toBeNull();
  });

  it('rejects an otherwise valid site already held by a third tribe', () => {
    const { world, snapshot, load } = fixture();
    snapshot.tribes.push({ ...snapshot.tribes[0]!, id: 3, eco: newEconomy(world, [2]) });
    expect(load().tribes).toBeNull();
  });

  it('rejects barren land', () => {
    expect(fixture({ ...dispute, settleWay: null }, 'glacier').load().tribes).toBeNull();
  });

  it.each([{ settleWay: 'fish' }, { settleSlots: 6 }] satisfies Partial<PendingChoice>[])('rejects invalid settlement details %o', (details) => {
    expect(fixture({ ...dispute, ...details }).load().tribes).toBeNull();
  });

  it.each(['player', 'tribe'] as const)('rejects an active %s settler target', (owner) => {
    const { snapshot, load } = fixture();
    const home = owner === 'player' ? 1 : 3;
    const groups = owner === 'player' ? snapshot.settlers : snapshot.tribes[0]!.settlers;
    groups.push({ home, province: home, next: 2, target: 2, progress: 0, path: [] });
    expect(load().tribes).toBeNull();
  });

  it('rejects an active reservation but accepts an expired one', () => {
    const { snapshot, load } = fixture();
    snapshot.tribes[0]!.reservations = { 2: snapshot.eco.monthsRun + 1 };
    expect(load().tribes).toBeNull();
    snapshot.tribes[0]!.reservations = { 2: snapshot.eco.monthsRun };
    expect(load().tribes).not.toBeNull();
  });

  it('rejects defectors without a player settlement to receive them', () => {
    expect(fixture({ ...defectors, province: 3 }).load().tribes).toBeNull();
  });

  it('rejects a choice that would apply its cooldown or reservation from the wrong month', () => {
    expect(fixture({ ...dispute, month: 12 }).load().tribes).toBeNull();
  });

  it('rejects choices from missing or unmet tribes', () => {
    expect(fixture({ ...defectors, tribe: 3 }).load().tribes).toBeNull();
    const { snapshot, load } = fixture(defectors);
    snapshot.tribes[0]!.met = false;
    expect(load().tribes).toBeNull();
  });

  it('restores first-contact history for living or fallen tribes and accepts legacy entries', () => {
    const { snapshot, load } = fixture();
    const event = { kind: 'choiceMade', choice: 'firstContact', option: 0, tick: 80 } as const;
    snapshot.eco.events = [event, { ...event, tribe: 2 }, { ...event, tribe: 3 }];
    expect(load().tribes).toBeNull();
    snapshot.eco.fallenTribes = [{ id: 3, name: 'Павшие', origin: 5 }];
    expect(load().tribes).toEqual(snapshot.tribes);
  });

  it('keeps the first-contact recipient in the saved journal even when no tribe context is passed', () => {
    const { snapshot, world, load } = fixture({ id: 'firstContact', tribe: 2, tick: 90, province: null });
    const resolved = performChoice(snapshot.eco, snapshot.tribes, world, 90, 0);
    if (!resolved) throw new Error('Expected the gift to be given');
    snapshot.eco = { ...resolved.eco, fallenTribes: [{ id: 2, name: 'Сувеки', origin: 3 }] };
    snapshot.tribes = [];
    const { save, tribes } = load();
    expect(tribes).toEqual([]);
    expect(logEntries(save.eco.events, save.eco.seed, 'all', tribes ?? [])[0]?.text)
      .toBe('Встреча с племенем «Сувеки» — Поднести дары');
  });
});
