import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newClock } from '../../src/game/clock';
import { newEconomy } from '../../src/game/economy';
import { hireScout, newScouts, orderScout, type Scout } from '../../src/game/scouts';
import { EXPLORED, UNKNOWN, VISIBLE } from '../../src/game/visibility';
import type { ScoutPath } from '../../src/render/scoutLayer';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { ScoutPreview, dayFraction, scoutHireError, scoutPosition, scoutTokens } from '../../src/ui/scoutControl';
import { orderHintText, resolveOrderClick, type OrderClickInput } from '../../src/ui/sessionUnits';
import { SettleMode } from '../../src/ui/settlerControl';

const locations: Omit<Province, 'cellCount' | 'coastal' | 'lakeside'>[] = [
  { id: 0, center: { x: 2, y: 8 }, neighbors: [1], biome: 'plains', isLand: true, water: null },
  { id: 1, center: { x: 12, y: 18 }, neighbors: [0, 2], biome: 'forest', isLand: true, water: null },
  { id: 2, center: { x: 22, y: 28 }, neighbors: [1], biome: 'coast', isLand: false, water: 'sea' },
];
const provinces = locations.map((province) => ({ ...province, cellCount: 100, coastal: false, lakeside: false }));
const world = { params: defaultParams('scout-control'), provinces, biomes: BASE_BIOMES } as World;
const scout: Scout = { id: 1, province: 0, next: null, progress: 0, path: [], target: null, auto: false };
const known = Uint8Array.of(VISIBLE, EXPLORED, UNKNOWN);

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
    const route = preview.route(world, 0, 1, known);
    expect(route).toEqual([{ x: 12.5, y: 18.5 }]);
    expect(preview.route(world, 0, 1, known)).toBe(route);
    expect(preview.route(world, 1, 1, known)).toEqual([]);
    expect(preview.route(world, 1, 0, known)).toEqual([{ x: 2.5, y: 8.5 }]);
  });

  it('does not preview orders in water and invalidates the previous world', () => {
    const preview = new ScoutPreview();
    expect(preview.route(world, 0, 2, Uint8Array.of(VISIBLE, EXPLORED, EXPLORED))).toBeNull();
    const island = { ...provinces[0]!, neighbors: [] };
    const nextWorld = { ...world, provinces: [island, ...provinces.slice(1)] };
    expect(preview.route(world, 0, 1, known)).not.toBeNull();
    expect(preview.route(nextWorld, 0, 1, known)).toBeNull();
  });

  it('does not preview or accept routes through fog, even to a known destination', () => {
    const land = { ...world, provinces: [
      ...provinces.slice(0, 2), { ...provinces[2]!, isLand: true, water: null, biome: 'plains' },
    ] };
    const preview = new ScoutPreview();
    const scouts = { list: [{ ...scout, auto: true }], nextId: 2 };
    const gap = Uint8Array.of(VISIBLE, UNKNOWN, EXPLORED);
    expect(preview.route(land, 0, 2, gap)).toBeNull();
    expect(orderScout(scouts, land, 1, 2, gap)).toBeNull();
    expect(preview.route(land, 0, 2, known)).toBeNull();
    expect(orderScout(scouts, land, 1, 2, known)).toBeNull();
    expect(scouts.list[0]?.auto).toBe(true);

    const revealed = Uint8Array.of(VISIBLE, EXPLORED, EXPLORED);
    expect(preview.route(land, 0, 2, revealed)).toHaveLength(2);
    expect(orderScout(scouts, land, 1, 2, revealed)?.list[0]).toMatchObject({ auto: false, target: 2 });
  });

  it('draws the known part of an automatic route without tracing the hidden target', () => {
    const paths: ScoutPath[] = [];
    const scouts = { list: [{ ...scout, auto: true, next: 1, path: [2], target: 2 }], nextId: 2 };
    scoutTokens(world, null, scouts, { fraction: 0, selected: 1, hovered: 2, vis: known }, new ScoutPreview(), paths);
    expect(paths).toEqual([{ points: [{ x: 2.5, y: 8.5 }, { x: 12.5, y: 18.5 }], preview: false }]);
  });
});

it('keeps auto and manual target selection on an invalid click, and hands over only on a valid order', () => {
  const scouts = { list: [{ ...scout, auto: true }], nextId: 2 };
  const input: OrderClickInput = {
    order: { kind: 'scout', id: 1 }, target: 2, world, eco: null, vis: known,
    scouts, clock: null, settlers: [], tribes: [], armies: [], settleMode: new SettleMode({ textContent: '' } as HTMLElement),
  };
  expect(orderHintText(input.order)).toContain('Ручной приказ');
  expect(resolveOrderClick(input)).toMatchObject({ kind: 'hint' });
  expect(scouts.list[0]?.auto).toBe(true);
  expect(resolveOrderClick({ ...input, target: 1 })).toMatchObject({
    kind: 'done', scouts: { list: [{ auto: false, target: 1 }] },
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
