import { describe, expect, it } from 'vitest';
import type { ArmyView } from '../../src/game/armies';
import { VISIBLE, EXPLORED } from '../../src/game/visibility';
import { layoutArmies } from '../../src/render/armyLayer';
import { ArmyRender, armyInk, visibleArmyViews } from '../../src/ui/armyRender';

const view = (id: number, owner: number, province: number): ArmyView => ({
  id, owner, province, warriors: 10, task: 'defend', target: null, path: [], progress: 0, battle: null, occupyProgress: 0,
});

describe('visibleArmyViews', () => {
  const vis = new Uint8Array([VISIBLE, EXPLORED, 0]);
  const views = [view(1, 1, 2), view(2, 2, 0), view(3, 2, 1), view(4, 3, 2)];

  it('keeps own armies and AI armies only on provinces visible now', () => {
    expect(visibleArmyViews(views, vis).map((v) => v.id)).toEqual([1, 2]);
  });

  it('shows everything with the fog off', () => {
    expect(visibleArmyViews(views, vis, true)).toHaveLength(4);
  });
});

describe('armyInk', () => {
  it('gives the player and each tribe a distinct ink', () => {
    const ink = armyInk([{ id: 2, colour: 0 }, { id: 3, colour: 1 }]);
    expect(new Set([ink(1), ink(2), ink(3)]).size).toBe(3);
  });
});

describe('ArmyRender', () => {
  it('shows gathering separately and drops the map occupation ring when the progress resets', () => {
    const army = view(1, 1, 0);
    const layout = (v: ArmyView) => layoutArmies({ provinces: [] }, [v], () => 0, null).figures[0];
    expect(layout({ ...army, gathering: true })).toMatchObject({ gathering: true, occupy: 0 });
    expect(layout({ ...army, occupyProgress: 19 / 20 })).toMatchObject({ gathering: false, occupy: 19 / 20 });
    expect(layout(army)).toMatchObject({ gathering: false, occupy: 0 });
  });

  it('drops a selection whose army is gone and clears the view', () => {
    const calls: unknown[] = [];
    const render = new ArmyRender(() => ({
      setArmies: (views, _c, selected) => calls.push(['armies', views.length, selected]),
      setArmyPath: (path) => calls.push(['path', path]),
    }));
    render.selectArmy(5);
    const world = { provinces: [] } as never;
    const clock = { tick: 0, speed: 2, carryMs: 0 } as never;
    render.draw(world, clock, [], null, [], false);
    expect(render.selectedArmy).toBeNull();
    render.clear();
    expect(calls).toEqual([['armies', 0, null], ['path', null], ['armies', 0, null], ['path', null]]);
  });
});
