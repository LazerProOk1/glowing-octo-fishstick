import { describe, expect, it } from 'vitest';
import { currentSeason } from '../../src/game/economy';
import { SEASON_FOOD_PERCENT, seasonOfMonth } from '../../src/game/seasons';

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

  it('uses the planned food percentages', () => {
    expect(SEASON_FOOD_PERCENT).toEqual({ winter: 40, spring: 100, summer: 120, autumn: 130 });
  });
});
