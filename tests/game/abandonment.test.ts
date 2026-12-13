import { describe, expect, it } from 'vitest';
import { abandonProvince } from '../../src/game/abandonment';
import { newEconomy, totalPop, type Economy } from '../../src/game/economy';
import { ownersArray } from '../../src/game/owners';
import { orderRelocation, stepRelocations } from '../../src/game/relocation';
import { hasReleasePact } from '../../src/game/territoryRelease';
import type { Tribe } from '../../src/game/tribes';
import { line } from './saveFixtures';

const world = line(4);
const state = (eco: Economy, tribes: Tribe[] = []) => ({ eco, tribes, settlers: [], armies: [], battles: [] });
describe('explicit abandonment', () => {
  it('makes a fully evacuated province neutral only after the separate command', () => {
    const eco = { ...newEconomy(world, [0, 1]), authority: 5000, wood: 30000 };
    const sent = orderRelocation(eco, world, { home: 1, target: 0, requested: 40, fullEvacuation: true, allowOvercrowding: true }, 0);
    if (typeof sent === 'string') throw Error(sent);
    let arrived = sent;
    for (let tick = 1; arrived.relocationGroups?.length && tick < 100; tick++) arrived = stepRelocations(arrived, world, tick).eco;
    expect(arrived.relocationGroups).toEqual([]);
    expect(arrived.provinces.find(p => p.id === 1)?.pop).toBe(0);
    expect(ownersArray({ eco: arrived, tribes: [], vis: new Uint8Array(4) })[1]).toBe(1);
    const result = abandonProvince(state(arrived), world, 1, 1, 100);
    if (typeof result === 'string') throw Error(result);
    expect(result.eco.provinces.map(p => p.id)).toEqual([0]);
    expect(result.eco.authority).toBe(arrived.authority - 200);
    expect(totalPop(result.eco)).toBe(totalPop(arrived));
    expect(ownersArray({ ...result, vis: new Uint8Array(4) })[1]).toBe(0);
    expect(result.eco.events.at(-1)).toEqual({ kind: 'provinceAbandoned', tick: 100, province: 1 });
  });

  it('releases remaining people and completed buildings instead of deleting them', () => {
    const base = newEconomy(world, [0, 1]);
    const eco: Economy = { ...base, monthsRun: 12, provinces: base.provinces.map(p => p.id === 1
      ? { ...p, slots: [{ building: 'farm', monthsLeft: 0 }, { building: 'shrine', monthsLeft: 2 }] } : p) };
    const before = structuredClone(eco);
    const result = abandonProvince(state(eco), world, 1, 1, 365);
    if (typeof result === 'string') throw Error(result);
    const child = result.tribes[0]!;
    expect(child).toMatchObject({ parent: 1, attitude: 0, pactUntil: 36, eco: { capitalId: 1, provinces: [
      { id: 1, pop: 40, control: 75, slots: [{ building: 'farm', monthsLeft: 0 }, null] },
    ] } });
    expect(totalPop(result.eco) + totalPop(child.eco)).toBe(totalPop(eco));
    for (const stock of ['food', 'wood', 'stone'] as const) expect(result.eco[stock] + child.eco[stock]).toBe(eco[stock]);
    expect(result.eco.authority).toBe(eco.authority - 200);
    expect(ownersArray({ ...result, vis: new Uint8Array(4) })[1]).toBe(child.id);
    expect(eco).toEqual(before);
  });

  it('cancels a local muster, returning the gathered people with the released settlement', () => {
    const base = newEconomy(world, [0, 1]);
    const eco: Economy = { ...base, provinces: base.provinces.map(p => p.id === 1 ? { ...p, pop: 36 } : p),
      musterOrders: [{ id: 1, province: 1, requested: 10, gathered: 4, gatherCarry: 0, trainingDaysLeft: 0,
        phase: 'gathering', paidWood: 1000 }], nextMusterId: 2 };
    const result = abandonProvince(state(eco), world, 1, 1, 1);
    if (typeof result === 'string') throw Error(result);
    const child = result.tribes[0]!.eco;
    expect(result.eco.musterOrders).toEqual([]);
    expect(result.eco.returningWarriors).toEqual([]);
    expect(child.returningWarriors).toEqual([{ province: 1, warriors: 4, daysLeft: 20 }]);
    expect(totalPop(result.eco) + totalPop(child) + 4).toBe(totalPop(eco) + 4);
    expect(result.eco.wood + child.wood).toBe(eco.wood + 600);
  });

  it('protects the capital, last province, active journeys and insufficient authority', () => {
    const eco = newEconomy(world, [0, 1]);
    expect(abandonProvince(state(eco), world, 1, 0, 1)).toBe('capital');
    expect(abandonProvince(state(newEconomy(world, [0])), world, 1, 0, 1)).toBe('lastProvince');
    expect(abandonProvince(state({ ...eco, authority: 199 }), world, 1, 1, 1)).toBe('noAuthority');
    const busy = { ...state(eco), settlers: [{ home: 1, province: 1, next: 2, progress: 0, path: [], target: 2 }] };
    expect(abandonProvince(busy, world, 1, 1, 1)).toBe('busy');
    expect(eco.provinces.map(p => p.id)).toEqual([0, 1]);
  });

  it('uses the actual AI owner economy and creates a bilateral 24-month release pact', () => {
    const player = newEconomy(world, [0]);
    const parent: Tribe = { id: 2, name: 'Parent', colour: 0, eco: newEconomy(world, [2, 3]), settlers: [],
      kin: false, parent: null, attitude: 0, met: false, lastGiftMonth: -99 };
    const result = abandonProvince(state(player, [parent]), world, 2, 3, 1);
    if (typeof result === 'string') throw Error(result);
    expect(result.eco).toBe(player);
    const [former, child] = result.tribes;
    expect(former?.eco.provinces.map(p => p.id)).toEqual([2]);
    expect(child).toMatchObject({ parent: 2, releasePactUntil: 24, eco: { capitalId: 3 } });
    expect(hasReleasePact(former!, child!, 23)).toBe(true);
    expect(hasReleasePact(child!, former!, 24)).toBe(false);
  });
});
