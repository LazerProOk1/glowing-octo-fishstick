import { describe, expect, it } from 'vitest';
import { currentSeason, WAY_SEASON_PERCENT } from '../../src/game/economy';
import { seasonOfMonth } from '../../src/game/seasons';

describe('seasons', () => {
  it.each([
    [1, 'winter'], [2, 'winter'], [3, 'spring'], [4, 'spring'],
    [5, 'spring'], [6, 'summer'], [7, 'summer'], [8, 'summer'],
    [9, 'autumn'], [10, 'autumn'], [11, 'autumn'], [12, 'winter'],
  ])('maps month %i to %s', (month, season) => {
    expect(seasonOfMonth(month)).toBe(season);
  });

  it('uses the season of the month that just started at each calendar boundary', () => {
    expect(currentSeason(91)).toBe('spring');
    expect(currentSeason(92)).toBe('summer');
    expect(currentSeason(183)).toBe('summer');
    expect(currentSeason(184)).toBe('autumn');
    expect(currentSeason(274)).toBe('autumn');
    expect(currentSeason(275)).toBe('winter');
    expect(currentSeason(364)).toBe('winter');
    expect(currentSeason(365)).toBe('spring');
  });

  it('uses the planned food percentages for every way and season', () => {
    expect(WAY_SEASON_PERCENT).toEqual({
      fields: { winter: 0, spring: 30, summer: 70, autumn: 400 },
      herds: { winter: 80, spring: 100, summer: 100, autumn: 100 },
      forage: { winter: 40, spring: 100, summer: 130, autumn: 90 },
      fish: { winter: 60, spring: 130, summer: 110, autumn: 120 },
    });
  });
});
