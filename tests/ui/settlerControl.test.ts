import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy } from '../../src/game/economy';
import type { SettleError } from '../../src/game/settlers';
import { UNKNOWN, startVisibility } from '../../src/game/visibility';
import { t } from '../../src/i18n/ru';
import { MARK_DIM, MARK_VALID } from '../../src/render/provinceState';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import {
  SettleMode, SettlePreview, settleCard, settleFacts, settleHint, settleMarks, settleTooltip, settlerMarker,
} from '../../src/ui/settlerControl';

const provinces: Province[] = [[1], [0, 2, 3], [1], [1]].map((neighbors, id) => ({
  id, neighbors, center: { x: id * 10, y: 0 }, biome: id === 2 ? 'forest' : id === 3 ? 'coast' : 'plains',
  isLand: id !== 3, water: id === 3 ? 'sea' : null, cellCount: 320, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('settler-control'), provinces, biomes: BASE_BIOMES } as World;

describe('settler guidance', () => {
  it('shows the hint only during settlement targeting, including from province zero', () => {
    expect(settleHint(null)).toBeNull();
    expect(settleHint(0)).toBe(t('settle.hint'));
  });

  it('shows a translated reason for every settlement error and hides the line without a target', () => {
    const errors: SettleError[] = ['notOwn', 'noPeople', 'noFood', 'noWood', 'noAuthority', 'busy',
      'notLand', 'owned', 'unknown', 'barren', 'notAdjacent', 'unreachable'];
    for (const error of errors) {
      const reason = settleTooltip({ error });
      expect(reason).toBeTruthy();
      expect(reason).toBe(t(`settle.${error}`));
    }
    expect(settleTooltip(null)).toBeNull();
  });

  it('shows actual travel days for a valid path, but not once the target or departure is invalid', () => {
    const eco = newEconomy(world, [0, 1]);
    const vis = startVisibility(world, [0, 1]);
    const preview = new SettlePreview();
    const valid = preview.target(world, eco, vis, [], 0, 2);
    expect(valid).toEqual({ points: [{ x: 0.5, y: 0.5 }, { x: 10.5, y: 0.5 }, { x: 20.5, y: 0.5 }], days: 16 });
    expect(settleTooltip(valid)).toBe(t('settle.days').replace('{n}', '16'));
    expect(preview.target(world, eco, vis, [], 0, 2)).toBe(valid);
    expect(preview.target(world, { ...eco, wood: 0 }, vis, [], 0, 2)).toEqual({ error: 'noWood' });
    expect(preview.target(world, eco, vis, [], 0, 3)).toEqual({ error: 'notLand' });
    const hidden = vis.slice();
    hidden[2] = UNKNOWN;
    expect(preview.target(world, eco, hidden, [], 0, 2)).toEqual({ error: 'unknown' });
    const disconnected = { ...world, provinces: [{ ...provinces[0]!, neighbors: [] }, ...provinces.slice(1)] };
    expect(preview.target(disconnected, eco, vis, [], 0, 2)).toEqual({ error: 'unreachable' });
  });

  it('moves the settler marker at settler speed and points its remaining path to the target', () => {
    const eco = newEconomy(world, [0, 1]);
    const group = { home: 0, province: 1, next: 2, progress: 4, path: [], target: 2 };
    expect(settlerMarker(world, eco, group, 1)).toEqual({
      token: { id: -1, kind: 'settlers', x: 15.5, y: 0.5, lift: 0.5, selected: false },
      path: { points: [{ x: 15.5, y: 0.5 }, { x: 20.5, y: 0.5 }], preview: false },
    });
  });

  it('shows authority upkeep change as a negative cost once above the free limit', () => {
    const two = newEconomy(world, [0, 1]);
    expect(settleFacts(world, two, 2).rows.find((row) => row.label === 'Содержание власти')?.amount).toBe('0/мес.');

    const three = newEconomy(world, [0, 1, 2]);
    const upkeepRow = settleCard(world, three, 3, 10).rows.find((row) => row.label === 'Содержание власти');
    expect(upkeepRow?.amount).toBe('−0,4/мес.');
  });

  it('dims tribe-occupied provinces in settleMarks and shows custom rejectText temporarily', () => {
    vi.useFakeTimers();
    const eco = newEconomy(world, [0]);
    const vis = startVisibility(world, [0]);
    const owners = Int16Array.of(1, 2, 0, 0);
    const marks = settleMarks(world, eco, vis, owners);
    expect(marks[1]).toBe(MARK_DIM);
    expect(marks[2]).toBe(MARK_DIM);
    // When unowned, province 1 is valid:
    expect(settleMarks(world, eco, vis)[1]).toBe(MARK_VALID);

    const hint = { textContent: t('settle.hint'), hidden: false } as unknown as HTMLElement;
    const mode = new SettleMode(hint);
    mode.rejectText('Занято: Велгоры');
    expect(hint.textContent).toBe('Занято: Велгоры');
    vi.advanceTimersByTime(4000);
    expect(hint.textContent).toBe(t('settle.hint'));
  });
});

afterEach(() => vi.useRealTimers());
