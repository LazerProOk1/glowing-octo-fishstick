import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy, type Economy } from '../../src/game/economy';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { goalsModel } from '../../src/ui/goalsCard';

const provinces: Province[] = Array.from({ length: 3 }, (_, id) => ({
  id, neighbors: [], biome: 'plains', isLand: true, water: null, center: { x: id, y: 0 },
  cellCount: 100, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
const eco = (patch: Partial<Economy> = {}): Economy => ({ ...newEconomy(world, []), ...patch });

describe('goalsModel', () => {
  it('shows the header and the three first goals with progress', () => {
    const model = goalsModel(eco({ provinces: [{ id: 0, pop: 212, carry: 0, slots: [null], way: 'fields' }] }), world);
    expect(model.header).toBe('Летопись · 0/10');
    expect(model.rows.map(({ id }) => id)).toEqual(['firstWinter', 'pop250', 'granary']);
    expect(model.rows[1]?.progress).toBe('212 / 250');
    expect(model.rows[0]?.progress).toBe('0 / 1');
    expect(model.rows.every(({ done }) => !done)).toBe(true);
  });

  it('moves on to the next goals as goals are done', () => {
    const model = goalsModel(eco({ goalsDone: ['firstWinter', 'pop250'] }), world);
    expect(model.header).toBe('Летопись · 2/10');
    expect(model.rows.map(({ id }) => id)).toEqual(['granary', 'secondVillage', 'firstFind']);
  });

  it('keeps a flashing goal on top as done, at full progress', () => {
    const model = goalsModel(eco({ goalsDone: ['firstWinter'] }), world, ['firstWinter']);
    expect(model.rows.map(({ id, done }) => [id, done])).toEqual([
      ['firstWinter', true], ['pop250', false], ['granary', false], ['secondVillage', false],
    ]);
    expect(model.rows[0]?.progress).toBe('1 / 1');
  });
});
