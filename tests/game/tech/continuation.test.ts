import { describe, expect, it } from 'vitest';
import { autoContinuationEnabled, continueResearch, nextResearchCandidate } from '../../../src/game/tech/continuation';
import { deserializeResearch, serializeResearch } from '../../../src/game/tech/save';
import { effectiveCost, researchForecasts } from '../../../src/game/tech/speed';
import { canResearch, newResearch, pauseResearch, selectResearch, setAutoContinuation } from '../../../src/game/tech/state';
import { stepResearchWorld, type ResearchWorldOwner } from '../../../src/game/tech/world';
import type { ResearchAiInputs } from '../../../src/game/tech/ai';

const inputs: ResearchAiInputs = {
  population: 160, operationalHouses: 0, famine: false, unrest: false, counts: {},
  foodForecastMonths: 12, authorityBalance: 0, atWar: false, immediateThreat: false,
  recentPopulationLosses: false, newSevereCrisis: false, applicable: [],
};
const player = (state: ReturnType<typeof newResearch>): ResearchWorldOwner => ({ id: 1, kind: 'player', inputs, state });

describe('automatic research continuation', () => {
  it('selects only available research in the same direction, preferring unfinished work', () => {
    const state = newResearch();
    expect(nextResearchCandidate(state, 'economy')).toBe('S02');
    expect(nextResearchCandidate(state, 'society')).toBe('S09');
    expect(nextResearchCandidate(state, 'warfare')).toBe('S01');
    expect(nextResearchCandidate({ ...state, progress: { S04: 10 } }, 'economy')).toBe('S04');
    expect(nextResearchCandidate({ ...state, progress: { B03: 10 } }, 'economy')).toBe('S02');
    expect(nextResearchCandidate({ ...state, diffusion: { S04: 40 } }, 'economy')).toBe('S04');
  });

  it('finishes using the same monthly speed as AI and gives neither owner progress on a newly selected order', () => {
    const state = selectResearch(newResearch(), 'economy', 'S04')!;
    state.progress.S04 = effectiveCost(state, 'S04') - 1;
    const ai: ResearchWorldOwner = { id: 2, kind: 'ai', inputs, state };
    const result = stepResearchWorld([player(state), ai], [], 1, 31);
    expect(result.discoveries).toEqual([
      { ownerId: 1, technology: 'S04', tick: 31 }, { ownerId: 2, technology: 'S04', tick: 31 },
    ]);
    for (const owner of result.owners) {
      expect(owner.state.active.economy).not.toBeNull();
      expect(canResearch(owner.state, owner.state.active.economy!)).toBe(true);
      expect(owner.state.progress).toEqual({});
    }
    const next = result.owners[0]!.state;
    const forecast = researchForecasts(next, inputs, 2).economy!;
    const after = stepResearchWorld(result.owners, [], 2, 61).owners[0]!.state;
    expect(after.progress[forecast.id]).toBe(forecast.speed);
    expect(state.completed).toEqual({});
    expect(state.active.economy).toBe('S04');
    expect(next.active.society).toBeNull();
  });

  it('respects disabled auto-continuation and does not restart a manual pause or an initial empty slot', () => {
    let state = selectResearch(newResearch(), 'economy', 'S04')!;
    state.progress.S04 = effectiveCost(state, 'S04') - 1;
    const disabled = setAutoContinuation(state, false);
    const after = stepResearchWorld([player(disabled)], [], 1, 31).owners[0]!.state;
    expect(after.active.economy).toBeNull();
    expect(after.completed.S04).toBe(31);
    state = pauseResearch(state, 'economy');
    expect(stepResearchWorld([player(state)], [], 1, 31).owners[0]!.state.active).toEqual(newResearch().active);
    expect(stepResearchWorld([player(newResearch())], [], 1, 31).owners[0]!.state.active).toEqual(newResearch().active);
  });

  it('waits for a later era and starts when it is unlocked, without granting same-month points', () => {
    const state = selectResearch({ ...newResearch(), completed: { S01: 1 } }, 'warfare', 'S08')!;
    state.progress.S08 = effectiveCost(state, 'S08') - 1;
    const waiting = stepResearchWorld([player(state)], [], 1, 31).owners[0]!.state;
    expect(waiting.active.warfare).toBeNull();
    expect(waiting.autoWaiting).toEqual(['warfare']);
    const ready = selectResearch({ ...waiting, completed: { ...waiting.completed, S02: 40, S04: 50, S09: 60 } }, 'economy', 'B01')!;
    ready.progress.B01 = effectiveCost(ready, 'B01') - 1;
    const advanced = stepResearchWorld([player(ready)], [], 3, 92).owners[0]!.state;
    expect(advanced.completed.B01).toBe(92);
    expect(advanced.active.warfare).toBe('B05');
    expect(advanced.progress.B05).toBeUndefined();
    expect(advanced.autoWaiting).toBeUndefined();
    expect(setAutoContinuation(waiting, false).autoWaiting).toBeUndefined();
    expect(pauseResearch(waiting, 'warfare').autoWaiting).toBeUndefined();
    expect(continueResearch(pauseResearch(waiting, 'warfare'), []).active.warfare).toBeNull();
  });

  it('preserves preferences and pending directions in old-compatible saves, rejecting malformed values', () => {
    const context = { tick: 60, month: 2, ownerId: 1, livingOwnerIds: [1] };
    const initial = newResearch();
    expect(autoContinuationEnabled(deserializeResearch(serializeResearch(initial), context)!)).toBe(true);
    const disabled = setAutoContinuation(initial, false);
    expect(deserializeResearch(serializeResearch(disabled), context)).toEqual(disabled);
    const waiting = continueResearch({ ...initial, completed: { S01: 1, S08: 31 } }, ['S08']);
    expect(deserializeResearch(serializeResearch(waiting), context)).toEqual(waiting);
    for (const raw of [
      { ...initial, autoContinue: 'false' }, { ...initial, autoWaiting: ['unknown'] },
      { ...waiting, autoWaiting: ['warfare', 'warfare'] },
      { ...waiting, autoContinue: false }, { ...initial, autoWaiting: ['warfare'] },
    ]) expect(deserializeResearch(raw, context)).toBeNull();
  });
});
