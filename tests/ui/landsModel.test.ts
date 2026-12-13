import { describe, expect, it } from 'vitest';
import { newEconomy, type Economy } from '../../src/game/economy';
import { governanceUpkeep, updateControl } from '../../src/game/governance';
import { orderRelocation, stepRelocations } from '../../src/game/relocation';
import { t } from '../../src/i18n/ru';
import { abandonmentModel, filterLands, landsModel, relocationModel, strengthenError, type LandsState } from '../../src/ui/landsModel';
import { landsMarks } from '../../src/ui/landsMap';
import { previewFingerprint } from '../../src/ui/relocationDialog';
import { applyLandsCommand } from '../../src/ui/sessionLands';
import { line } from '../game/saveFixtures';

const world = line(7);
function state(eco?: Economy): LandsState {
  return { world, eco: eco ?? { ...newEconomy(world, [0, 1, 2, 3, 4, 5]), food: 100000, wood: 30000, authority: 5000 },
    tick: 0, tribes: [], armies: [], battles: [], settlers: [] };
}
describe('lands window model', () => {
  it('explains every local loss, exactly matches the shared allocation and monthly update', () => {
    const base = state();
    const eco = { ...base.eco, authority: 0, food: 0, provinces: base.eco.provinces.filter(p => p.id !== 2)
      .map(p => ({ ...p, pop: 10, way: null, control: p.id === 5 ? 10 : p.id === 0 ? 100 : 40 })) };
    const s: LandsState = { ...base, eco, tick: 10,
      tribes: [{ id: 2, name: 'enemy', colour: 0, eco: newEconomy(world, [6]), settlers: [], kin: false, parent: null,
        attitude: 0, met: true, lastGiftMonth: -99, relation: 'war', warSince: 0 }],
      armies: [{ id: 1, owner: 2, province: 5, warriors: 20, startWarriors: 20, task: 'march', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 }] };
    const before = structuredClone(eco);
    const model = landsModel(s);
    expect(model.upkeep).toBe(governanceUpkeep(eco, world));
    expect(model.capacity).toBe(5);
    expect(model.burden).toBe(18);
    expect(model.overload).toBe(13);
    const far = model.rows.find(p => p.id === 5)!;
    expect(far).toMatchObject({ distance: null, burden: 5, uncovered: 5, distancePenalty: 3, integrationPenalty: 1, production: 40, change: -10 });
    expect(far.reasons).toEqual([{ kind: 'recovery', delta: 6 }, { kind: 'uncovered', delta: -40 },
      { kind: 'disconnected', delta: -6 }, { kind: 'unrest', delta: -5 }, { kind: 'famine', delta: -3 }, { kind: 'contested', delta: -5 }]);
    const next = updateControl(eco, world, true, true, new Set([5]));
    for (const p of model.rows) expect(p.control + p.change).toBe(next.provinces.find(q => q.id === p.id)?.control);
    expect(filterLands(model.rows, 'disconnected').map(p => p.id)).toEqual([3, 4, 5]);
    expect(model.atRisk).toBe(1);
    expect([...landsMarks(world.provinces.length, model.rows)]).toEqual([16, 32, 0, 40, 40, 56, 0]);
    expect(eco).toEqual(before);
  });

  it('shows exact capped strengthening, funds and cooldown from the actual command', () => {
    const base = state();
    const s = { ...base, eco: { ...base.eco, provinces: base.eco.provinces.map(p => p.id === 1 ? { ...p, control: 90 } : p) } };
    expect(strengthenError(s, 1)).toBeNull();
    const next = applyLandsCommand(s, { kind: 'strengthen', id: 1 });
    if (typeof next === 'string') throw Error(next);
    expect(next.eco.authority).toBe(s.eco.authority - 800);
    expect(next.eco.food).toBe(s.eco.food - 2000);
    expect(next.eco.provinces.find(p => p.id === 1)?.control).toBe(100);
    const lower = { ...next.eco, provinces: next.eco.provinces.map(p => p.id === 1 ? { ...p, control: 80 } : p) };
    expect(strengthenError({ ...s, eco: lower, tick: 89 }, 1)).toBe('cooldown');
    expect(strengthenError({ ...s, eco: lower, tick: 90 }, 1)).toBeNull();
  });

  it('projects willingness, travel and exact losses, and refuses unconfirmed or stale relocation', () => {
    const base = state();
    const s = { ...base, eco: { ...base.eco, provinces: base.eco.provinces.map(p => p.id === 5 ? { ...p, pop: 60, control: 40 } : p) } };
    const request = { home: 5, target: 0, requested: 60, fullEvacuation: true, allowOvercrowding: true };
    const p = relocationModel(s, request);
    if (!('preview' in p) || !p.preview) throw Error(String(p.error));
    expect(p.preview).toMatchObject({ departures: 34, refusals: 26, authority: 1600, wood: 1700, route: [4, 3, 2, 1, 0] });
    expect(p.risky).toBe(true);
    const fingerprint = previewFingerprint({ request, p });
    expect(applyLandsCommand(s, { kind: 'relocate', request, confirmed: false, fingerprint })).toBe(t('lands.changed'));
    const changed = { ...s, eco: { ...s.eco, provinces: s.eco.provinces.map(q => q.id === 5 ? { ...q, control: 70 } : q) } };
    expect(applyLandsCommand(changed, { kind: 'relocate', request, confirmed: true, fingerprint })).toBe(t('lands.changed'));
    const actual = applyLandsCommand(s, { kind: 'relocate', request, confirmed: true, fingerprint });
    if (typeof actual === 'string') throw Error(actual);
    let eco = orderRelocation(s.eco, world, request, 0);
    if (typeof eco === 'string') throw Error(eco);
    expect(actual.eco).toEqual(eco);
    for (let day = 1; day <= p.preview.days; day++) eco = stepRelocations(eco, world, day).eco;
    expect(eco.provinces.find(q => q.id === 0)?.pop).toBe(p.targetAfter);
    expect(p.deaths + p.survivors).toBe(34);
    const poor = relocationModel({ ...s, eco: { ...s.eco, food: 0 } }, request);
    expect(poor.error).toBe('noFood');
    expect(s.eco.relocationGroups).toBeUndefined();
  });

  it('previews loss of connectivity, requires current explicit abandonment confirmation, and releases populated land', () => {
    const s = state();
    const p = abandonmentModel(s, 1);
    if (p.error !== null) throw Error(p.error);
    expect(p.independent).toBe(true);
    expect(p.disconnected).toEqual([2, 3, 4, 5]);
    const fingerprint = previewFingerprint({ id: 1, p });
    expect(applyLandsCommand(s, { kind: 'abandon', id: 1, confirmed: false, fingerprint })).toBe(t('lands.changed'));
    const changed = { ...s, eco: { ...s.eco, provinces: s.eco.provinces.map(q => q.id === 1 ? { ...q, pop: 0 } : q) } };
    expect(applyLandsCommand(changed, { kind: 'abandon', id: 1, confirmed: true, fingerprint })).toBe(t('lands.changed'));
    const actual = applyLandsCommand(s, { kind: 'abandon', id: 1, confirmed: true, fingerprint });
    if (typeof actual === 'string') throw Error(actual);
    expect(actual.eco.provinces.some(q => q.id === 1)).toBe(false);
    expect(actual.tribes[0]?.eco.provinces[0]?.pop).toBe(40);
    expect(actual.eco.authority).toBe(s.eco.authority - 200);
    expect(abandonmentModel(s, 0).error).toBe('capital');
  });
});
