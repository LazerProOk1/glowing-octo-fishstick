import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import { newEconomy } from '../../src/game/economy';
import { gameOutcome, MIN_OWN_LAND, victoryProgress } from '../../src/game/outcome';
import { newScouts } from '../../src/game/scouts';
import { newStats, updateStats } from '../../src/game/stats';
import type { Tribe } from '../../src/game/tribes';
import { startVisibility } from '../../src/game/visibility';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { eventRow, isKeyEvent } from '../../src/ui/eventFeed';
import { logEntries } from '../../src/ui/logModel';
import { stepDay, stepDays } from '../../src/ui/sessionStep';
import { performChoice, performWar } from '../../src/ui/tribeSession';

function islandWorld(mainCount: number, seaCount: number, islandCount: number): World {
  const total = mainCount + seaCount + islandCount;
  const provinces: Province[] = Array.from({ length: total }, (_, id) => {
    const isSea = id >= mainCount && id < mainCount + seaCount;
    const neighbors: number[] = [];
    if (id < mainCount) {
      if (id > 0) neighbors.push(id - 1);
      if (id + 1 < mainCount) neighbors.push(id + 1);
    } else if (!isSea) {
      if (id > mainCount + seaCount) neighbors.push(id - 1);
      if (id + 1 < total) neighbors.push(id + 1);
    }
    return {
      id,
      neighbors,
      biome: isSea ? 'ocean' : 'plains',
      isLand: !isSea,
      water: isSea ? 'sea' : null,
      center: { x: id * 10, y: 0 },
      cellCount: 320,
      coastal: false,
      lakeside: false,
    };
  });
  return {
    params: defaultParams('outcome-test'),
    biomes: BASE_BIOMES,
    provinces,
    adjacency: [],
    edgesOf: provinces.map(() => []),
  } as unknown as World;
}

function makeTribe(world: World, id: number, provinces: number[], overrides: Partial<Tribe> = {}): Tribe {
  return {
    id,
    name: `Tribe ${id}`,
    colour: id - 2,
    eco: newEconomy(world, provinces),
    settlers: [],
    kin: false,
    parent: null,
    attitude: 0,
    met: true,
    lastGiftMonth: -99,
    lastTradeMonth: -99,
    relation: 'peace',
    wars: [],
    allies: [],
    memory: [],
    warEnds: {},
    ...overrides,
  };
}

describe('victoryProgress and gameOutcome', () => {
  it('computes landShare only on the player landmass and triggers land victory at 50% of settled land', () => {
    // 40 main landmass provinces (some unsettled) + 1 sea + 10 separate island provinces.
    const world = islandWorld(40, 1, 10);
    const islandTribe = makeTribe(world, 2, [41, 42, 43, 44, 45]);
    const mainTribe = makeTribe(world, 3, Array.from({ length: 16 }, (_, i) => 20 + i));

    // 15 own + 16 rival = 31 settled on landmass -> floor(15 * 1000 / 31) = 483‰ (< 500‰).
    const eco15 = newEconomy(world, Array.from({ length: 15 }, (_, i) => i));
    const p15 = victoryProgress({ eco: eco15, tribes: [islandTribe, mainTribe], world });
    expect(p15.landShare).toBe(483);
    expect(p15.landTarget).toBe(500);
    expect(p15.ownLand).toBe(15);
    expect(p15.totalLand).toBe(31); // islandTribe and unsettled provinces excluded
    expect(p15.rivalsOnLandmass).toBe(1); // islandTribe excluded
    expect(p15.rivalsSubdued).toBe(0);
    expect(gameOutcome({ eco: eco15, tribes: [islandTribe, mainTribe], world })).toBeNull();

    // Even if the single rival on landmass is subdued, < 2 rivals cannot trigger subdued victory.
    const subduedSingle = { ...mainTribe, tribute: { payer: 'tribe' as const, food: 500, until: 12 } };
    expect(gameOutcome({ eco: eco15, tribes: [islandTribe, subduedSingle], world })).toBeNull();

    // 16 own + 16 rival = 32 settled -> 500‰ with >=15 own provinces -> land victory.
    const eco16 = newEconomy(world, Array.from({ length: 16 }, (_, i) => i));
    expect(victoryProgress({ eco: eco16, tribes: [islandTribe, mainTribe], world }).landShare).toBe(500);
    expect(gameOutcome({ eco: eco16, tribes: [islandTribe, mainTribe], world })).toEqual({ kind: 'victory', reason: 'land' });
  });

  it('never wins by land below MIN_OWN_LAND even at 100% settled share', () => {
    const world = islandWorld(20, 0, 0);
    const tiny = newEconomy(world, Array.from({ length: MIN_OWN_LAND - 1 }, (_, i) => i));
    const progress = victoryProgress({ eco: tiny, tribes: [], world });
    expect(progress.ownLand).toBe(MIN_OWN_LAND - 1);
    expect(progress.totalLand).toBe(MIN_OWN_LAND - 1);
    // victoryProgress always computes landShare (not floored to 0), but gameOutcome checks MIN_OWN_LAND.
    expect(progress.landShare).toBe(1000);
    expect(gameOutcome({ eco: tiny, tribes: [], world })).toBeNull();
  });

  it('triggers subdued victory when all >=2 rivals on landmass are destroyed or paying tribute', () => {
    const world = islandWorld(20, 1, 10);
    const eco = {
      ...newEconomy(world, [0, 1]),
      monthsRun: 5,
      fallenTribes: [
        { id: 2, name: 'FallenMain', origin: 18 },
        { id: 4, name: 'FallenIsland', origin: 25 },
      ],
    };
    const tributary = makeTribe(world, 3, [10, 11], { tribute: { payer: 'tribe', food: 400, until: 20 }, tributeMonths: 24 });
    const islandFree = makeTribe(world, 5, [21, 22]); // another landmass, free -> does not block

    const progress = victoryProgress({ eco, tribes: [tributary, islandFree], world });
    expect(progress.rivalsOnLandmass).toBe(2);
    expect(progress.rivalsSubdued).toBe(2);
    expect(gameOutcome({ eco, tribes: [tributary, islandFree], world })).toEqual({ kind: 'victory', reason: 'subdued' });

    // If the player is paying tribute (not receiving), rival is NOT subdued.
    const reverseTribute = makeTribe(world, 3, [10, 11], { tribute: { payer: 'player', food: 400, until: 20 } });
    expect(victoryProgress({ eco, tribes: [reverseTribute, islandFree], world }).rivalsSubdued).toBe(1);
    expect(gameOutcome({ eco, tribes: [reverseTribute, islandFree], world })).toBeNull();
  });

  it('detects defeat for noLand and scattered (<20 pop)', () => {
    const world = islandWorld(10, 0, 0);
    const noLand = newEconomy(world, []);
    expect(victoryProgress({ eco: noLand, tribes: [], world }).landShare).toBe(0);
    expect(gameOutcome({ eco: noLand, tribes: [], world })).toEqual({ kind: 'defeat', reason: 'noLand' });

    const scattered = newEconomy(world, [0]);
    scattered.provinces[0]!.pop = 19;
    expect(gameOutcome({ eco: scattered, tribes: [], world })).toEqual({ kind: 'defeat', reason: 'scattered' });

    scattered.provinces[0]!.pop = 20;
    expect(gameOutcome({ eco: scattered, tribes: [], world })).toBeNull();
  });
});

describe('GameStats and sessionStep outcome integration', () => {
  it('tracks event stats accurately and ignores AI-vs-AI tribe destruction', () => {
    const world = islandWorld(10, 0, 0);
    const eco = newEconomy(world, [0, 1]);
    const stats0 = newStats(eco, 0);
    const battleReport = {
      province: 2,
      attacker: { owner: 1, start: 20, end: 15 },
      defender: { owner: 2, start: 10, end: 3 },
      winner: 1,
      terrain: 'plains' as const,
      river: false,
      ratio: 200,
      reasons: { ours: ['outnumbering' as const], theirs: [] },
    };
    const nextEco = {
      ...eco,
      provinces: [...eco.provinces, { ...eco.provinces[1]!, id: 2, pop: 50 }],
      events: [
        ...eco.events,
        { kind: 'metTribe' as const, tick: 5, tribe: 2 },
        { kind: 'warDeclared' as const, tick: 6, tribe: 2, by: 'player' as const },
        { kind: 'battleEnded' as const, tick: 10, province: 2, enemy: 2, report: battleReport },
        { kind: 'battleEnded' as const, tick: 12, province: 1, enemy: 2, report: { ...battleReport, winner: 2 } },
        { kind: 'provinceCaptured' as const, tick: 20, province: 2, from: 2 },
        { kind: 'provinceLost' as const, tick: 25, province: 1, by: 2 },
        { kind: 'tribeDestroyed' as const, tick: 30, tribe: 2, by: 1 },
        { kind: 'tribeDestroyed' as const, tick: 31, tribe: 3, by: 4 },
        { kind: 'choiceMade' as const, tick: 32, choice: 'drought' as const, option: 0 },
      ],
    };
    const updated = updateStats(stats0, eco.events, nextEco, { tributesReceived: 1500, choicesMade: 1 });
    expect(updated).toEqual({
      startTick: 0,
      peakPop: 90 + 40 + 50,
      peakProvinces: 3,
      battlesWon: 1,
      battlesLost: 1,
      provincesCaptured: 1,
      provincesLost: 1,
      tribesDestroyed: 1,
      tribesMet: 1,
      wars: 1,
      tributesReceived: 1500,
      choicesMade: 2,
    });
  });

  it('tracks diplomacy stats in performWar and performChoice', () => {
    const world = islandWorld(6, 0, 0);
    const eco = {
      ...newEconomy(world, [0, 1]),
      monthsRun: 12,
      pending: { id: 'peaceOffer' as const, province: null, tick: 10, tribe: 2, month: 12, peaceKind: 'white' as const },
    };
    const tribe = makeTribe(world, 2, [4, 5], { relation: 'war', warSince: 0 });
    const stats = newStats(eco, 0);

    const peaceRes = performChoice(eco, [tribe], world, 10, 0, stats)!;
    expect(peaceRes.stats?.choicesMade).toBe(1);

    const peaceful = makeTribe(world, 3, [2, 3]);
    const warRes = performWar(peaceRes.eco, [...peaceRes.tribes, peaceful], 11, 3, peaceRes.stats)!;
    expect(warRes.stats?.wars).toBe(1);
  });

  it('records outcome once on monthly stepDay, emits journal event, and lets player continue', () => {
    const world = islandWorld(20, 0, 0);
    const own = Array.from({ length: MIN_OWN_LAND }, (_, i) => i);
    const eco = newEconomy(world, own); // 15/15 settled = 1000‰ (>= MIN_OWN_LAND)
    const vis = startVisibility(world, own);
    // Step to day 31 (month 1 boundary, tick 31 -> day 1 of month 4).
    const after = stepDays({ eco, vis, scouts: newScouts(), settlers: [], tribes: [], armies: [], battles: [] }, world, 0, 31);
    expect(after.outcome).toEqual({ kind: 'victory', reason: 'land' });
    const victoryEvents = after.eco.events.filter((e) => e.kind === 'victory');
    expect(victoryEvents).toHaveLength(1);
    expect(isKeyEvent(victoryEvents[0]!)).toBe(true);
    expect(eventRow(victoryEvents[0]!, world.params.seed).text).toContain('Победа');
    expect(logEntries(after.eco.events, world.params.seed, 'key').some((r) => r.text.includes('Победа'))).toBe(true);

    // Continuing another month does not re-fire victory or overwrite stored outcome even if pop drops.
    const weakened = {
      ...after,
      eco: { ...after.eco, provinces: [{ ...after.eco.provinces[0]!, pop: 5 }] },
    };
    const later = stepDay(weakened, world, 61);
    expect(later.outcome).toEqual({ kind: 'victory', reason: 'land' });
    expect(later.eco.events.filter((e) => e.kind === 'victory')).toHaveLength(1);
    expect(later.eco.events.filter((e) => e.kind === 'defeat')).toHaveLength(0);
  });
});
