import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { foodCap, materialCap, newEconomy, provinceReport, stepEconomy } from '../../src/game/economy';
import { initializeTribeResearch, researchContacts, researchInputs, researchOf, stepEconomyResearch } from '../../src/game/tech/integration';
import { eraOf, newResearch, selectResearch } from '../../src/game/tech/state';
import { defaultParams } from '../../src/sim/world/params';
import { dateOfTick } from '../../src/game/calendar';
import { parseGame, serializeGame } from '../../src/game/save';
import { played } from './saveFixtures';
import type { Tribe } from '../../src/game/tribes';
import type { World } from '../../src/sim/world/types';

const world = {
  params: defaultParams('tech-integration'), biomes: BASE_BIOMES,
  provinces: [0, 1].map((id) => ({
    id, isLand: true, water: null, cellCount: 320, center: { x: id, y: 0 },
    biome: 'plains', neighbors: [1 - id], coastal: false, lakeside: false,
  })),
  adjacency: [{ a: 0, b: 1, length: 10, riverLength: 4, river: false, strait: false }],
  edgesOf: [[0], [0]],
} as World;

describe('research integration', () => {
  it('counts completed practical buildings and derives real monthly capacity', () => {
    const eco = newEconomy(world, [0]);
    eco.provinces[0]!.slots = [{ building: 'farm', monthsLeft: 0 }, { building: 'farm', monthsLeft: 1 }];
    const inputs = researchInputs(eco, world, [], 1, 0);
    expect(inputs.counts.farm).toBe(1);
    expect(inputs.counts.riverFarm).toBe(1);
    expect(inputs.population).toBe(90);
    eco.research = selectResearch(newResearch(), 'economy', 'S04')!;
    const after = stepEconomyResearch(eco, [], world, [], [], 30).eco;
    expect(after.research?.progress.S04).toBe(770);
    expect(eco.research.progress).toEqual({});
  });

  it('applies agricultural research to production without modifying the neutral economy', () => {
    const eco = newEconomy(world, [0]);
    eco.provinces[0]!.way = 'fields';
    eco.season = 'summer';
    const base = provinceReport(eco, world, 0)!.produce.food;
    const advanced = { ...eco, research: { ...newResearch(), completed: { S04: 1 } } };
    expect(provinceReport(advanced, world, 0)!.produce.food).toBeGreaterThan(base);
    expect(provinceReport(eco, world, 0)!.produce.food).toBe(base);
    expect(stepEconomy(advanced, world, 0)).toBe(advanced);
  });
});

describe('century research pacing with a real settled economy', () => {
  it('reaches new eras gradually and completes research within a century', () => {
    const land = { ...world, provinces: Array.from({ length: 5 }, (_, id) => ({
      ...world.provinces[0]!, id, neighbors: [],
    })), adjacency: [], edgesOf: [[], [], [], [], []] } as World;
    const settled = newEconomy(land, [1, 2, 3, 4]);
    for (const p of settled.provinces) {
      p.pop = 90;
      p.way = 'fields';
      p.slots = [
        { building: 'farm', monthsLeft: 0 }, { building: 'farm', monthsLeft: 0 },
        { building: 'granary', monthsLeft: 0 }, { building: 'shrine', monthsLeft: 0 },
      ];
    }
    settled.food = foodCap(settled);
    settled.wood = materialCap(settled);
    let eco = newEconomy(land, [0]);
    let tribe: Tribe = initializeTribeResearch({
      id: 2, name: 'Test', colour: 0, eco: settled, settlers: [], kin: false,
      parent: null, attitude: 0, met: false, lastGiftMonth: -12,
    }, land, 0);
    let first = 0, bronze = 0, iron = 0, all = 0;
    for (let tick = 1; tick <= 36500; tick++) {
      if (dateOfTick(tick).day !== 1) continue;
      const previous = tribe;
      eco = { ...eco, monthsRun: eco.monthsRun + 1 };
      tribe = { ...tribe, eco: stepEconomy(tribe.eco, land, tick, false) };
      const next = stepEconomyResearch(eco, [tribe], land, [], [previous], tick);
      eco = next.eco;
      tribe = next.tribes[0]!;
      const done = tribe.eco.research!.completed;
      const month = eco.monthsRun;
      if (!first && Object.keys(done).length) first = month;
      if (!bronze && eraOf(done) !== 'stone') bronze = month;
      if (!iron && eraOf(done) === 'iron') iron = month;
      if (!all && Object.keys(done).length === 26) all = month;
    }
    expect(first).toBeGreaterThanOrEqual(8);
    expect(first).toBeLessThanOrEqual(30);
    expect(bronze).toBeGreaterThanOrEqual(48);
    expect(bronze).toBeLessThanOrEqual(144);
    expect(iron).toBeGreaterThanOrEqual(120);
    expect(iron).toBeLessThanOrEqual(330); // spec says 10–22 y; the author wants longer games, measured 26 y
    expect(all).toBeGreaterThanOrEqual(300);
    expect(all).toBeLessThanOrEqual(720);
    expect(tribe.eco.research?.completed.I04).toBeDefined();
  });
});

describe('research persistence and actual diplomatic contacts', () => {
  it('round-trips an active order and rejects malformed research in a v13 save', () => {
    const snapshot = played();
    const research = selectResearch(newResearch(), 'economy', 'S04')!;
    research.progress.S04 = 123;
    const serialized = serializeGame({ ...snapshot, eco: { ...snapshot.eco, research } });
    expect(parseGame(serialized)?.eco.research).toEqual(research);
    const broken = JSON.parse(serialized);
    broken.eco.research.effort.economy = 101;
    expect(parseGame(JSON.stringify(broken))).toBeNull();
    const legacy = JSON.parse(serializeGame(snapshot));
    legacy.version = 12;
    delete legacy.eco.research;
    const loaded = parseGame(JSON.stringify(legacy));
    expect(loaded).not.toBeNull();
    expect(researchOf(loaded!.eco)).toEqual(newResearch());
  });

  it('allows knowledge exchange only with met peoples and rejects sea straits as land borders', () => {
    const eco = newEconomy(world, [0]);
    const tribe: Tribe = {
      id: 2, name: 'Test', colour: 0, eco: newEconomy(world, [1]),
      settlers: [], kin: false, parent: null, attitude: 40, met: false, lastGiftMonth: -12,
    };
    expect(researchContacts(eco, [tribe], world, [])).toEqual([]);
    const met = { ...tribe, met: true };
    expect(researchContacts(eco, [met], world, [tribe])[0]).toMatchObject({
      met: true, landBorder: true, friendly: true, firstContact: true,
    });
    const strait = { ...world, adjacency: world.adjacency.map((edge) => ({ ...edge, strait: true })) };
    expect(researchContacts(eco, [met], strait, [met])[0]).toMatchObject({
      landBorder: false, firstContact: false,
    });
    const informed = { ...met, eco: { ...met.eco, research: { ...newResearch(), completed: { S04: 0 } } } };
    const next = stepEconomyResearch({ ...eco, monthsRun: 1 }, [informed], world, [], [informed], 31);
    expect(next.eco.research?.diffusion.S04).toBe(2);
    expect(next.eco.research?.intelligence[0]?.completed).toContain('S04');
    const wartime: Tribe = { ...informed, relation: 'war' };
    const war = stepEconomyResearch({ ...eco, monthsRun: 1 }, [wartime], world, [], [wartime], 31);
    expect(war.eco.research?.diffusion.S04).toBeUndefined();
  });
});
