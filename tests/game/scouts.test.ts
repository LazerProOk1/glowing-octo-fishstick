import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { FANTASY_BIOMES } from '../../src/content/packs/base/fantasyBiomes';
import { newEconomy, pushEvents } from '../../src/game/economy';
import { MAX_EVENTS, type GameEvent } from '../../src/game/events';
import {
  MAX_SCOUTS, SCOUT_FOOD, SCOUT_POP, daysLeft, findPath, hireScout, newScouts, orderScout,
  scoutEyes, setScoutAuto, stepScouts, travelDays, type Scouts,
} from '../../src/game/scouts';
import {
  EXPLORED, UNKNOWN, VISIBLE, isSeenNow, isVisible, sameVisibility, startVisibility,
  updateVisibility,
} from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function tiny(graph: [neighbors: number[], biome?: string][]): World {
  const provinces: Province[] = graph.map(([neighbors, biome = 'plains'], id) => {
    const isLand = biome !== 'coast';
    Object.freeze(neighbors);
    return {
      id, neighbors, biome, isLand, water: isLand ? null : 'sea', center: { x: id, y: 0 },
      cellCount: 100, coastal: false, lakeside: false,
    };
  });
  return { params: defaultParams('1'), biomes: [...BASE_BIOMES, ...FANTASY_BIOMES], provinces } as World;
}

function hired(eco: ReturnType<typeof newEconomy>, scouts = newScouts(), province = 0, tick = 0) {
  const result = hireScout(eco, scouts, province, tick);
  if (typeof result === 'string') throw new Error(`Could not hire scout: ${result}`);
  return result;
}

function freezeScouts(scouts: Scouts): void {
  for (const scout of scouts.list) {
    Object.freeze(scout.path);
    Object.freeze(scout);
  }
  Object.freeze(scouts.list);
  Object.freeze(scouts);
}

describe('scout hiring', () => {
  it('spends exactly 30 food and one person in the chosen province, leaving at least two', () => {
    const world = tiny([[[1]], [[0]]]);
    const start = newEconomy(world, [0, 1]);
    start.provinces[1]!.pop = 3;
    const eco = pushEvents({ ...start, food: 3000 }, [{ kind: 'springStarts', tick: 2 }]);
    for (const province of eco.provinces) Object.freeze(province);
    Object.freeze(eco.provinces);
    Object.freeze(eco.events);
    Object.freeze(eco);
    const scouts = newScouts();
    freezeScouts(scouts);

    expect([SCOUT_FOOD, SCOUT_POP, MAX_SCOUTS]).toEqual([3000, 1, 2]);
    expect(scouts).toEqual({ list: [], nextId: 1 });
    const result = hired(eco, scouts, 1, 4);
    expect(result.eco).toMatchObject({ food: 0, wood: eco.wood, stone: eco.stone });
    expect(result.eco.provinces.map(({ pop }) => pop)).toEqual([90, 2]);
    expect(result.eco.events).toEqual([
      { kind: 'springStarts', tick: 2 }, { kind: 'scoutHired', province: 1, tick: 4 },
    ]);
    expect(result.scouts).toEqual({
      nextId: 2,
      list: [{ id: 1, province: 1, next: null, progress: 0, path: [], target: null, auto: false }],
    });
    expect(scoutEyes(result.scouts)).toEqual([1]);
  });

  it('rejects a foreign province, insufficient food, too few people and a third scout', () => {
    const world = tiny([[[1]], [[0]]]);
    const eco = newEconomy(world, [0]);
    const scouts = newScouts();
    expect(hireScout(eco, scouts, 1, 1)).toBe('notOwn');
    expect(hireScout({ ...eco, food: 2999 }, scouts, 0, 1)).toBe('noFood');
    const sparse = { ...eco, provinces: eco.provinces.map((province) => ({ ...province, pop: 2 })) };
    expect(hireScout(sparse, scouts, 0, 1)).toBe('noPeople');

    const first = hired(eco, scouts, 0, 1);
    const second = hired(first.eco, first.scouts, 0, 2);
    expect(second.scouts.list.map(({ id }) => id)).toEqual([1, 2]);
    expect(second.scouts.nextId).toBe(3);
    expect(hireScout(second.eco, second.scouts, 0, 3)).toBe('limit');
  });

  it('appends events in order, keeping only the newest MAX_EVENTS without changing inputs', () => {
    const world = tiny([[[]]]);
    const eco = newEconomy(world, [0]);
    eco.events = Array.from({ length: MAX_EVENTS }, (_, tick) => ({ kind: 'springStarts', tick }));
    const events: GameEvent[] = [
      { kind: 'scoutArrived', tick: MAX_EVENTS, province: 0 },
      { kind: 'mapExplored', tick: MAX_EVENTS + 1 },
    ];
    const expected = [...eco.events.slice(2), ...events];
    Object.freeze(eco.events);
    Object.freeze(eco);
    Object.freeze(events);
    expect(pushEvents(eco, events)).toEqual({ ...eco, events: expected });
  });
});

describe('scout paths', () => {
  it('charges the travel days of the biome being entered, including fantasy biomes', () => {
    const biomes = [
      ['plains', 3], ['steppe', 3], ['desert', 5], ['forest', 5], ['taiga', 5], ['hills', 5],
      ['tundra', 5], ['jungle', 7], ['swamp', 7], ['mountains', 9], ['glacier', 12],
      ['mushroom_forest', 5], ['magic_forest', 5], ['ash_wastes', 6], ['crystal_mountains', 10],
    ] as const;
    const world = tiny(biomes.map(([biome]) => [[], biome]));
    expect(biomes.map((_, id) => travelDays(world, id))).toEqual(biomes.map(([, days]) => days));
  });

  it('takes a longer route in provinces when it takes fewer days', () => {
    const world = tiny([
      [[1, 2]], [[0, 4], 'mountains'], [[0, 3]], [[2, 4]], [[1, 3]],
    ]);
    expect(findPath(world, 0, 4)).toEqual([2, 3, 4]);
    expect(findPath(world, 4, 0)).toEqual([3, 2, 0]);
  });

  it('breaks equal-cost ties by lower province id', () => {
    const world = tiny([[[1, 2]], [[0, 3]], [[0, 3]], [[1, 2]]]);
    expect(findPath(world, 0, 3)).toEqual([1, 3]);
    expect(findPath(world, 3, 0)).toEqual([1, 0]);
    expect(findPath(world, 0, 0)).toEqual([]);
  });

  it('cannot start in water, order a scout into water, or cross water to reach land', () => {
    const world = tiny([[[1]], [[0, 2], 'coast'], [[1]]]);
    expect(findPath(world, 1, 0)).toBeNull();
    expect(findPath(world, 0, 1)).toBeNull();
    expect(findPath(world, 0, 2)).toBeNull();
    const { scouts } = hired(newEconomy(world, [0]));
    expect(orderScout(scouts, world, 1, 1)).toBeNull();
    expect(orderScout(scouts, world, 1, 2)).toBeNull();
  });
});

describe('scout movement', () => {
  it('walks a three-province route one day at a time and logs only the final manual arrival', () => {
    const world = tiny([[[1]], [[0, 2]], [[1], 'forest']]);
    const { scouts } = hired(newEconomy(world, [0]));
    freezeScouts(scouts);
    const automatic = setScoutAuto(scouts, 1, true);
    expect(automatic.list[0]!.auto).toBe(true);
    freezeScouts(automatic);
    const ordered = orderScout(automatic, world, 1, 2);
    if (!ordered) throw new Error('Expected an order along the land route');
    expect(ordered.list[0]).toMatchObject({ auto: false, target: 2, next: 1, progress: 0, path: [2] });
    expect(daysLeft(ordered, world, 1)).toBe(8);

    let current = ordered;
    const vis = startVisibility(world, [0]);
    for (let tick = 1; tick <= 9; tick++) {
      freezeScouts(current);
      const before = vis.slice();
      const result = stepScouts(current, world, vis, tick);
      expect(stepScouts(current, world, vis, tick)).toEqual(result);
      expect(vis).toEqual(before);
      current = result.scouts;

      expect(scoutEyes(current)).toEqual([tick < 3 ? 0 : tick < 8 ? 1 : 2]);
      expect(daysLeft(current, world, 1)).toBe(Math.max(0, 8 - tick));
      expect(result.events).toEqual(tick === 8 ? [{ kind: 'scoutArrived', tick, province: 2 }] : []);
    }
    expect(current.list[0]).toMatchObject({ next: null, progress: 0, path: [], target: null, auto: false });
  });

  it('auto chooses the closest unknown land by travel days and breaks ties by id', () => {
    const world = tiny([[[1]], [[0, 2, 3, 4]], [[1], 'mountains'], [[1]], [[1]]]);
    const { scouts } = hired(newEconomy(world, [0]));
    const automatic = setScoutAuto(scouts, 1, true);
    const vis = startVisibility(world, [0]);
    const result = stepScouts(automatic, world, vis, 1);
    expect(result.scouts.list[0]).toMatchObject({ target: 3, province: 0, next: 1, progress: 1, path: [3] });
    expect(result.events).toEqual([]);
  });

  it('lets a manual scout explore one frontier at a time without routing into fog', () => {
    const world = tiny([[[1]], [[0, 2]], [[1]]]);
    const { scouts } = hired(newEconomy(world, [0]));
    const vis = startVisibility(world, [0]);
    expect(vis[2]).toBe(UNKNOWN);
    const toFrontier = orderScout(scouts, world, 1, 1, vis);
    if (!toFrontier) throw new Error('Expected to be able to advance to the revealed frontier');
    let current = toFrontier;
    for (let tick = 1; tick <= 3; tick++) current = stepScouts(current, world, vis, tick).scouts;
    const revealed = updateVisibility(world, vis, [0], scoutEyes(current));
    expect(revealed[2]).toBe(VISIBLE);
    expect(orderScout(current, world, 1, 2, revealed)?.list[0]).toMatchObject({ auto: false, target: 2 });
  });

  it('auto changes a newly known target on arrival and finishes with exactly one mapExplored event', () => {
    const world = tiny([
      [[1]], [[0, 2]], [[1, 3]], [[2, 4]], [[3, 5]], [[4, 6], 'coast'], [[5]],
    ]);
    const own = [0];
    const { eco, scouts } = hired(newEconomy(world, own));
    let current = setScoutAuto(scouts, 1, true);
    let vis = startVisibility(world, own);
    let economy = eco;
    for (let tick = 1; tick <= 20; tick++) {
      const result = stepScouts(current, world, vis, tick);
      current = result.scouts;
      economy = pushEvents(economy, result.events);
      // On day one, another lookout reveals the original target and its next neighbour.
      if (tick === 1) expect(current.list[0]!.target).toBe(2);
      const eyes = tick === 1 ? [...scoutEyes(current), 2] : scoutEyes(current);
      vis = updateVisibility(world, vis, own, eyes);
      if (tick === 4) expect(current.list[0]).toMatchObject({ province: 1, target: 4, auto: true });
    }

    expect(current.list[0]).toMatchObject({ auto: false, exhausted: true, target: null, next: null, path: [] });
    expect(vis[4]).not.toBe(UNKNOWN);
    expect(vis[6]).toBe(UNKNOWN); // The island across the water is unreachable.
    expect(economy.events.map(({ kind }) => kind)).toEqual(['scoutHired', 'mapExplored']);
  });

  it('does not count another scout’s claimed unknown target as exhausted', () => {
    const world = tiny([[[1]], [[0, 2]], [[1]]]);
    const first = hired(newEconomy(world, [0]));
    const { scouts } = hired(first.eco, first.scouts);
    const automatic = setScoutAuto(setScoutAuto(scouts, 1, true), 2, true);
    const vis = startVisibility(world, [0]);
    const result = stepScouts(automatic, world, vis, 1);
    expect(result.scouts.list[0]?.target).toBe(2);
    expect(result.scouts.list[1]).toMatchObject({ auto: true, next: null });
    expect(result.scouts.list[1]?.exhausted).not.toBe(true);
    expect(result.events).toEqual([]);
  });

  it('allows manual travel and retries auto without repeating an unchanged exhaustion event', () => {
    const world = tiny([[[1]], [[0, 2]], [[1, 3]], [[2]]]);
    const { scouts } = hired(newEconomy(world, [0]));
    const vis = startVisibility(world, [0, 2]);
    const exhausted = stepScouts(setScoutAuto(scouts, 1, true), world, vis, 1);
    expect(exhausted.events).toEqual([{ kind: 'mapExplored', tick: 1 }]);
    const walking = orderScout(exhausted.scouts, world, 1, 1);
    if (!walking) throw new Error('Expected to be able to give an exhausted scout a manual order');
    let current = walking;
    for (let tick = 2; tick <= 4; tick++) current = stepScouts(current, world, vis, tick).scouts;
    expect(current.list[0]).toMatchObject({ province: 1, next: null, auto: false, exhausted: true });

    const retry = setScoutAuto(current, 1, true);
    expect(stepScouts(retry, world, vis, 5).events).toEqual([]);
    const extended = tiny([[[1]], [[0, 2]], [[1, 3]], [[2, 4]], [[3]]]);
    expect(stepScouts(retry, extended, vis, 5).scouts.list[0])
      .toMatchObject({ auto: true, exhausted: false, target: 4 });
  });
});

describe('scout visibility', () => {
  it('keeps owned and scout surroundings visible, and remembers land and water after scouts leave', () => {
    const world = tiny([[[1]], [[0, 2]], [[1, 3]], [[2], 'coast'], [[]]]);
    const own = [0];
    expect([UNKNOWN, EXPLORED, VISIBLE]).toEqual([0, 1, 2]);
    const before = startVisibility(world, own);
    const seen = updateVisibility(world, before, own, [2]);
    const after = updateVisibility(world, seen, own, []);
    expect([...before]).toEqual([VISIBLE, VISIBLE, UNKNOWN, UNKNOWN, UNKNOWN]);
    expect([...seen]).toEqual([VISIBLE, VISIBLE, VISIBLE, VISIBLE, UNKNOWN]);
    expect([...after]).toEqual([VISIBLE, VISIBLE, EXPLORED, EXPLORED, UNKNOWN]);
    const unchanged = updateVisibility(world, after, own, []);
    expect(unchanged).not.toBe(after);
    expect(sameVisibility(after, unchanged)).toBe(true);
    expect(sameVisibility(before, after)).toBe(false);
    expect(sameVisibility(seen, after)).toBe(false);
    expect(sameVisibility(after, after.slice(0, -1))).toBe(false);
    expect([1, 2, 3, 4].map((id) => isVisible(after, id))).toEqual([true, true, true, false]);
    expect([1, 2, 3, 4].map((id) => isSeenNow(after, id))).toEqual([true, false, false, false]);
    expect(updateVisibility(world, after, own, [2])).toEqual(seen);
  });
});
