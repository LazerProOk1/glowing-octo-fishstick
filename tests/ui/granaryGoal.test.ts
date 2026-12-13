import { describe, expect, it } from 'vitest';
import { cancelConstruction, queueBuilding, stepConstruction } from '../../src/game/construction';
import { newEconomy } from '../../src/game/economy';
import { goalProgress } from '../../src/game/goals';
import { granaryGuide } from '../../src/ui/buildMenu';
import { goalViews } from '../../src/ui/chronicleModel';
import { line } from '../game/saveFixtures';

const world = line(3);
function queued() {
  const eco = { ...newEconomy(world, [0]), wood: 20000 };
  const farm = queueBuilding(eco, world, 0, 0, 'farm');
  if (typeof farm === 'string') throw Error(farm);
  const granary = queueBuilding(farm, world, 0, 1, 'granary');
  if (typeof granary === 'string') throw Error(granary);
  return { farm, granary };
}

describe('first granary guidance with the daily queue', () => {
  it('points to a queueable slot even while another building is being built', () => {
    const { farm } = queued();
    expect(granaryGuide(farm, world)).toEqual({ province: 0, slot: 1, kind: 'choose' });
    expect(goalViews(farm, world)[0]?.id).toBe('granary');
  });

  it('shows waiting and real work progress, then grants the reward on the completion day only', () => {
    const { granary } = queued();
    const view = (eco: typeof granary) => goalViews(eco, world).find(g => g.id === 'granary');
    expect(granaryGuide(granary, world)).toEqual({ province: 0, slot: 1, kind: 'working' });
    expect(view(granary)).toMatchObject({ progress: 'В очереди', ratio: 0 });
    expect(goalProgress(granary, world, 'granary')).toEqual({ value: 0, target: 1 });
    let eco = granary;
    for (let tick = 1; tick <= 105; tick++) eco = stepConstruction(eco, tick);
    expect(view(eco)).toMatchObject({ progress: '50%', ratio: 0.5 });
    expect(eco.goalsDone).not.toContain('granary');
    expect(view(cancelConstruction(eco, 2))?.progress).toBe('0 / 1');
    for (let tick = 106; tick <= 150; tick++) eco = stepConstruction(eco, tick);
    expect(eco.goalsDone).toContain('granary');
    expect(eco.authority).toBe(granary.authority + 300);
    expect(eco.events.filter(e => e.kind === 'goalDone')).toEqual([{ kind: 'goalDone', tick: 150, goal: 'granary' }]);
    expect(granaryGuide(eco, world)).toBeNull();
    expect(view(eco)).toBeUndefined();
    expect(stepConstruction(eco, 151)).toBe(eco);
  });
});
