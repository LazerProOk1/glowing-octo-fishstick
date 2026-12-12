import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy, type Economy } from '../../src/game/economy';
import type { GameEvent } from '../../src/game/events';
import { provinceName } from '../../src/game/names';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { chronicleDate, chronicleLines, feastPreview, goalViews, goalsSummary } from '../../src/ui/chronicleModel';

const provinces: Province[] = Array.from({ length: 3 }, (_, id) => ({
  id, neighbors: id === 0 ? [1] : id === 1 ? [0] : [], biome: 'plains', isLand: true, water: null, center: { x: id, y: 0 },
  cellCount: 100, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('1'), biomes: BASE_BIOMES, provinces } as World;
const eco = (patch: Partial<Economy> = {}): Economy => ({ ...newEconomy(world, []), ...patch });

describe('goalViews', () => {
  it('shows three current goals with a sentence, progress and the reward in words', () => {
    const views = goalViews(eco({ provinces: [{ id: 0, pop: 100, carry: 0, slots: [null], way: 'fields' }] }), world);
    expect(views.map(({ id }) => id)).toEqual(['granary', 'secondVillage', 'firstFind']);
    expect(views[1]).toMatchObject({ progress: '1 / 4', ratio: 0.25, reward: '+5 власти вождя' });
    expect(views[0]?.text).toMatch(/\.$/);
  });

  it('moves on when goals are done and counts them', () => {
    const done = eco({ goalsDone: ['firstWinter', 'pop250'] });
    expect(goalViews(done, world).map(({ id }) => id)).toEqual(['firstFind', 'feastDone', 'pop400']);
    expect(goalsSummary(done)).toEqual({ done: 2, total: 15 });
  });
});

describe('feastPreview', () => {
  it('shows the exact partial gain and hides the promise at the cap', () => {
    const eco = newEconomy(world, [0, 1, 2]);
    expect(feastPreview({ ...eco, authority: 7_800 })).toContain('вырастет на 2.');
    expect(feastPreview({ ...eco, authority: 7_865 })).toContain('вырастет на 1,35.');
    expect(feastPreview({ ...eco, authority: 8_000 })).toBeNull();
  });
});

describe('chronicleLines', () => {
  const events: GameEvent[] = [
    { kind: 'built', tick: 5, province: 0, building: 'farm' },
    { kind: 'settled', tick: 0, province: 1 },
    { kind: 'famine', tick: 400, deaths: 4 },
    { kind: 'goalDone', tick: 410, goal: 'granary' },
  ];

  it('dates by season and year', () => {
    expect(chronicleDate(0)).toBe('Весна 3000 г. до н. э.');
    expect(chronicleDate(300)).toBe('Зима 3000 г. до н. э.');
  });

  it('keeps only key events, newest first, as «date — text»', () => {
    const lines = chronicleLines(events, '1');
    expect(lines.map(({ text }) => text)).toEqual([
      'Цель достигнута: построить амбар.',
      'Пришёл голод: умерло 4 чел.',
      `Основано поселение «${provinceName('1', 1)}».`,
    ]);
    expect(lines[2]?.line).toBe(`Весна 3000 г. до н. э. — Основано поселение «${provinceName('1', 1)}».`);
  });
});
