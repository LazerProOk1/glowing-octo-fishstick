import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { FANTASY_BIOMES } from '../../src/content/packs/base/fantasyBiomes';
import { OCCUPY_DAYS } from '../../src/game/armies';
import { newEconomy, provinceReport, stepEconomy, type Economy } from '../../src/game/economy';
import {
  allowedFinds, discoverFinds, findsOf, spoilagePercent, type FindId,
} from '../../src/game/finds';
import { GOALS, checkGoals } from '../../src/game/goals';
import { stepOccupation } from '../../src/game/occupation';
import type { Tribe } from '../../src/game/tribes';
import { startVisibility, UNKNOWN } from '../../src/game/visibility';
import { generateWorld } from '../../src/sim/world/generateWorld';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function world(biome: string, count = 400, coastal = false, seed = '1'): World {
  const provinces: Province[] = Array.from({ length: count }, (_, id) => ({
    id, neighbors: [], biome, isLand: true, water: null, center: { x: id, y: 0 },
    cellCount: 100, coastal, lakeside: false,
  }));
  return { params: defaultParams(seed), biomes: [...BASE_BIOMES, ...FANTASY_BIOMES], provinces } as World;
}

const smallWorld = (() => {
  const params = defaultParams('1');
  return generateWorld({ ...params, options: { ...params.options, size: 'small' } });
})();

function provinceWith(w: World, find: FindId): number {
  for (const [id, found] of findsOf(w)) if (found === find) return id;
  throw new Error(`no ${find}`);
}

/** An economy owning one province, with all goals done and no choices, so only find effects differ. */
function owning(w: World, id: number, known: boolean): Economy {
  const eco = newEconomy(w, [id]);
  return {
    ...eco, goalsDone: GOALS.map((goal) => goal.id), lastChoiceMonth: {},
    knownFinds: known ? [id] : [],
  };
}

describe('finds', () => {
  it('places finds deterministically per world seed and caches them', () => {
    const a = findsOf(smallWorld);
    expect(findsOf(smallWorld)).toBe(a);
    const params = defaultParams('1');
    const again = generateWorld({ ...params, options: { ...params.options, size: 'small' } });
    expect([...findsOf(again)]).toEqual([...a]);
    expect([...findsOf(world('hills', 400, false, '2'))]).not.toEqual([...findsOf(world('hills'))]);
  });

  it('gives about one in fourteen eligible provinces a find allowed there', () => {
    const eligible = smallWorld.provinces.filter((province) => allowedFinds(province).length > 0);
    const finds = findsOf(smallWorld);
    expect(finds.size).toBeGreaterThan(eligible.length / 28);
    expect(finds.size).toBeLessThan(eligible.length / 8);
    for (const [id, find] of finds) expect(allowedFinds(smallWorld.provinces[id]!)).toContain(find);
    const hills = findsOf(world('hills', 2000)).size;
    expect(hills).toBeGreaterThan(2000 / 18);
    expect(hills).toBeLessThan(2000 / 11);
  });

  it('allows finds by biome and coast', () => {
    const at = (biome: string, coastal = false) => allowedFinds(world(biome, 1, coastal).provinces[0]!);
    expect(at('hills')).toEqual(['copper', 'flint']);
    expect(at('mountains')).toEqual(['copper', 'obsidian']);
    expect(at('ash_wastes')).toEqual(['obsidian']);
    expect(at('desert')).toEqual(['flint', 'salt']);
    expect(at('plains', true)).toEqual(['flint', 'salt']);
    expect(at('forest')).toEqual([]);
    expect(at('taiga', true)).toEqual(['salt', 'amber']);
    expect(at('glacier', true)).toEqual([]);
    expect(at('no_such_biome', true)).toEqual([]);
  });

  it('discovers finds in known provinces once, sorted, with events', () => {
    const w = world('hills', 200);
    const ids = [...findsOf(w).keys()];
    const vis = new Uint8Array(200);
    const eco = newEconomy(w, []);
    expect(discoverFinds(eco, w, vis, 5)).toBe(eco);
    vis[ids[2]!] = 1;
    vis[ids[0]!] = 2;
    const found = discoverFinds(eco, w, vis, 5);
    expect(found.knownFinds).toEqual([ids[0], ids[2]]);
    expect(found.events).toEqual([
      { kind: 'found', tick: 5, province: ids[0], find: findsOf(w).get(ids[0]!) },
      { kind: 'found', tick: 5, province: ids[2], find: findsOf(w).get(ids[2]!) },
    ]);
    vis[ids[1]!] = 1;
    const more = discoverFinds(found, w, vis, 9);
    expect(more.knownFinds).toEqual(ids.slice(0, 3));
    expect(more.events.slice(2)).toEqual([{ kind: 'found', tick: 9, province: ids[1], find: findsOf(w).get(ids[1]!) }]);
    expect(discoverFinds(more, w, vis, 10)).toBe(more);
    expect(eco.knownFinds).toEqual([]);
  });

  it('discovers finds visible at the start of a real world', () => {
    const vis = startVisibility(smallWorld, [0]);
    const eco = discoverFinds(newEconomy(smallWorld, []), smallWorld, vis, 0);
    for (const id of eco.knownFinds) expect(vis[id]).not.toBe(UNKNOWN);
  });

  it.each([true, false])('awards ownFind once after conquest and discovery (known before conquest: %s)', (known) => {
    const w = world('hills');
    const target = provinceWith(w, 'copper');
    const home = w.provinces.find(({ id }) => !findsOf(w).has(id))!.id;
    const eco = { ...newEconomy(w, [home]), knownFinds: known ? [target] : [],
      goalsDone: GOALS.map(({ id }) => id).filter((id) => id !== 'ownFind') };
    const tribe: Tribe = {
      id: 2, name: null, colour: 0, eco: newEconomy(w, [target]), settlers: [], kin: false, parent: null,
      attitude: 0, met: true, lastGiftMonth: -99, lastTradeMonth: -99, relation: 'war', warSince: 0,
      wars: [], allies: [], memory: [], warEnds: {},
    };
    const owners = new Int16Array(w.provinces.length);
    owners[home] = 1;
    owners[target] = tribe.id;
    expect(checkGoals(eco, w, 19).events).toEqual([]);
    const captured = stepOccupation({
      eco, tribes: [tribe], battles: [], owners, warCheck: (a, b) => a !== b, tick: 20,
      armies: [{ id: 1, owner: 1, province: target, warriors: 20, startWarriors: 20, task: 'march',
        target: null, path: [], daysLeft: 0, battle: null, occupyDays: OCCUPY_DAYS - 1 }],
    }).eco;
    expect(captured.provinces.map(({ id }) => id)).toEqual([home, target]);
    if (!known) expect(checkGoals(captured, w, 20).events).toEqual([]);
    const revealed = discoverFinds(captured, w, startVisibility(w, [home, target]), 21);
    const april = stepEconomy(revealed, w, 31);
    expect(april.authority).toBe(stepEconomy({ ...revealed, goalsDone: [...revealed.goalsDone, 'ownFind'] }, w, 31).authority + 500);
    const may = stepEconomy(april, w, 61);
    expect(may.events.filter(({ kind }) => kind === 'goalDone')).toEqual([{ kind: 'goalDone', tick: 31, goal: 'ownFind' }]);
  });

  it.each(['copper', 'obsidian'] as const)('%s owned and known gives 1 authority a month', (find) => {
    const w = world(find === 'copper' ? 'hills' : 'mountains');
    const id = provinceWith(w, find);
    const gain = (known: boolean) => {
      const eco = owning(w, id, known);
      return stepEconomy(eco, w, 31).authority - eco.authority;
    };
    expect(gain(true) - gain(false)).toBe(100);
  });

  it('amber gives 1 authority, salt and flint 0.5 a month', () => {
    const taiga = world('taiga', 400, true);
    const steppe = world('steppe');
    for (const [w, find, extra] of [[taiga, 'amber', 100], [taiga, 'salt', 50], [steppe, 'flint', 50]] as const) {
      const id = provinceWith(w, find);
      const known = owning(w, id, true);
      const unknown = owning(w, id, false);
      expect(stepEconomy(known, w, 31).authority - stepEconomy(unknown, w, 31).authority).toBe(extra);
    }
  });

  it('salt lowers spoilage by one point per owned salt, down to 2 %', () => {
    const w = world('desert');
    const salts = [...findsOf(w)].filter(([, find]) => find === 'salt').map(([id]) => id);
    expect(salts.length).toBeGreaterThanOrEqual(3);
    const eco = (count: number): Economy => ({
      ...newEconomy(w, salts.slice(0, 3)), knownFinds: salts.slice(0, count),
    });
    expect([0, 1, 2, 3].map((count) => spoilagePercent(eco(count), w))).toEqual([4, 3, 2, 2]);

    const id = salts[0]!;
    const spoiled = (known: boolean) => {
      const start = { ...owning(w, id, known), food: 100_000 };
      return stepEconomy(start, w, 31).lastMonth.spoiled;
    };
    expect(spoiled(true)).toBeLessThan(spoiled(false));
    expect(Math.abs(spoiled(true) * 4 - spoiled(false) * 3)).toBeLessThanOrEqual(4);
  });

  it('flint raises its province wood and stone by 20 %', () => {
    const w = world('hills');
    const id = provinceWith(w, 'flint');
    const report = (known: boolean) => {
      const eco = owning(w, id, known);
      return provinceReport({ ...eco, provinces: [{ ...eco.provinces[0]!, pop: 300 }] }, w, id)!.produce;
    };
    const base = report(false);
    const boosted = report(true);
    expect(boosted.food).toBe(base.food);
    // Hills: wood 30 → 36, stone 60 → 72 per worker.
    expect(boosted.wood * 30).toBe(base.wood * 36);
    expect(boosted.stone * 60).toBe(base.stone * 72);
  });
});
