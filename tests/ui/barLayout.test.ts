import { describe, expect, it } from 'vitest';
import { crowded } from '../../src/ui/barLayout';

describe('crowded', () => {
  it('detects overlap and near-touch', () => {
    expect(crowded({ left: 100, right: 300 }, { left: 10, right: 120 })).toBe(true);
    expect(crowded({ left: 100, right: 300 }, { left: 10, right: 95 })).toBe(true);
  });
  it('leaves room when far apart', () => {
    expect(crowded({ left: 500, right: 900 }, { left: 10, right: 480 })).toBe(false);
  });
});
