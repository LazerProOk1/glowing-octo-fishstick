import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newClock } from '../../src/game/clock';
import { newEconomy } from '../../src/game/economy';
import { sendSettlers, stepSettlers, type Settlers } from '../../src/game/settlers';
import { orderRelocation, stepRelocations } from '../../src/game/relocation';
import { startVisibility } from '../../src/game/visibility';
import { t } from '../../src/i18n/ru';
import type { MapView } from '../../src/render/MapView';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { SessionOrders } from '../../src/ui/sessionOrders';
import type { ProvinceTooltip } from '../../src/ui/tooltip';

const provinces: Province[] = [[1], [0, 2], [1]].map((neighbors, id) => ({
  id, neighbors, biome: 'plains', isLand: true, water: null, center: { x: id, y: 0 },
  cellCount: 320, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('orders'), biomes: BASE_BIOMES, provinces } as World;

function setup(food = 60_000) {
  const hint = { textContent: '', hidden: true } as HTMLElement;
  const state = {
    world, clock: newClock(), eco: { ...newEconomy(world, [0]), food },
    vis: startVisibility(world, [0]),
    scouts: { list: [{ id: 1, province: 0, next: null, progress: 0, path: [], target: null, auto: true }], nextId: 2 },
    settlers: [] as Settlers[], tribes: [], armies: [], owners: null,
  };
  const map = { setOrdering: vi.fn(), setSettleMarks: vi.fn(), setScouts: vi.fn(), setScoutPaths: vi.fn() };
  const tooltip = { setOrderInfo: vi.fn() } as unknown as ProvinceTooltip;
  const departureError = vi.fn();
  const armyHint = vi.fn();
  const orders: SessionOrders = new SessionOrders(hint, map as unknown as MapView, tooltip, {
    state: () => state,
    clearArmyHint: vi.fn(), refresh: vi.fn(), armyHint, drawArmy: vi.fn(), departureError,
    commit: (outcome) => {
      if (outcome.settlers) state.settlers = outcome.settlers;
      orders.set(null);
      if (outcome.eco) state.eco = outcome.eco;
    },
  });
  return { orders, hint, state, map, departureError, armyHint };
}

afterEach(() => vi.useRealTimers());

describe('session order lifecycle', () => {
  it('removes both travel markers and their routes once the real groups arrive', () => {
    const { orders, state, map } = setup();
    state.eco = { ...newEconomy(world, [0, 1]), authority: 5000, wood: 20000 };
    state.vis = startVisibility(world, [0, 1]);
    const sent = sendSettlers(state.eco, world, state.vis, [], 0, 2, 0);
    if (typeof sent === 'string') throw Error(sent);
    const moving = orderRelocation(sent.eco, world, { home: 1, target: 0, requested: 10, allowOvercrowding: true }, 0);
    if (typeof moving === 'string') throw Error(moving);
    state.eco = moving;
    state.settlers = sent.groups;
    orders.draw();
    expect(map.setScouts).toHaveBeenLastCalledWith(expect.arrayContaining([
      expect.objectContaining({ kind: 'settlers', id: -1 }),
      expect.objectContaining({ kind: 'settlers', id: -8 }),
    ]));
    expect(map.setScoutPaths.mock.lastCall?.[0]).toHaveLength(2);
    for (let tick = 1; tick <= 30; tick++) {
      const settled = stepSettlers(state.eco, world, state.vis, state.settlers, tick);
      state.eco = stepRelocations(settled.eco, world, tick).eco;
      state.settlers = settled.groups;
    }
    expect(state.settlers).toEqual([]);
    expect(state.eco.relocationGroups).toEqual([]);
    orders.syncTravel();
    expect(map.setScouts).toHaveBeenLastCalledWith([expect.objectContaining({ id: 1 })]);
    expect(map.setScoutPaths).toHaveBeenLastCalledWith([]);
    const calls = map.setScouts.mock.calls.length;
    orders.syncTravel();
    expect(map.setScouts).toHaveBeenCalledTimes(calls);
  });

  it('updates administrative marks only on transitions and restores them after an order', () => {
    const { orders, map } = setup();
    const marks = Uint8Array.of(16, 0, 0);
    orders.setLandsMarks(marks);
    expect(map.setSettleMarks).toHaveBeenLastCalledWith(marks);
    const calls = map.setSettleMarks.mock.calls.length;
    orders.draw(); orders.draw();
    expect(map.setSettleMarks).toHaveBeenCalledTimes(calls);
    orders.lead(1);
    expect(map.setSettleMarks).toHaveBeenLastCalledWith(null);
    const next = Uint8Array.of(32, 0, 0);
    orders.setLandsMarks(next);
    expect(orders.order).toEqual({ kind: 'scout', id: 1 });
    orders.set(null);
    expect(map.setSettleMarks).toHaveBeenLastCalledWith(next);
    orders.setLandsRoute([0, 1]);
    expect(map.setScoutPaths).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ preview: true })]));
    orders.setLandsRoute([]);
    orders.setLandsMarks(null);
    expect(map.setScoutPaths).toHaveBeenLastCalledWith([]);
    expect(map.setSettleMarks).toHaveBeenLastCalledWith(null);
  });

  it('cancels the actual scout order without changing its auto setting', () => {
    const { orders, hint, state, armyHint } = setup();
    orders.lead(1);
    expect(orders.order).toEqual({ kind: 'scout', id: 1 });
    expect(hint.textContent).toContain(t('scout.manualAutoHint'));
    orders.issue(orders.order!, 2);
    expect(hint.textContent).toBe(t('scout.noKnownRoute'));
    expect(armyHint).not.toHaveBeenCalled();
    orders.lead(1);
    expect(orders.order).toBeNull();
    expect(state.scouts.list[0]?.auto).toBe(true);
    expect(hint.hidden).toBe(true);
  });

  it('routes departure errors to the province panel without disturbing another map order', () => {
    vi.useFakeTimers();
    const { orders, hint, departureError } = setup(0);
    orders.lead(1);
    const before = hint.textContent;
    orders.issue({ kind: 'settlers', home: 0 }, 1, 'departure');
    expect(departureError).toHaveBeenCalledWith(t('settle.noFood'));
    expect(hint.textContent).toBe(before);
    vi.advanceTimersByTime(4_000);
    expect(hint.textContent).toBe(before);
    expect(orders.order).toEqual({ kind: 'scout', id: 1 });
  });

  it('keeps origin-first errors on the map and clears their timer on the next order', () => {
    vi.useFakeTimers();
    const { orders, hint, departureError } = setup(0);
    orders.set({ kind: 'settlers', home: 0 });
    orders.issue(orders.order!, 1);
    expect(hint.textContent).toBe(t('settle.noFood'));
    expect(departureError).not.toHaveBeenCalled();
    orders.lead(1);
    const before = hint.textContent;
    vi.advanceTimersByTime(4_000);
    expect(hint.textContent).toBe(before);
  });

  it('draws a successful target-first departure even while the clock is paused', () => {
    const { orders, state, map } = setup();
    expect(state.clock.paused).toBe(true);
    orders.issue({ kind: 'settlers', home: 0 }, 1, 'departure');
    expect(state.settlers).toHaveLength(1);
    expect(map.setScouts).toHaveBeenLastCalledWith(expect.arrayContaining([
      expect.objectContaining({ kind: 'settlers', id: -1 }),
    ]));
  });
});
