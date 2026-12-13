import { describe, expect, it } from 'vitest';
import { TECH_IDS, techDef, type TechId } from '../../../src/content/technologies';
import { aiResearchEffort, chooseAiResearch, compareResearchPriority, researchPriority, type ResearchAiInputs } from '../../../src/game/tech/ai';
import { awardFocus } from '../../../src/game/tech/focus';
import { canResearch, eraOf, newResearch, selectResearch } from '../../../src/game/tech/state';
import { stepResearch } from '../../../src/game/tech/speed';
import { deserializeResearch, serializeResearch } from '../../../src/game/tech/save';

const peaceful: ResearchAiInputs = {
  population: 160, operationalHouses: 0, famine: false, unrest: false, counts: {},
  foodForecastMonths: 12, authorityBalance: 100, atWar: false, immediateThreat: false,
  recentPopulationLosses: false, newSevereCrisis: false, applicable: [],
};

describe('AI research orders', () => {
  it('uses the same eligibility and does not invent discoveries or discounts', () => {
    const initial = newResearch();
    const ai = chooseAiResearch(initial, peaceful, 0);
    for (const id of Object.values(ai.active)) {
      expect(id).not.toBeNull();
      expect(canResearch(initial, id!)).toBe(true);
    }
    expect(ai.completed).toEqual({});
    expect(ai.progress).toEqual({});
    expect(ai.diffusion).toEqual({});
    expect(initial.active).toEqual({ economy: null, society: null, warfare: null });
    expect(chooseAiResearch(initial, peaceful, 0)).toEqual(ai);
  });

  it('prioritizes actual needs and applicability, with deterministic tie breaks', () => {
    const initial = newResearch();
    const crisis = { ...peaceful, foodForecastMonths: 2, applicable: ['S04'] as TechId[] };
    expect(researchPriority(initial, crisis, 'S04').score - researchPriority(initial, peaceful, 'S04').score).toBe(80);
    expect(researchPriority(initial, crisis, 'S07').score).toBe(researchPriority(initial, peaceful, 'S07').score);
    expect(researchPriority(initial, { ...peaceful, counts: { farm: 2 } }, 'S04').score
      - researchPriority(initial, peaceful, 'S04').score).toBe(20);
    const a = { id: 'S04' as const, score: 60, work: 100, progress: 5 };
    const b = { id: 'S06' as const, score: 60, work: 100, progress: 5 };
    expect(compareResearchPriority(a, b)).toBeLessThan(0);
    expect(compareResearchPriority(a, { ...b, progress: 6 })).toBeGreaterThan(0);
    expect(compareResearchPriority(a, { ...b, work: 101 })).toBeLessThan(0);
  });

  it('keeps ongoing orders unless a severe new crisis justifies switching', () => {
    const initial = selectResearch(newResearch(), 'economy', 'S06')!;
    initial.progress.S06 = 10;
    const emergency = { ...peaceful, foodForecastMonths: 1, applicable: ['S04'] as TechId[] };
    expect(chooseAiResearch(initial, emergency, 1).active.economy).toBe('S06');
    const changed = chooseAiResearch(initial, { ...emergency, newSevereCrisis: true }, 1);
    expect(changed.active.economy).toBe('S04');
    expect(changed.progress.S06).toBe(10);
    const nearlyDone = { ...initial, progress: { S06: 9500 } };
    expect(chooseAiResearch(nearlyDone, { ...emergency, newSevereCrisis: true }, 1).active.economy).toBe('S06');
  });

  it('allocates crisis weights in priority order and uses focus on funded active orders', () => {
    const initial = newResearch();
    expect(aiResearchEffort(initial, { ...peaceful, famine: true, atWar: true, unrest: true }))
      .toEqual({ economy: 75, society: 15, warfare: 10 });
    expect(aiResearchEffort(initial, { ...peaceful, atWar: true, unrest: true }))
      .toEqual({ economy: 30, society: 10, warfare: 60 });
    expect(aiResearchEffort(initial, { ...peaceful, unrest: true }))
      .toEqual({ economy: 35, society: 50, warfare: 15 });
    expect(aiResearchEffort(initial, peaceful)).toEqual({ economy: 40, society: 35, warfare: 25 });
    const ready = awardFocus(initial, { farms: 2, shrines: 0, readyWarriors: 0 }, 1);
    const focused = chooseAiResearch(ready, peaceful, 1);
    expect(focused.active.economy).not.toBeNull();
    expect(focused.focusUntil.economy).toBe(8);
    expect(focused.focusOpportunities).toEqual([]);
    const gate = newResearch();
    gate.completed = { S01: 1, S02: 2, S03: 3, S04: 4, S08: 5 };
    expect(aiResearchEffort(gate, peaceful)).toEqual({ economy: 60, society: 20, warfare: 20 });
  });

  it('can reach every era without buildings, finds or contacts in a deterministic 100-year run', () => {
    let a = chooseAiResearch(newResearch(), peaceful, 0);
    let b = chooseAiResearch(newResearch(), peaceful, 0);
    let bronze = 0;
    let iron = 0;
    for (let month = 1; month <= 1200; month++) {
      const advance = (state: typeof a) => chooseAiResearch(stepResearch(state, peaceful, month, month * 30).state, peaceful, month);
      a = advance(a);
      b = advance(b);
      if (bronze === 0 && eraOf(a.completed) === 'bronze') bronze = month;
      if (iron === 0 && eraOf(a.completed) === 'iron') iron = month;
      if (month % 12 === 0) {
        const save = serializeResearch(b);
        const restored = deserializeResearch(JSON.parse(JSON.stringify(save)) as unknown, {
          tick: month * 30, month, ownerId: 1, livingOwnerIds: [1],
        });
        expect(restored).not.toBeNull();
        b = restored!;
      }
      expect(serializeResearch(a)).toEqual(serializeResearch(b));
    }
    expect(bronze).toBeGreaterThan(0);
    expect(iron).toBeGreaterThan(bronze);
    expect(TECH_IDS.every((id) => a.completed[id] !== undefined)).toBe(true);
    expect(TECH_IDS.every((id) => techDef(id).prerequisites.every((p) => a.completed[p]! < a.completed[id]!))).toBe(true);
  });
});
