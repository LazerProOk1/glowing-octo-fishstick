import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newClock } from '../../src/game/clock';
import { newEconomy } from '../../src/game/economy';
import { hireScout, newScouts, type Scout } from '../../src/game/scouts';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { ScoutPreview, dayFraction, scoutHireError, scoutPosition } from '../../src/ui/scoutControl';

const locations: Omit<Province, 'cellCount' | 'coastal' | 'lakeside'>[] = [
  { id: 0, center: { x: 2, y: 8 }, neighbors: [1], biome: 'plains', isLand: true, water: null },
  { id: 1, center: { x: 12, y: 18 }, neighbors: [0, 2], biome: 'forest', isLand: true, water: null },
  { id: 2, center: { x: 22, y: 28 }, neighbors: [1], biome: 'coast', isLand: false, water: 'sea' },
];
const provinces = locations.map((province) => ({ ...province, cellCount: 100, coastal: false, lakeside: false }));
const world = { params: defaultParams('scout-control'), provinces, biomes: BASE_BIOMES } as World;
const scout: Scout = { id: 1, province: 0, next: null, progress: 0, path: [], target: null, auto: false };

describe('scout position', () => {
  it('puts a standing scout at the centre of its home cell', () => {
    expect(scoutPosition(world, scout, 0.5)).toEqual({ x: 2.5, y: 8.5 });
  });

  it('combines whole and fractional days using the cost of the destination biome', () => {
    const walking = { ...scout, next: 1, progress: 2, target: 1 };
    expect(scoutPosition(world, walking, 0)).toEqual({ x: 6.5, y: 12.5 });
    expect(scoutPosition(world, walking, 0.5)).toEqual({ x: 7.5, y: 13.5 });
    expect(scoutPosition(world, { ...walking, progress: 4 }, 1)).toEqual({ x: 12.5, y: 18.5 });
  });

  it('uses the current speed and preserves fractional progress while paused', () => {
    const clock = { ...newClock(), carryMs: 100 };
    expect(dayFraction(clock)).toBe(0.5);
    expect(dayFraction({ ...clock, speed: 1, paused: false })).toBe(0.2);
  });
});

describe('scout preview', () => {
  it('reuses the route for the same origin and hover and refreshes it after arriving', () => {
    const preview = new ScoutPreview();
    const route = preview.route(world, 0, 1);
    expect(route).toEqual([{ x: 12.5, y: 18.5 }]);
    expect(preview.route(world, 0, 1)).toBe(route);
    expect(preview.route(world, 1, 1)).toEqual([]);
    expect(preview.route(world, 1, 0)).toEqual([{ x: 2.5, y: 8.5 }]);
  });

  it('does not preview orders in water and invalidates the previous world', () => {
    const preview = new ScoutPreview();
    expect(preview.route(world, 0, 2)).toBeNull();
    const island = { ...provinces[0]!, neighbors: [] };
    const nextWorld = { ...world, provinces: [island, ...provinces.slice(1)] };
    expect(preview.route(world, 0, 1)).not.toBeNull();
    expect(preview.route(nextWorld, 0, 1)).toBeNull();
  });
});

it('shows the same hire restrictions as the scout simulation', () => {
  const economy = newEconomy(world, [0]);
  const scouts = newScouts();
  expect(scoutHireError(economy, scouts, 0)).toBeNull();
  const sparse = { ...economy, provinces: economy.provinces.map((entry) => ({ ...entry, pop: 2 })) };
  const full = { list: [scout, { ...scout, id: 2 }], nextId: 3 };
  for (const [eco, roster, province] of [
    [economy, scouts, 1], [{ ...economy, food: 2999 }, scouts, 0], [sparse, scouts, 0], [economy, full, 0],
  ] as const) {
    expect(scoutHireError(eco, roster, province)).toBe(hireScout(eco, roster, province, 0));
  }
});
