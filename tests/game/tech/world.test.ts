import { describe, expect, it } from 'vitest';
import { newResearch, selectResearch } from '../../../src/game/tech/state';
import { stepResearchWorld, type ResearchWorldOwner } from '../../../src/game/tech/world';
import type { ResearchContact } from '../../../src/game/tech/diffusion';
import type { ResearchAiInputs } from '../../../src/game/tech/ai';

const inputs: ResearchAiInputs = {
  population: 160, operationalHouses: 0, famine: false, unrest: false, counts: {},
  foodForecastMonths: 12, authorityBalance: 0, atWar: false, immediateThreat: false,
  recentPopulationLosses: false, newSevereCrisis: false, applicable: [],
};
const edge: ResearchContact = { a: 1, b: 2, met: true, landBorder: true, relation: 'peace', friendly: true };

describe('pure world research pass', () => {
  it('uses pre-discovery discounts, post-discovery observations and next-month AI orders', () => {
    const source = selectResearch(newResearch(), 'economy', 'S04')!;
    source.progress.S04 = 9999;
    const owners: ResearchWorldOwner[] = [
      { id: 2, kind: 'ai', inputs, state: source },
      { id: 1, kind: 'player', inputs, state: newResearch() },
    ];
    const before = structuredClone(owners);
    const first = stepResearchWorld(owners, [edge], 1, 30);
    expect(first).toEqual(stepResearchWorld([...owners].reverse(), [{ ...edge, a: 2, b: 1 }], 1, 30));
    expect(owners).toEqual(before);
    expect(first.discoveries).toEqual([{ ownerId: 2, technology: 'S04', tick: 30 }]);
    expect(first.owners[0]?.state.diffusion.S04).toBeUndefined();
    expect(first.owners[0]?.state.intelligence[0]?.completed).toContain('S04');
    expect(first.owners[0]?.state.active.economy).toBeNull();
    expect(first.owners[1]?.state.active.economy).not.toBeNull();
    expect(first.owners[1]?.state.progress).toEqual({});
    const second = stepResearchWorld(first.owners, [edge], 2, 60);
    expect(second.owners[0]?.state.diffusion.S04).toBe(2);
    expect(Object.keys(second.owners[1]!.state.progress).length).toBeGreaterThan(0);
  });

  it('emits an era change and a completion together', () => {
    const state = newResearch();
    state.completed = { S01: 1, S02: 2, S03: 3, S04: 4, S08: 5 };
    const active = selectResearch(state, 'economy', 'B01')!;
    active.progress.B01 = 17999;
    const result = stepResearchWorld([{ id: 1, kind: 'player', inputs, state: active }], [], 1, 30);
    expect(result.discoveries).toEqual([{ ownerId: 1, technology: 'B01', tick: 30 }]);
    expect(result.eraChanges).toEqual([{ ownerId: 1, era: 'bronze', tick: 30 }]);
  });
});
