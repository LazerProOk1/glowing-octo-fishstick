import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { OCCUPY_DAYS, armyViews, type Army } from '../../src/game/armies';
import type { Battle } from '../../src/game/battles';
import { queueBuilding } from '../../src/game/construction';
import { newEconomy } from '../../src/game/economy';
import { stepOccupation } from '../../src/game/occupation';
import { ownersArray } from '../../src/game/owners';
import { offerPeace } from '../../src/game/relations';
import { parseGame, SAVE_VERSION, serializeGame, validSaveNeighboursForWorld, type GameSnapshot } from '../../src/game/save';
import { newScouts } from '../../src/game/scouts';
import type { Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { stepArmyDay } from '../../src/ui/armySession';
import { eventRow } from '../../src/ui/eventFeed';
import { stepDay } from '../../src/ui/sessionStep';
import { restoreTribes } from '../../src/ui/tribeSession';

function lineWorld(count = 4): World {
  const provinces: Province[] = Array.from({ length: count }, (_, id) => ({
    id,
    neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < count),
    biome: 'plains',
    isLand: true,
    water: null,
    center: { x: id * 10, y: 0 },
    cellCount: 320,
    coastal: false,
    lakeside: false,
  }));
  return { params: defaultParams('occupy-test'), biomes: BASE_BIOMES, provinces, adjacency: [], edgesOf: provinces.map(() => []) } as unknown as World;
}

function makeTribe(world: World, id: number, provinces: number[], overrides: Partial<Tribe> = {}): Tribe {
  return {
    id,
    name: `Tribe ${id}`,
    colour: id - 2,
    eco: newEconomy(world, provinces),
    settlers: [],
    kin: false,
    parent: null,
    attitude: 0,
    met: true,
    lastGiftMonth: -99,
    lastTradeMonth: -99,
    relation: 'war',
    warSince: 0,
    wars: [],
    allies: [],
    memory: [],
    warEnds: {},
    ...overrides,
  };
}

describe('occupation, capture, tribe destruction and save v9', () => {
  it('resets progress when an occupation is interrupted, including a retreat before arrival', () => {
    const world = lineWorld();
    const eco = newEconomy(world, [0, 1]);
    const tribe = makeTribe(world, 2, [2, 3]);
    const army: Army = {
      id: 1, owner: 2, province: 1, warriors: 30, startWarriors: 30,
      task: 'march', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 19,
    };
    const input = { eco, tribes: [tribe], battles: [], owners: Int16Array.of(1, 1, 2, 2), warCheck: () => true, tick: 20 };
    const moving = stepOccupation({ ...input, armies: [{ ...army, path: [2], daysLeft: 2 }] });
    expect(moving.armies[0]?.occupyDays).toBe(0);
    expect(moving.eco.provinces).toEqual(eco.provinces);
    const fighting = stepOccupation({ ...input, armies: [{ ...army, battle: 1 }] });
    expect(fighting.armies[0]?.occupyDays).toBe(0);
    const restarted = stepOccupation({ ...input, armies: [{ ...fighting.armies[0]!, battle: null }] });
    expect(restarted.armies[0]?.occupyDays).toBe(1);
  });

  it('a captured province drops its queued construction without refund and arrives with captured control', () => {
    const world = lineWorld();
    const queued = queueBuilding({ ...newEconomy(world, [0, 1]), wood: 10_000 }, world, 1, 0, 'farm');
    if (typeof queued === 'string') throw Error(queued);
    const army: Army = {
      id: 1, owner: 2, province: 1, warriors: 30, startWarriors: 30,
      task: 'march', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 19,
    };
    const res = stepOccupation({ eco: queued, tribes: [makeTribe(world, 2, [2, 3])], armies: [army], battles: [],
      owners: Int16Array.of(1, 1, 2, 2), warCheck: () => true, tick: 20 });
    expect(res.eco.constructionQueue).toEqual([]);
    expect(res.eco.wood).toBe(queued.wood);
    const captured = res.tribes[0]!.eco.provinces.find(p => p.id === 1)!;
    expect(captured.slots[0]).toBeNull();
    expect(captured).toMatchObject({ control: 40, lowControlMonths: 0 });
  });

  it('pauses the player’s construction daily in a province where an enemy army stands', () => {
    const world = lineWorld();
    let eco = { ...newEconomy(world, [0, 1]), wood: 10_000 };
    for (const province of [1, 0]) {
      const next = queueBuilding(eco, world, province, 0, 'farm');
      if (typeof next === 'string') throw Error(next);
      eco = next;
    }
    const enemy: Army = { id: 1, owner: 2, province: 1, warriors: 30, startWarriors: 30,
      task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 };
    const state = { eco, vis: startVisibility(world, [0, 1]), scouts: newScouts(), settlers: [], tribes: [makeTribe(world, 2, [2, 3])] };
    const contested = stepDay({ ...state, armies: [enemy] }, world, 2);
    expect(contested.eco.constructionQueue?.map(o => [o.province, o.doneDays])).toEqual([[1, 0], [0, 1]]);
    const peaceful = stepDay({ ...state, armies: [] }, world, 2);
    expect(peaceful.eco.constructionQueue?.map(o => [o.province, o.doneDays])).toEqual([[1, 1], [0, 0]]);
  });

  it('captures an enemy province after 20 days, cuts pop by 10%, keeps slots/way, updates memory, and destroys empty tribes', () => {
    const world = lineWorld(4);
    let eco = newEconomy(world, [0]);
    const tribe = makeTribe(world, 2, [1, 2], { name: null, origin: 1, kin: true });
    tribe.eco.provinces[0] = {
      ...tribe.eco.provinces[0]!,
      pop: 100,
      way: 'herds',
      slots: [{ building: 'farm', monthsLeft: 0 }, null, null],
    };
    const vis = startVisibility(world, [0, 1, 2]);
    let armies: Army[] = [
      { id: 1, owner: 1, province: 1, warriors: 30, startWarriors: 30, task: 'march', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
      { id: 2, owner: 2, province: 3, warriors: 15, startWarriors: 15, task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 },
    ];
    let tribes: Tribe[] = [tribe];
    let battles: Battle[] = [];

    for (let tick = 1; tick < OCCUPY_DAYS; tick++) {
      const owners = ownersArray({ eco, tribes, vis });
      ({ eco, tribes, armies, battles } = stepOccupation({ eco, tribes, armies, battles, owners, warCheck: (a, b) => a !== b, tick }));
      expect(eco.provinces.map((p) => p.id)).toEqual([0]);
      expect(armyViews({ armies, world })[0]!.occupyProgress).toBe(tick / OCCUPY_DAYS);
    }

    // Day 20 completes occupation of province 1.
    const res20 = stepOccupation({
      eco, tribes, armies, battles, owners: ownersArray({ eco, tribes, vis }), warCheck: (a, b) => a !== b, tick: 20,
    });
    eco = res20.eco;
    tribes = res20.tribes;
    armies = res20.armies;
    expect(eco.provinces.map((p) => p.id)).toEqual([0, 1]);
    const captured = eco.provinces.find((p) => p.id === 1)!;
    expect(captured.pop).toBe(90); // -10%
    expect(captured.way).toBe('herds'); // way kept
    expect(captured.slots).toEqual([{ building: 'farm', monthsLeft: 0 }, null, null]); // slots kept
    expect(eco.events).toContainEqual({ kind: 'provinceCaptured', tick: 20, province: 1, from: 2 });
    expect(tribes[0]!.attitude).toBe(-30);
    expect(tribes[0]!.memory).toContainEqual({ reason: 'capture', value: -30, month: 0 });
    expect(armies[0]!.occupyDays).toBe(0);

    // Capturing the last province (2) destroys tribe 2 and disbands its army, keeping kin name in fallenTribes.
    armies[0] = { ...armies[0]!, province: 2, occupyDays: 19 };
    const final = stepOccupation({
      eco, tribes, armies, battles, owners: ownersArray({ eco, tribes, vis }), warCheck: (a, b) => a !== b, tick: 40,
    });
    expect(final.tribes).toEqual([]);
    expect(final.armies.map((a) => a.id)).toEqual([1]); // tribe 2's army disbanded
    expect(final.eco.fallenTribes).toEqual([{ id: 2, name: null, origin: 1 }]);
    expect(final.eco.events).toContainEqual({ kind: 'tribeDestroyed', tick: 40, tribe: 2, by: 1 });
    const destroyedRow = eventRow(final.eco.events.at(-1)!, world.params.seed, final.tribes, final.eco.fallenTribes);
    expect(destroyedRow.text).toContain('Родичи из');

    // Save v9 round-trip preserves fallenTribes and tribeDestroyed event.
    const snap: GameSnapshot = {
      worldKey: '#occupy', clock: { tick: 40, speed: 2 }, eco: final.eco, vis,
      scouts: newScouts(), settlers: [], tribes: final.tribes, armies: final.armies, battles: final.battles,
    };
    const parsed = parseGame(serializeGame(snap));
    expect(parsed?.version).toBe(SAVE_VERSION);
    expect(parsed?.eco.fallenTribes).toEqual([{ id: 2, name: null, origin: 1 }]);
    expect(parsed && validSaveNeighboursForWorld(parsed, world)).toBe(true);
    expect(parsed && restoreTribes(parsed, world, [0, 1, 2])).toEqual([]);
  });

  it('truce returns no captured land and reconciles armies back toward home', () => {
    const world = lineWorld(4);
    const eco = { ...newEconomy(world, [0, 1]), monthsRun: 12 };
    const tribe = makeTribe(world, 2, [2, 3], { relation: 'war', warSince: 0 });
    const peace = offerPeace({ eco, tribes: [tribe], world, tick: 300 }, 2, 'white');
    if (typeof peace === 'string') throw new Error(peace);
    expect(peace.eco.provinces.map((p) => p.id)).toEqual([0, 1]);
    expect(peace.tribes[0]!.eco.provinces.map((p) => p.id)).toEqual([2, 3]);

    const stepped = stepArmyDay({
      eco: peace.eco,
      tribes: peace.tribes,
      armies: [
        { id: 1, owner: 1, province: 2, warriors: 20, startWarriors: 20, task: 'march', target: 3, path: [3], daysLeft: 2, battle: null, occupyDays: 10 },
      ],
      battles: [],
      world,
      tick: 301,
      newMonth: false,
    });
    expect(stepped.armies[0]!.task).toBe('home');
    expect(stepped.armies[0]!.occupyDays).toBe(0);
    expect(stepped.armies[0]!.path).toEqual([1]);
  });

  it('round-trips armies, active battles and battleEnded events in save v9 and rejects malformed records', () => {
    const world = lineWorld(4);
    const eco = newEconomy(world, [0, 1]);
    const tribe = makeTribe(world, 2, [2, 3]);
    eco.events.push({
      kind: 'battleEnded',
      tick: 10,
      province: 2,
      enemy: 2,
      report: {
        province: 2,
        attacker: { owner: 1, start: 30, end: 25 },
        defender: { owner: 2, start: 20, end: 7 },
        winner: 1,
        terrain: 'plains',
        river: false,
        ratio: 150,
        reasons: { ours: ['outnumbering'], theirs: [] },
      },
    });
    const snap: GameSnapshot = {
      worldKey: '#v9',
      clock: { tick: 10, speed: 2 },
      eco,
      vis: startVisibility(world, [0, 1]),
      scouts: newScouts(),
      settlers: [],
      tribes: [tribe],
      armies: [
        { id: 1, owner: 1, province: 2, warriors: 25, startWarriors: 30, task: 'march', target: 3, path: [3], daysLeft: 3, battle: 1, occupyDays: 0 },
      ],
      battles: [
        { id: 1, province: 2, attacker: { owner: 1, startWarriors: 25 }, defender: { owner: 2, startWarriors: 20 }, days: 2, river: false, terrain: 'plains', hadAttrition: false },
      ],
    };
    const parsed = parseGame(serializeGame(snap))!;
    expect(parsed.version).toBe(SAVE_VERSION);
    expect(parsed.armies).toEqual(snap.armies);
    expect(parsed.battles).toEqual(snap.battles);
    expect(validSaveNeighboursForWorld(parsed, world)).toBe(true);

    // Rejects invalid army occupyDays or missing battle reference.
    const badRaw = JSON.parse(serializeGame(snap)) as { armies: Record<string, unknown>[] };
    badRaw.armies[0]!.occupyDays = 21;
    expect(parseGame(JSON.stringify(badRaw))).toBeNull();

    const missingBattle = { ...snap, battles: [] };
    expect(validSaveNeighboursForWorld(parseGame(serializeGame(missingBattle))!, world)).toBe(false);

    // T05: fresh invasion must defeat the four local militia before occupation can start.
    let lost = stepDay({
      eco: newEconomy(world, [0, 1]),
      vis: startVisibility(world, [0, 1]),
      scouts: newScouts(),
      settlers: [],
      tribes: [tribe],
      armies: [{ id: 1, owner: 2, province: 1, warriors: 30, startWarriors: 30, task: 'march', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 }],
      battles: [],
    }, world, 1);
    expect(lost.eco.provinces.map(p => p.id)).toEqual([0, 1]);
    expect(lost.eco.provinces[1]).toMatchObject({ pop: 36, lastMilitiaTick: 1 });
    expect(lost.battles[0]?.defender.startWarriors).toBe(4);
    expect(lost.armies[0]?.occupyDays).toBe(0);
    lost = stepDay(lost, world, 2);
    expect(lost.battles).toHaveLength(1);
    expect(lost.armies[0]?.occupyDays).toBe(0);
    expect(lost.eco.provinces.map(p => p.id)).toEqual([0, 1]);
    lost = stepDay(lost, world, 3);
    expect(lost.battles).toEqual([]);
    expect(lost.armies[0]?.occupyDays).toBe(1);
    for (let tick = 4; tick <= 21; tick++) {
      lost = stepDay(lost, world, tick);
      expect(lost.eco.provinces.map(p => p.id)).toEqual([0, 1]);
      expect(lost.armies[0]?.occupyDays).toBe(tick - 2);
      expect(lost.eco.events.some(e => e.kind === 'provinceLost')).toBe(false);
    }
    lost = stepDay(lost, world, 22);
    expect(lost.eco.provinces.map((p) => p.id)).toEqual([0]);
    expect(lost.tribes[0]!.eco.provinces.map(p => p.id)).toEqual([2, 3, 1]);
    expect(lost.tribes[0]!.eco.provinces[2]).toMatchObject({ id: 1, pop: 32, control: 40 });
    expect(ownersArray(lost)[1]).toBe(2);
    expect(lost.eco.events).toContainEqual({ kind: 'provinceLost', tick: 22, province: 1, by: 2 });
  });

  it('round-trips occupationWarning event in save and validates its fields', () => {
    const world = lineWorld(4);
    const eco = newEconomy(world, [0, 1]);
    const tribe = makeTribe(world, 2, [2, 3]);
    eco.events.push({ kind: 'occupationWarning', tick: 100, province: 1, by: 2 });
    const snap: GameSnapshot = {
      worldKey: '#warning',
      clock: { tick: 100, speed: 2 },
      eco,
      vis: startVisibility(world, [0, 1]),
      scouts: newScouts(),
      settlers: [],
      tribes: [tribe],
      armies: [],
      battles: [],
    };
    const parsed = parseGame(serializeGame(snap))!;
    expect(parsed.version).toBe(SAVE_VERSION);
    expect(parsed.eco.events).toContainEqual({ kind: 'occupationWarning', tick: 100, province: 1, by: 2 });
    expect(validSaveNeighboursForWorld(parsed, world)).toBe(true);

    /** A round-tripped save with the warning replaced by the given fields. */
    const withWarning = (event: Record<string, unknown>): ReturnType<typeof parseGame> => {
      const raw = JSON.parse(serializeGame(snap)) as { eco: { events: Record<string, unknown>[] } };
      const index = raw.eco.events.findIndex((entry) => entry.kind === 'occupationWarning');
      raw.eco.events[index] = { kind: 'occupationWarning', tick: 100, province: 1, by: 2, ...event };
      return parseGame(JSON.stringify(raw));
    };

    expect(withWarning({})).not.toBeNull();
    expect(withWarning({ by: undefined })).toBeNull();
    expect(withWarning({ tick: -1 })).toBeNull();
    expect(withWarning({ province: 99 })).not.toBeNull();
    expect(validSaveNeighboursForWorld(withWarning({ province: 99 })!, world)).toBe(false);
    expect(validSaveNeighboursForWorld(withWarning({ by: 99 })!, world)).toBe(false);

    // Version 11 saves from 214ff0f can also contain a player-issued occupation warning.
    const legacy = withWarning({ by: 1 })!;
    expect(validSaveNeighboursForWorld(legacy, world)).toBe(true);
    const warning = legacy.eco.events.find((event) => event.kind === 'occupationWarning')!;
    expect(eventRow(warning, eco.seed, [tribe])).toMatchObject({
      tone: 'neutral', text: expect.stringContaining('Наше племя завершит захват'),
    });
  });
});
