import { describe, expect, it } from 'vitest';
import { activateResearchFocus, awardFocus, focusPercent } from '../../../src/game/tech/focus';
import { diffuseResearch, forgetResearchOwner, type ResearchContact } from '../../../src/game/tech/diffusion';
import { newResearch, inheritResearch, selectResearch } from '../../../src/game/tech/state';
import { stepResearch, type ResearchInputs } from '../../../src/game/tech/speed';
import { deserializeResearch, serializeResearch } from '../../../src/game/tech/save';

const normal: ResearchInputs = { population: 160, operationalHouses: 0, famine: false, unrest: false, counts: {} };
const milestoneInputs = { farms: 2, shrines: 2, readyWarriors: 20 };
const contact: ResearchContact = { a: 1, b: 2, met: true, landBorder: true, relation: 'peace', friendly: true };
const context = { tick: 1000, month: 10, ownerId: 1, livingOwnerIds: [1, 2, 3] };

describe('temporary research focus', () => {
  it('awards each fixed opportunity once, spends it on the next six steps, and expires during idleness', () => {
    const start = awardFocus(newResearch(), milestoneInputs, 0);
    expect(start.claimedMilestones).toEqual(['farms', 'shrines', 'warriors']);
    expect(start.focusOpportunities).toHaveLength(3);
    const active = activateResearchFocus(start, 'economy', 0)!;
    expect(active.focusOpportunities).toHaveLength(2);
    expect(activateResearchFocus(active, 'economy', 1)).toBeNull();
    let state = active;
    for (let month = 1; month <= 6; month++) {
      expect(focusPercent(state, 'economy', month)).toBe(25);
      state = stepResearch(state, normal, month, month * 30).state;
    }
    expect(focusPercent(state, 'economy', 7)).toBe(0);
    expect(state.focusUntil.economy).toBeUndefined();
    expect(awardFocus(state, milestoneInputs, 12).focusOpportunities).toEqual([]);
    expect(activateResearchFocus(start, 'society', 12)).toBeNull();
    expect(activateResearchFocus(state, 'economy', 7)).toBeNull();
  });

  it('does not stack flexible opportunities; a later era refreshes expiry', () => {
    const bronze = newResearch();
    bronze.completed.B01 = 10;
    const awarded = awardFocus(bronze, milestoneInputs, 1);
    expect(awarded.focusOpportunities).toContainEqual({ source: 'bronze', expires: 13 });
    const iron = { ...awarded, completed: { ...awarded.completed, I01: 20 } };
    const refreshed = awardFocus(iron, milestoneInputs, 5);
    expect(refreshed.focusOpportunities.filter((o) => o.source === 'bronze' || o.source === 'iron'))
      .toEqual([{ source: 'iron', expires: 17 }]);
    const fixedFirst = activateResearchFocus(refreshed, 'warfare', 5)!;
    expect(fixedFirst.focusOpportunities).toContainEqual({ source: 'iron', expires: 17 });
    expect(activateResearchFocus(fixedFirst, 'warfare', 5)).toBeNull();
    const fixedEconomy = activateResearchFocus(fixedFirst, 'economy', 5)!;
    const flexible = activateResearchFocus(fixedEconomy, 'warfare', 11)!;
    expect(flexible.focusOpportunities.some((o) => o.source === 'iron')).toBe(false);
  });

  it('inherits only completed discoveries and satisfied milestones', () => {
    const parent = awardFocus(newResearch(), milestoneInputs, 1);
    parent.completed.S01 = 10;
    parent.progress.S04 = 100;
    parent.diffusion.S08 = 20;
    const focused = activateResearchFocus(parent, 'economy', 1)!;
    const child = inheritResearch(focused, { farms: 2, shrines: 0, readyWarriors: 0 });
    expect(child.completed).toEqual({ S01: 10 });
    expect(child.completed).not.toBe(parent.completed);
    expect(child.claimedMilestones).toEqual(['farms']);
    expect(child.progress).toEqual({});
    expect(child.diffusion).toEqual({});
    expect(child.focusUntil).toEqual({});
    expect(child.focusOpportunities).toEqual([]);
    expect(child.active).toEqual(newResearch().active);
  });
});

describe('knowledge diffusion and foreign observations', () => {
  it('uses only legitimate contacts, adds trade once, and retains knowledge through war', () => {
    const source = newResearch();
    source.completed.S04 = 1;
    const start = [{ id: 1, state: newResearch() }, { id: 2, state: source }];
    const pass = (owners: typeof start, edge: ResearchContact, month: number) => diffuseResearch(owners, [edge], month);
    expect(pass(start, { ...contact, met: false }, 1)[0]?.state.diffusion).toEqual({});
    expect(pass(start, { ...contact, landBorder: false }, 1)[0]?.state.diffusion).toEqual({});
    expect(pass(start, { ...contact, relation: 'truce' }, 1)[0]?.state.diffusion.S04).toBe(1);
    expect(pass(start, { ...contact, friendly: false }, 1)[0]?.state.diffusion.S04).toBe(1);
    const traded = pass(start, { ...contact, landBorder: false, lastTradeMonth: 0 }, 1);
    expect(traded[0]?.state.diffusion.S04).toBe(4);
    const next = pass(traded, { ...contact, landBorder: false, lastTradeMonth: 0 }, 2);
    expect(next[0]?.state.diffusion.S04).toBe(4);
    const war = pass(next, { ...contact, relation: 'war', lastTradeMonth: 2 }, 3);
    expect(war[0]?.state.diffusion.S04).toBe(4);
    expect(war[0]?.state.intelligence[0]?.month).toBe(1);
    expect(start[0]?.state.diffusion).toEqual({});
  });

  it('caps multiple neighbours and lifetime discounts, including locked discoveries', () => {
    const advanced = newResearch();
    advanced.completed.B01 = 1;
    let owners = [{ id: 1, state: newResearch() }, { id: 2, state: advanced }, { id: 3, state: advanced }];
    const contacts = [{ ...contact, lastTradeMonth: 0 }, { ...contact, b: 3 }];
    owners = diffuseResearch(owners, contacts, 1);
    expect(owners[0]?.state.diffusion.B01).toBe(4);
    for (let month = 2; month <= 30; month++) owners = diffuseResearch(owners, contacts, month);
    expect(owners[0]?.state.diffusion.B01).toBe(40);
    expect(owners[0]?.state.completed.B01).toBeUndefined();
    expect(owners[0]?.state.intelligence).toHaveLength(2);
    const reduced = diffuseResearch(owners.slice(0, 2), [contact], 31);
    expect(reduced[0]?.state.intelligence.map((i) => i.ownerId)).toEqual([2]);
    expect(forgetResearchOwner(reduced[0]!.state, 2).intelligence).toEqual([]);
    expect(forgetResearchOwner(reduced[0]!.state, 2).diffusion.B01).toBe(40);
  });

  it('does not propagate newly completed knowledge during the same monthly pass', () => {
    const researcher = selectResearch(newResearch(), 'economy', 'S04')!;
    researcher.progress.S04 = 9999;
    const before = [{ id: 1, state: newResearch() }, { id: 2, state: researcher }];
    const snapshot = diffuseResearch(before, [contact], 1);
    expect(snapshot[0]?.state.diffusion.S04).toBeUndefined();
    const completed = stepResearch(snapshot[1]!.state, normal, 1, 30).state;
    expect(completed.completed.S04).toBe(30);
    expect(diffuseResearch([snapshot[0]!, { id: 2, state: completed }], [contact], 2)[0]?.state.diffusion.S04).toBe(2);
    expect(() => diffuseResearch(before, [contact, { ...contact, a: 2, b: 1 }], 1)).toThrow();
  });
});

describe('research save validation', () => {
  it('canonicalizes and round-trips mid-research with identical future results', () => {
    let state = selectResearch(newResearch(), 'economy', 'S04')!;
    state = selectResearch(state, 'warfare', 'S01')!;
    state = awardFocus(state, milestoneInputs, 0);
    state = activateResearchFocus(state, 'economy', 0)!;
    for (let month = 1; month <= 3; month++) state = stepResearch(state, normal, month, month * 30).state;
    state.diffusion.S08 = 40;
    state.diffusion.S02 = 10;
    const encoded = JSON.stringify(serializeResearch(state));
    const restored = deserializeResearch(JSON.parse(encoded) as unknown, { ...context, tick: 90, month: 3 });
    expect(restored).not.toBeNull();
    expect(JSON.stringify(serializeResearch(restored!))).toBe(encoded);
    let next = restored!;
    for (let month = 4; month <= 30; month++) {
      state = stepResearch(state, normal, month, month * 30).state;
      next = stepResearch(next, normal, month, month * 30).state;
      expect(serializeResearch(next)).toEqual(serializeResearch(state));
    }
  });

  it('rejects malformed, impossible and future state without repairing it', () => {
    const base = newResearch();
    const invalid: unknown[] = [
      null, {}, { ...base, unexpected: 1 },
      { ...base, completed: { S99: 1 } },
      { ...base, completed: { S01: 1001 } },
      { ...base, completed: { S03: 10 } },
      { ...base, completed: { S02: 11, S03: 10 } },
      { ...base, completed: { B01: 10 }, claimedMilestones: ['bronze'] },
      { ...base, progress: { S04: -1 } },
      { ...base, progress: { S04: 10001 } },
      { ...base, progress: { S04: 1.5 } },
      { ...base, progress: { S04: Number.MAX_SAFE_INTEGER + 1 } },
      { ...base, progress: { B01: 10 } },
      { ...base, completed: { S04: 1 }, progress: { S04: 10 } },
      { ...base, diffusion: { S04: 41 } },
      { ...base, diffusion: { S04: 0.1 } },
      { ...base, effort: { economy: 41, society: 34, warfare: 25 } },
      { ...base, active: { economy: 'S03', society: null, warfare: null } },
      { ...base, active: { economy: 'S01', society: null, warfare: null } },
      { ...base, active: { ...base.active, extra: null } },
      { ...base, claimedMilestones: ['farms', 'farms'] },
      { ...base, focusUntil: { economy: 99 }, claimedMilestones: ['farms'] },
      { ...base, focusUntil: { economy: 15 } },
      { ...base, focusOpportunities: [{ source: 'farms', expires: 20 }] },
      { ...base, intelligence: [{ ownerId: 1, month: 1, era: 'stone', completed: [] }] },
      { ...base, intelligence: [{ ownerId: 99, month: 1, era: 'stone', completed: [] }] },
      { ...base, intelligence: [{ ownerId: 2, month: 11, era: 'stone', completed: [] }] },
      { ...base, intelligence: [{ ownerId: 2, month: 1, era: 'stone', completed: ['S01', 'S01'] }] },
    ];
    for (const raw of invalid) expect(deserializeResearch(raw, context)).toBeNull();
    expect(deserializeResearch({ ...base, progress: { S04: 9000 }, diffusion: { S04: 40 } }, context)).not.toBeNull();
    expect(deserializeResearch({ ...base, diffusion: { I01: 40 } }, context)).not.toBeNull();
  });
});
