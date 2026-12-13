import { describe, expect, it } from 'vitest';
import { abandonProvince } from '../../src/game/abandonment';
import { authorityCap, newEconomy, stepEconomy, totalPop } from '../../src/game/economy';
import { orderRelocation, stepRelocations } from '../../src/game/relocation';
import { sendSettlers, settlerDays, stepSettlers } from '../../src/game/settlers';
import { startVisibility } from '../../src/game/visibility';
import { layoutArmies } from '../../src/render/armyLayer';
import { gainAmount, gainText } from '../../src/ui/constructionElements';
import { constructionModel } from '../../src/ui/constructionModel';
import { defaultRelocationCount } from '../../src/ui/relocationDialogModel';
import { resourceBarModel } from '../../src/ui/resourceBar';
import { line } from '../game/saveFixtures';

const world = line(5);

describe('novice playtest numbers', () => {
  it('starts relocation with a modest quarter, never below the resident reserve', () => {
    expect(defaultRelocationCount(69)).toBe(17);
    expect(defaultRelocationCount(90)).toBe(22);
    expect(defaultRelocationCount(16)).toBe(1);
    expect(defaultRelocationCount(15)).toBe(0);
    expect(defaultRelocationCount(0)).toBe(0);
  });

  it('does not lose civilians from the top counter when either type of group departs', () => {
    const eco = { ...newEconomy(world, [0, 1]), authority: 5000, wood: 20000 };
    const vis = startVisibility(world, [0, 1]);
    const sent = sendSettlers(eco, world, vis, [], 0, 2, 0);
    if (typeof sent === 'string') throw Error(sent);
    const moving = orderRelocation(sent.eco, world, { home: 1, target: 0, requested: 10, allowOvercrowding: true }, 0);
    if (typeof moving === 'string') throw Error(moving);
    expect(totalPop(moving)).toBe(105);
    const population = resourceBarModel(moving, world, 0, 0, sent.groups)[0]!;
    expect(population.value).toBe('130');
    expect(population.card?.note).toContain('В пути: 25');
    expect(population.card?.note).toContain('В поселениях: 105');
    let after = moving;
    for (let tick = 1; tick <= settlerDays(world, 0); tick++) after = stepRelocations(after, world, tick).eco;
    const arrived = stepSettlers(after, world, vis, sent.groups.map(g => ({ ...g, province: 1, next: 2, path: [], progress: settlerDays(world, 2) - 1 })), 10);
    expect(arrived.groups).toEqual([]);
    expect(arrived.eco.relocationGroups).toEqual([]);
    expect(resourceBarModel(arrived.eco, world, 10, 0, arrived.groups)[0]?.value).toBe('130');
    expect(resourceBarModel(arrived.eco, world, 10, 0, arrived.groups)[0]?.card?.note ?? '').not.toContain('В пути:');
  });

  it('explains the 88/80 authority overflow after releasing a settlement and the next monthly clamp', () => {
    const eco = { ...newEconomy(world, [0, 1, 2, 3]), authority: 9000 };
    const result = abandonProvince({ eco, tribes: [], armies: [], battles: [], settlers: [] }, world, 1, 3, 0);
    if (typeof result === 'string') throw Error(result);
    expect(result.eco.authority).toBe(8800);
    expect(authorityCap(result.eco)).toBe(8000);
    const shown = resourceBarModel(result.eco, world, 0).at(-1)!;
    expect(shown).toMatchObject({ value: '88', cap: ' / 80', delta: 'сверх предела' });
    expect(shown.card?.note).toContain('лишняя власть');
    expect(shown.card?.note).toContain('следующем месяце');
    expect(stepEconomy(result.eco, world, 31, false).authority).toBe(8000);
  });

  it('names the current season on a farm estimate instead of implying a flat monthly gain', () => {
    const eco = newEconomy(world, [0]);
    eco.provinces[0] = { ...eco.provinces[0]!, way: 'fields' };
    const winter = constructionModel({ eco: { ...eco, season: 'winter' }, world, armies: [], tribes: [] }, 'farm').rows[0]!.gain;
    const summer = constructionModel({ eco: { ...eco, season: 'summer' }, world, armies: [], tribes: [] }, 'farm').rows[0]!.gain;
    expect(winter.value).toBe(0);
    expect(summer.value).toBeGreaterThan(0);
    expect(winter.annualFood).toBe(summer.annualFood);
    expect(winter.annualFood).toBeGreaterThan(summer.value * 12);
    expect(gainText(winter)).toBe('Еда в месяц (зима): 0');
    expect(gainAmount(22863)).toBe('+229');
    expect(gainAmount(847)).toBe('+8');
    expect(gainText(summer)).toMatch(/^Еда в месяц \(лето\): \+[0-9]+$/);
  });

  it('identifies the numbered badges as military counts, not relocation groups', () => {
    const views = [10, 15].map((warriors, id) => ({ id: id + 1, owner: 1, province: id, warriors, path: [],
      progress: 0, battle: null, occupyProgress: 0 }));
    expect(layoutArmies(world, views, () => 0, null).figures).toMatchObject([
      { warriors: 10, badge: '10 воин.' }, { warriors: 15, badge: '15 воин.' },
    ]);
  });
});
