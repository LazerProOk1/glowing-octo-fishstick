import { describe, expect, it } from 'vitest';
import { DIRECTIONS, TECH_IDS, TECHNOLOGIES, techDef, type TechId } from '../../../src/content/technologies';
import { techRu } from '../../../src/i18n/techRu';
import { canResearch, eraOf, newResearch, pauseResearch, selectResearch, setResearchEffort, type ResearchState } from '../../../src/game/tech/state';
import { allocateCapacity, effectiveCost, practicePercent, researchCapacity, researchForecasts, stepResearch, type ResearchInputs } from '../../../src/game/tech/speed';
import { researchAdjustedCost, researchModifiers, combatResearchPercent, researchSpoilagePercent } from '../../../src/game/tech/effects';

const normal: ResearchInputs = { population: 160, operationalHouses: 1, famine: false, unrest: false, counts: {} };

function discover(ids: readonly TechId[]): ResearchState {
  const state = newResearch();
  ids.forEach((id, i) => {
    expect(canResearch(state, id)).toBe(true);
    state.completed[id] = i + 1;
  });
  return state;
}
const bronzeRoute: TechId[] = ['S01', 'S02', 'S03', 'S04', 'S08', 'B01'];
const ironRoute: TechId[] = [...bronzeRoute, 'B03', 'B05', 'B07', 'B10', 'I01'];

describe('technology catalogue and era gates', () => {
  it('has 26 unique translated technologies and a reachable acyclic tree', () => {
    expect(TECHNOLOGIES).toHaveLength(26);
    expect(new Set(TECHNOLOGIES.map((t) => t.id)).size).toBe(26);
    expect(TECHNOLOGIES.map((t) => t.id)).toEqual([...TECH_IDS]);
    expect(DIRECTIONS.map((d) => TECHNOLOGIES.filter((t) => t.direction === d).length)).toEqual([11, 8, 7]);
    expect(['stone', 'bronze', 'iron'].map((era) => TECHNOLOGIES.filter((t) => t.era === era).length)).toEqual([10, 12, 4]);
    expect(TECHNOLOGIES.reduce((sum, t) => sum + t.baseCost, 0)).toBe(4260);
    const state = newResearch();
    for (let round = 1; round <= 26; round++) {
      const available = TECH_IDS.filter((id) => canResearch(state, id));
      for (const id of available) state.completed[id] = round;
    }
    expect(Object.keys(state.completed)).toHaveLength(26);
    for (const id of TECH_IDS) {
      expect(techRu[id].name.length).toBeGreaterThan(0);
      expect(techDef(id).effects.length).toBeGreaterThan(0);
    }
  });

  it('requires both counts and mandatory discoveries but supports different paths', () => {
    const state = discover(['S01', 'S02', 'S03', 'S04', 'S09']);
    expect(canResearch(state, 'B01')).toBe(false);
    expect(canResearch(discover(['S01', 'S02', 'S04', 'S08']), 'B01')).toBe(false);
    expect(eraOf(discover(bronzeRoute).completed)).toBe('bronze');
    const alternative = discover(['S02', 'S06', 'S07', 'S08', 'S09', 'B01', 'B02', 'B03', 'B09', 'B10', 'I01']);
    expect(eraOf(alternative.completed)).toBe('iron');
    expect(eraOf(discover(ironRoute).completed)).toBe('iron');
    expect(canResearch(discover(ironRoute), 'S09')).toBe(true);
    expect(canResearch(discover(bronzeRoute), 'I01')).toBe(false);
    expect(canResearch(discover([...bronzeRoute, 'B03', 'B05', 'B07', 'B11']), 'I01')).toBe(false);
    expect(canResearch(discover([...bronzeRoute, 'B03', 'B05', 'B10']), 'I01')).toBe(false);
  });
});

describe('commands and monthly research', () => {
  it('validates selection and preserves immutable paused progress', () => {
    const initial = newResearch();
    expect(selectResearch(initial, 'economy', 'S01')).toBeNull();
    expect(selectResearch(initial, 'economy', 'S03')).toBeNull();
    expect(selectResearch(initial, 'economy', 'B01')).toBeNull();
    expect(setResearchEffort(initial, { economy: 41, society: 34, warfare: 25 })).toBeNull();
    expect(setResearchEffort(initial, { economy: 40, society: 40, warfare: 25 })).toBeNull();
    expect(setResearchEffort(initial, { economy: -5, society: 100, warfare: 5 })).toBeNull();
    const ordered = selectResearch(initial, 'economy', 'S04')!;
    const advanced = stepResearch(ordered, normal, 1, 31).state;
    expect(advanced.progress.S04).toBe(900);
    const paused = pauseResearch(advanced, 'economy');
    const swapped = selectResearch(paused, 'economy', 'S02')!;
    expect(stepResearch(swapped, normal, 2, 61).state.progress).toEqual({ S04: 900, S02: 900 });
    expect(initial.active.economy).toBeNull();
    expect(ordered.progress).toEqual({});
    expect(paused.progress.S04).toBe(900);
  });

  it('caps population, schools and literacy and adds crisis penalties', () => {
    const state = discover(['S02', 'S04', 'S08', 'S09', 'S10', 'B01', 'B12']);
    const cap = (population: number, operationalHouses: number, s = newResearch()) =>
      researchCapacity(s, { ...normal, population, operationalHouses }).capacity;
    expect(cap(30, 2)).toBe(600);
    expect(cap(90, 0)).toBe(700);
    expect(cap(160, 1)).toBe(900);
    expect(cap(160, 2)).toBe(1000);
    expect(cap(300, 2, state)).toBe(1300);
    expect(cap(3000, 20, state)).toBe(1300);
    expect(cap(0, 20, state)).toBe(0);
    expect(researchCapacity(newResearch(), { ...normal, famine: true, unrest: true }).capacity).toBe(495);
  });

  it('uses exact largest remainder, zero effort and redistribution', () => {
    expect(allocateCapacity(2, { economy: 35, society: 35, warfare: 30 })).toEqual({ economy: 1, society: 1, warfare: 0 });
    expect(allocateCapacity(900, { economy: 40, society: 35, warfare: 0 })).toEqual({ economy: 480, society: 420, warfare: 0 });
    const state = selectResearch(selectResearch(newResearch(), 'economy', 'S04')!, 'society', 'S09')!;
    const zero = setResearchEffort(state, { economy: 0, society: 100, warfare: 0 })!;
    const next = stepResearch(zero, normal, 1, 30).state;
    expect(next.progress).toEqual({ S09: 900 });
    const idle = setResearchEffort(state, { economy: 0, society: 0, warfare: 100 })!;
    expect(stepResearch(idle, normal, 1, 30).state.progress).toEqual({});
  });

  it('matches the specification example and recomputes practice after losses', () => {
    const state = selectResearch(selectResearch(newResearch(), 'economy', 'S04')!, 'society', 'S09')!;
    state.effort = { economy: 50, society: 50, warfare: 0 };
    state.focusUntil.economy = 7;
    const inputs = { ...normal, counts: { farm: 2 } };
    expect(researchForecasts(state, inputs, 1).economy).toMatchObject({ speed: 652, months: 16, practice: 20, focus: 25 });
    state.diffusion.S04 = 40;
    expect(effectiveCost(state, 'S04')).toBe(6000);
    expect(researchForecasts(state, inputs, 1).economy?.months).toBe(10);
    expect(researchForecasts(state, { ...inputs, counts: {} }, 1).economy?.speed).toBe(562);
    expect(practicePercent('S01', { quarry: 999, flint: 3 })).toBe(30);
    expect(practicePercent('S02', { granary: 1 })).toBe(15);
    expect(practicePercent('S10', { shrine: 1, knowledgeHouse: 1 })).toBe(20);
    expect(practicePercent('B06', { sawmill: 2, readyWarriors: 19 })).toBe(20);
    expect(practicePercent('B06', { sawmill: 2, readyWarriors: 20 })).toBe(30);
    expect(practicePercent('S05', { farm: 8 })).toBe(0);
  });

  it('completes only funded slots, discards excess, and awards the era immediately', () => {
    const state = discover(bronzeRoute.slice(0, -1));
    const ordered = selectResearch(selectResearch(state, 'economy', 'B01')!, 'society', 'S09')!;
    ordered.progress = { B01: 17999, S09: 9999 };
    const result = stepResearch(ordered, normal, 1, 30);
    expect(result.completed).toEqual(['S09', 'B01']);
    expect(result.eraAdvanced).toBe('bronze');
    expect(result.state.active).toEqual({ economy: null, society: null, warfare: null });
    expect(result.state.progress).toEqual({});
    expect(result.state.completed.B01).toBe(30);
    expect(result.state.focusOpportunities).toContainEqual({ source: 'bronze', expires: 13 });
    expect(selectResearch(result.state, 'economy', 'B01')).toBeNull();
    const discounted = selectResearch(newResearch(), 'economy', 'S04')!;
    discounted.progress.S04 = 8000;
    discounted.diffusion.S04 = 40;
    expect(stepResearch(discounted, { ...normal, population: 0 }, 1, 30).completed).toEqual([]);
    expect(stepResearch(discounted, normal, 1, 30).completed).toEqual(['S04']);
  });
});

describe('pure research modifiers', () => {
  it('uses conditional production, replacement weapon tiers and stacking caps', () => {
    const state = newResearch();
    expect(Object.values(researchModifiers(state)).every((n) => n === 0)).toBe(true);
    state.completed = { S01: 1, S08: 2, B01: 3, B11: 4, B06: 5, I02: 6, S04: 7, S05: 8, S07: 9 };
    expect(combatResearchPercent(state)).toBe(5);
    expect(combatResearchPercent(state, { ownedCopper: true, plainsOrSteppeAttack: true })).toBe(20);
    expect(researchModifiers(state, { flintProvince: true, copperProvince: true }).materialOutput).toBe(40);
    expect(researchModifiers(state, { fields: true, riverFields: true, coastalFishing: true }).foodOutput).toBe(40);
    state.completed.I03 = 10;
    expect(combatResearchPercent(state, { plainsOrSteppeAttack: true })).toBe(25);
    expect(combatResearchPercent(state, { ownedCopper: true })).toBe(15);
  });

  it('uses safe integer cost and spoilage helpers', () => {
    const state = newResearch();
    state.completed = { S03: 1, B08: 2, I01: 3 };
    const mods = researchModifiers(state, { ownedSalt: true });
    expect(researchSpoilagePercent(2, mods)).toBe(1);
    expect(researchAdjustedCost(100, mods.recruitWoodCost)).toBe(90);
    expect(researchAdjustedCost(101, -15)).toBe(85);
    expect(researchAdjustedCost(Number.MAX_SAFE_INTEGER, 0)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => researchAdjustedCost(Number.MAX_SAFE_INTEGER, 100)).toThrow();
  });
});
