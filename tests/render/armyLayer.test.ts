import { describe, expect, it } from 'vitest';
import { battlePulse, layoutArmies, type ArmyViewLike } from '../../src/render/armyLayer';

const world = { provinces: [{ center: { x: 0, y: 0 } }, { center: { x: 10, y: 0 } }, { center: { x: 0, y: 20 } }] } as never;
const army = (id: number, province: number, extra: Partial<ArmyViewLike> = {}): ArmyViewLike => ({
  id, owner: 1, province, warriors: 10, path: [], progress: 0, battle: null, occupyProgress: 0, ...extra,
});

describe('layoutArmies', () => {
  it('interpolates a marching army between province centres', () => {
    const { figures } = layoutArmies(world, [army(1, 0, { path: [1, 2], progress: 0.25 })], () => 0x123456, null);
    expect(figures[0]).toMatchObject({ id: 1, x: 3, y: 0.5, ink: 0x123456, offset: 0 });
  });

  it('does not move an army in battle and marks the battle province once', () => {
    const views = [army(1, 2, { battle: 7, path: [1], progress: 0.5 }), army(2, 2, { owner: 3, battle: 7 })];
    const { figures, battles } = layoutArmies(world, views, () => 0, 2);
    expect(figures.map((f) => [f.x, f.y])).toEqual([[0.5, 20.5], [0.5, 20.5]]);
    expect(battles).toEqual([{ x: 0.5, y: 20.5 }]);
    expect(figures.map((f) => f.selected)).toEqual([false, true]);
  });

  it('spreads armies sharing a province symmetrically, ordered by id', () => {
    const { figures } = layoutArmies(world, [army(5, 0), army(2, 0), army(9, 0)], () => 0, null);
    expect(figures.map((f) => f.id)).toEqual([2, 5, 9]);
    expect(figures[0]!.offset).toBe(-figures[2]!.offset);
    expect(figures[1]!.offset).toBe(0);
  });

  it('clamps progress and occupation to 0..1', () => {
    const { figures } = layoutArmies(world, [army(1, 0, { path: [1], progress: 3, occupyProgress: 2 })], () => 0, null);
    expect(figures[0]).toMatchObject({ x: 10.5, occupy: 1 });
  });
});

describe('battlePulse', () => {
  it('breathes gently around 1', () => {
    for (const ms of [0, 400, 800, 1200]) {
      expect(battlePulse(ms)).toBeGreaterThanOrEqual(0.92);
      expect(battlePulse(ms)).toBeLessThanOrEqual(1.08);
    }
  });
});
