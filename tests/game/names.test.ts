import { describe, expect, it } from 'vitest';
import { provinceName } from '../../src/game/names';

describe('provinceName', () => {
  const namesFor = (seed: string) => Array.from({ length: 200 }, (_, id) => provinceName(seed, id));

  it('repeats the same names for the same seed and ids', () => {
    const names = namesFor('worldbox');
    expect(namesFor('worldbox')).toEqual(names);
    expect(namesFor('another world')).not.toEqual(names);
  });

  it.each(['worldbox', 'Русь', '1'])('generates diverse Cyrillic names for seed %s', (seed) => {
    const names = namesFor(seed);
    expect(new Set(names).size).toBeGreaterThanOrEqual(150);
    for (const name of names) {
      expect(name).toMatch(/^[А-ЯЁ][а-яё]{2,11}$/);
      const vowels = name.match(/[аеёиоуыэюя]/gi)?.length ?? 0;
      expect(vowels).toBeGreaterThanOrEqual(2);
      expect(vowels).toBeLessThanOrEqual(3);
    }
  });
});
