import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { mergeArmies, recruitArmy, type Army, type ArmyState } from '../../src/game/armies';
import { newEconomy } from '../../src/game/economy';
import { demandTribute, tributeOutlook } from '../../src/game/relations';
import { stepReturningWarriors } from '../../src/game/occupation';
import { levy } from '../../src/game/strength';
import type { Tribe } from '../../src/game/tribes';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { tribeCardModel } from '../../src/ui/neighboursModel';
import { armyRowModel } from '../../src/ui/armyControl';
import { formatTimes } from '../../src/ui/battleReasons';

const provinces: Province[] = Array.from({ length: 6 }, (_, id) => ({
  id, neighbors: [id - 1, id + 1].filter((n) => n >= 0 && n < 6), biome: 'plains', isLand: true, water: null,
  center: { x: id, y: 0 }, cellCount: 320, coastal: false, lakeside: false,
}));
const world = { params: defaultParams('war-polish'), biomes: BASE_BIOMES, provinces } as World;

function tribe(pop: number): Tribe {
  const t: Tribe = {
    id: 2, name: null, colour: 0, eco: newEconomy(world, [5]), settlers: [], kin: false,
    parent: null, attitude: 25, met: true, lastGiftMonth: -99,
  };
  t.eco.provinces[0]!.pop = pop;
  return t;
}

function army(id: number, extra: Partial<Army> = {}): Army {
  return {
    id, owner: 1, province: 0, warriors: 10, startWarriors: 10, task: 'defend', target: null, path: [],
    daysLeft: 0, battle: null, occupyDays: 0, ...extra,
  };
}

describe('tribute demand honesty', () => {
  it('predicts exactly what the demand does, month by month', () => {
    for (let month = 20; month < 60; month++) {
      const eco = { ...newEconomy(world, [0]), authority: 2000, monthsRun: month };
      eco.provinces[0]!.pop = 400;
      const state = { world, eco, tribes: [tribe(50)], tick: 900 };
      const outlook = tributeOutlook(state, 2);
      const res = demandTribute(state, 2);
      if (typeof res === 'string') throw new Error(res);
      const events = res.eco.events.map((e) => e.kind);
      if (outlook === 'accept') expect(res.tribes[0]!.tribute?.payer).toBe('tribe');
      else {
        expect(events[0]).toBe('tributeRefused');
        expect(res.tribes[0]!.relation === 'war').toBe(outlook === 'refuse');
        if (outlook === 'refuse') expect(events.indexOf('warDeclared')).toBeGreaterThan(0);
      }
    }
  });

  it('keeps tribute amounts whole', () => {
    const eco = { ...newEconomy(world, [0]), monthsRun: 30 };
    eco.provinces[0]!.pop = 400;
    const res = demandTribute({ world, eco, tribes: [tribe(10)], tick: 0 }, 2);
    const payment = typeof res === 'string' ? undefined : res.tribes[0]!.tribute;
    if (payment) expect(payment.food % 100).toBe(0);
  });
});

describe('strength readability', () => {
  it('shows field warriors and the levy, and counts the levy for danger', () => {
    const eco = newEconomy(world, [0]);
    eco.provinces[0]!.pop = 100;
    const big = tribe(400);
    expect(levy(big.eco)).toBe(100);
    const card = tribeCardModel(eco, big, world);
    expect(card.forceText).toBe('≈ 0 воинов в поле, до 100 по призыву');
    expect(card.dangerWord).toBe('muchStronger');
  });
});

describe('armies', () => {
  it('formats the real ratio', () => {
    expect(formatTimes(500)).toBe('5 раз');
    expect(formatTimes(130)).toBe('1,3 раза');
    expect(formatTimes(200)).toBe('2 раза');
  });

  it('numbers player armies per owner and merges idle ones', () => {
    const eco = { ...newEconomy(world, [0]), wood: 100_000 };
    eco.provinces[0]!.pop = 100;
    const base: ArmyState = { eco, tribes: [], armies: [army(15, { owner: 3 })], world };
    const a = recruitArmy(base, 0, 10);
    if (typeof a === 'string') throw new Error(a);
    expect(a.armies.at(-1)!.num).toBe(1);
    const merged = mergeArmies({ ...a, armies: a.armies.map((x) => x.owner === 1 ? { ...x, gatherDays: undefined } : x).concat(army(20, { num: 2 })) }, 0);
    if (typeof merged === 'string') throw new Error(merged);
    expect(merged.armies.filter((x) => x.owner === 1)).toHaveLength(1);
    expect(merged.armies.find((x) => x.owner === 1)!.warriors).toBe(20);
    expect(mergeArmies({ ...a, armies: [...a.armies, army(21)] }, 0)).toBe('gathering');
  });

  it('blocks march and counts down while gathering', () => {
    const eco = newEconomy(world, [0]);
    const state: ArmyState = { eco, tribes: [], armies: [army(1, { gatherDays: 12 })], world };
    const row = armyRowModel(state, state.armies[0]!, null, null);
    expect(row.march.disabled).toBe(true);
    expect(row.gatheringText).toBe('Собирается · готов через 12 дн.');
  });

  it('returns disbanded warriors to the population with a journal event', () => {
    const eco = newEconomy(world, [0]);
    const before = eco.provinces[0]!.pop;
    const next = stepReturningWarriors({ ...eco, returningWarriors: [{ province: 0, warriors: 7, daysLeft: 1 }] }, 42);
    expect(next.provinces[0]!.pop).toBe(before + 7);
    expect(next.returningWarriors).toEqual([]);
    expect(next.events.at(-1)).toEqual({ kind: 'warriorsReturned', tick: 42, province: 0, warriors: 7 });
  });
});
