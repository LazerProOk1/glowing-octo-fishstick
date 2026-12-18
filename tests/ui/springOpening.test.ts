import { describe, expect, it } from 'vitest';
import { scoutOrigin } from '../../src/ui/scoutOrigin';

describe('scout recruitment navigation', () => {
  it('uses the capital when it can spare the scout', () => {
    expect(scoutOrigin({capitalId: 7, provinces: [{id: 3, pop: 90}, {id: 7, pop: 3}]})).toBe(7);
  });
  it('finds another owned settlement when the capital cannot spare anyone', () => {
    expect(scoutOrigin({capitalId: 7, provinces: [{id: 7, pop: 2}, {id: 0, pop: 12}]})).toBe(0);
  });
  it('never sends the player to a lost or nonexistent province', () => {
    expect(scoutOrigin({capitalId: 9, provinces: [{id: 2, pop: 1}]})).toBe(2);
    expect(scoutOrigin({capitalId: 9, provinces: []})).toBeNull();
  });
});
