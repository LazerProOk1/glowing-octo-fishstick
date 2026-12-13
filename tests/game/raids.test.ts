import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import type { Army } from '../../src/game/armies';
import { newEconomy, totalPop } from '../../src/game/economy';
import { governance } from '../../src/game/governance';
import { stepRelations } from '../../src/game/raids';
import type { Tribe } from '../../src/game/tribes';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';

function tiny(graph: number[][]): World {
  const provinces: Province[] = graph.map((neighbors, id) => ({
    id, neighbors, biome: 'plains', isLand: true, water: null, center: { x: id, y: 0 },
    cellCount: 320, coastal: false, lakeside: false,
  }));
  return { params: defaultParams('raid-test'), biomes: BASE_BIOMES, provinces } as World;
}

function tribe(world: World, id: number, homes: number[], pop: number, overrides: Partial<Tribe> = {}): Tribe {
  const eco = newEconomy(world, homes);
  eco.provinces = eco.provinces.map((province) => ({ ...province, pop }));
  return {
    id, name: `Tribe ${id}`, colour: id - 2, settlers: [], kin: false, parent: null,
    met: true, attitude: 0, lastGiftMonth: -99, eco, ...overrides,
  };
}

describe('monthly relations', () => {
  it('replays raids in both directions, with bounded casualties and stores', () => {
    const world = tiny([[1, 2, 3, 4, 5], [0], [0], [0], [0], [0]]);
    const enemy = tribe(world, 2, [1, 2, 3, 4, 5], 200, { relation: 'war', warSince: 0 });
    const player = tribe(world, 1, [0], 1000).eco;
    const before = totalPop(player) + totalPop(enemy.eco);
    let sawPlayerWin = false;
    let sawTribeWin = false;
    for (let month = 1; month <= 24; month++) {
      const state = { eco: { ...player, monthsRun: month }, tribes: [enemy], tick: month * 30 };
      const next = stepRelations(state, world);
      expect(stepRelations(state, world)).toEqual(next);
      expect(next.eco.authority).toBe(player.authority - 50);
      const rival = next.tribes[0]!.eco;
      if (totalPop(next.eco) > totalPop(player)) sawPlayerWin = true;
      if (totalPop(rival) > totalPop(enemy.eco)) sawTribeWin = true;
      expect(totalPop(next.eco)).toBeGreaterThanOrEqual(totalPop(player) - 30);
      expect(totalPop(rival)).toBeGreaterThanOrEqual(totalPop(enemy.eco) - 30);
      expect(totalPop(next.eco) + totalPop(rival)).toBeGreaterThanOrEqual(before - 36);
      expect(totalPop(next.eco) + totalPop(rival)).toBeLessThanOrEqual(before);
      expect(next.eco.food).toBeGreaterThanOrEqual(0);
      expect(rival.food).toBeGreaterThanOrEqual(0);
      expect(next.eco.food + rival.food).toBeLessThanOrEqual(player.food + enemy.eco.food);
      for (const event of next.eco.events) {
        if (event.kind !== 'raid') continue;
        expect(event.raids).toBeGreaterThan(0);
        expect(event.raids).toBeLessThanOrEqual(3);
        expect(event.people).toBeLessThanOrEqual(event.raids * 10);
      }
    }
    expect(sawPlayerWin && sawTribeWin).toBe(true);
    expect(totalPop(player)).toBe(1000);
    expect(totalPop(enemy.eco)).toBe(1000);
  });

  it.each([1, 2])('owner %i can raid with a ready expedition but not through a guarded frontier', (owner) => {
    const world = tiny([[1], [0]]);
    const player = tribe(world, 1, [0], 200).eco;
    const enemy = tribe(world, 2, [1], 200, { relation: 'war', warSince: 0 });
    const expedition: Army = { id: 1, owner, province: owner - 1, warriors: 20, startWarriors: 20,
      task: 'march', target: 2 - owner, path: [2 - owner], daysLeft: 2, battle: null, occupyDays: 0 };
    const by = owner === 1 ? 'player' : 'tribe';
    let offensiveRaids = 0;
    for (let month = 1; month <= 24; month++) {
      const state = { eco: { ...player, monthsRun: month }, tribes: [enemy], tick: month * 30 };
      const run = (armies: Army[]) => stepRelations({ ...state, armies }, world);
      const raids = (result: ReturnType<typeof run>) => result.eco.events.filter(e => e.kind === 'raid');
      const offensive = run([expedition]);
      expect(run([expedition])).toEqual(offensive);
      const events = raids(offensive);
      expect(events.every(e => e.by === by)).toBe(true);
      offensiveRaids += events.reduce((n, e) => n + e.raids, 0);
      if (events.length > 0) {
        const victim = owner === 1 ? offensive.tribes[0]!.eco : offensive.eco;
        expect(totalPop(victim)).toBeLessThan(200);
        expect(victim.food).toBeLessThan(60_000);
      }
      expect(raids(run([{ ...expedition, task: 'defend', target: null, path: [], daysLeft: 0 }]))).toEqual([]);
      expect(raids(run([{ ...expedition, battle: 1 }]))).toEqual([]);
      // An unfinished legacy formation is neither offensive strength nor a blocking zone.
      expect(run([{ ...expedition, gatherDays: 10 }])).toEqual(run([]));
    }
    expect(offensiveRaids).toBeGreaterThan(0);
  });

  it('does not suppress frontier raids because an owner is overloaded or its recruits are gathering', () => {
    const world = tiny([[1], [0], [], [], []]);
    const player = tribe(world, 1, [0], 100).eco;
    const enemy = tribe(world, 2, [1, 2, 3, 4], 100, { relation: 'war', warSince: 0 });
    expect(governance(enemy.eco, world).overload).toBe(2); // burden 13, capacity 11
    const army: Army = { id: 1, owner: 2, province: 1, warriors: 20, startWarriors: 20, task: 'defend',
      target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0, gatherDays: 10 };
    let incoming = 0;
    for (let month = 1; month <= 24; month++) {
      const state = { eco: { ...player, monthsRun: month }, tribes: [enemy], tick: month * 30 };
      const gathering = stepRelations({ ...state, armies: [army] }, world);
      const ready = stepRelations({ ...state, armies: [{ ...army, gatherDays: 0 }] }, world);
      expect(ready.eco.events.some(e => e.kind === 'raid')).toBe(false);
      expect(gathering.tribes[0]!.eco.provinces.map(p => p.id)).toEqual([1, 2, 3, 4]);
      for (const e of gathering.eco.events) if (e.kind === 'raid' && e.by === 'tribe') incoming += e.raids;
    }
    expect(incoming).toBeGreaterThan(0);
  });

  it('attacks only bordering tribes and respects pacts and truces until expiry', () => {
    const world = tiny([[1, 2], [0], [0], []]);
    const eco = { ...newEconomy(world, [0]), monthsRun: 10 };
    const pact = tribe(world, 2, [1], 125, { attitude: -60, pactUntil: 11 });
    const truce = tribe(world, 3, [2], 125, { attitude: -60, relation: 'truce', truceUntil: 11 });
    const distant = tribe(world, 4, [3], 200, { attitude: -60 });
    const tribes = [pact, truce, distant];
    const protectedMonth = stepRelations({ eco, tribes }, world);
    expect(protectedMonth.tribes.map(({ relation }) => relation)).toEqual([undefined, 'truce', undefined]);
    const expired = stepRelations({ eco: { ...eco, monthsRun: 11 }, tribes }, world);
    expect(expired.tribes.map(({ relation }) => relation)).toEqual(['war', 'war', undefined]);
  });

  it('forms mutual alliances against a dominant player and joins an ally’s war', () => {
    const world = tiny([[1], [0, 2], [1]]);
    const eco = { ...tribe(world, 1, [0], 300).eco, monthsRun: 10 };
    const first = tribe(world, 2, [1], 90, { attitude: -10, relation: 'war', warSince: 8 });
    const second = tribe(world, 3, [2], 90, { attitude: -10 });
    const next = stepRelations({ eco, tribes: [first, second] }, world);
    expect(next.tribes.map(({ allies }) => allies)).toEqual([[3], [2]]);
    expect(next.tribes.map(({ relation }) => relation)).toEqual(['war', 'war']);
  });

  it('pays only the available food and clears tribute after its final scheduled payment', () => {
    const world = tiny([[], []]);
    const eco = { ...newEconomy(world, [0]), monthsRun: 4 };
    const tribute = { payer: 'tribe' as const, food: 1000, until: 5 };
    const payer = tribe(world, 2, [1], 90, { tribute });
    payer.eco.food = 300;
    const next = stepRelations({ eco, tribes: [payer] }, world);
    expect(next.eco.food).toBe(eco.food + 300);
    expect(next.tribes[0]!.eco.food).toBe(0);
    const expired = stepRelations({ eco: { ...eco, monthsRun: 5 }, tribes: [payer] }, world);
    expect(expired.eco.food).toBe(eco.food + 300);
    expect(expired.tribes[0]!.eco.food).toBe(0);
    expect(expired.tribes[0]!.tribute).toBeUndefined();
    expect(expired.eco.events.some(({ kind }) => kind === 'tributeEnds')).toBe(true);
    const later = stepRelations({ ...expired, eco: { ...expired.eco, monthsRun: 6 } }, world);
    expect(later.eco.food).toBe(expired.eco.food);
  });

  it('does not replace a pending choice and otherwise offers peace to a stronger player', () => {
    const world = tiny([[1], [0]]);
    const eco = { ...tribe(world, 1, [0], 300).eco, monthsRun: 6 };
    const enemy = tribe(world, 2, [1], 90, { relation: 'war', warSince: 0 });
    const pending = { id: 'firstContact' as const, tick: 179, tribe: 2, province: null };
    expect(stepRelations({ eco: { ...eco, pending }, tribes: [enemy] }, world).eco.pending).toEqual(pending);
    expect(stepRelations({ eco, tribes: [enemy], tick: 180 }, world).eco.pending)
      .toMatchObject({ id: 'peaceOffer', peaceKind: 'tribute', tribe: 2, month: 6, tick: 180 });
  });

  it('allows urgent peace offers while civilian contact decisions are deferred by the quiet period', () => {
    const world = tiny([[1], [0]]);
    const eco = { ...tribe(world, 1, [0], 300).eco, monthsRun: 6, pendingContacts: [2], lastChoiceMonth: { drought: 5 } };
    const enemy = tribe(world, 2, [1], 90, { relation: 'war', warSince: 0 });
    const result = stepRelations({ eco, tribes: [enemy], tick: 180 }, world);
    expect(result.eco.pending).toMatchObject({ id: 'peaceOffer', peaceKind: 'tribute', tribe: 2, month: 6, tick: 180 });
    expect(result.eco.pendingContacts).toEqual([2]);
    // When the contact is due, the established priority and one-pending-slot rule still apply.
    expect(stepRelations({ eco: { ...eco, lastChoiceMonth: { drought: 0 } }, tribes: [enemy], tick: 180 }, world).eco.pending).toBeNull();
  });

  it('merges same-month peace offers from several tribes into one pending choice', () => {
    const world = tiny([[1, 2], [0], [0]]);
    const eco = { ...newEconomy(world, [0]), monthsRun: 12 };
    const a = tribe(world, 2, [1], 90, { relation: 'war', warSince: 0 });
    const b = tribe(world, 3, [2], 90, { relation: 'war', warSince: 0 });
    const next = stepRelations({ eco, tribes: [a, b] }, world);
    expect(next.eco.pending).toMatchObject({ id: 'peaceOffer', tribe: 2, alsoPeace: [{ tribe: 3, peaceKind: 'white' }] });
    expect(next.tribes.every(({ lastOfferMonth }) => lastOfferMonth === 12)).toBe(true);
  });

  it('offers tribute peace when the player is weaker and waits twelve months for white peace at parity', () => {
    const world = tiny([[1], [0]]);
    const eco = { ...newEconomy(world, [0]), monthsRun: 6 };
    const strong = tribe(world, 2, [1], 250, { relation: 'war', warSince: 0 });
    expect(stepRelations({ eco, tribes: [strong] }, world).eco.pending)
      .toMatchObject({ id: 'peaceOffer', peaceKind: 'tribute' });
    const equal = tribe(world, 2, [1], 90, { relation: 'war', warSince: 0 });
    expect(stepRelations({ eco, tribes: [equal] }, world).eco.pending).toBeNull();
    expect(stepRelations({ eco: { ...eco, monthsRun: 12 }, tribes: [equal] }, world).eco.pending)
      .toMatchObject({ id: 'peaceOffer', peaceKind: 'white' });
  });

  it('demands tribute only in peace and waits for the player’s response', () => {
    const world = tiny([[1], [0]]);
    const eco = { ...newEconomy(world, [0]), monthsRun: 2 };
    const stronger = tribe(world, 2, [1], 180, { attitude: -55 });
    const next = stepRelations({ eco, tribes: [stronger], tick: 60 }, world);
    expect(next.eco.pending).toMatchObject({ id: 'tributeDemand', tribe: 2, month: 2, tick: 60 });
    expect(next.tribes[0]!.relation).not.toBe('war');
    expect(next.tribes[0]!.lastOfferMonth).toBe(2);
    const withPact = stepRelations({ eco, tribes: [{ ...stronger, pactUntil: 3 }] }, world);
    expect(withPact.eco.pending).toBeNull();
  });

  it('ends an AI war on the recorded month even when the tribes are no longer neighbours', () => {
    const world = tiny([[], [], []]);
    const eco = { ...newEconomy(world, [0]), monthsRun: 20 };
    const first = tribe(world, 2, [1], 90, { wars: [3], warEnds: { 3: 21 } });
    const second = tribe(world, 3, [2], 110, { wars: [2], warEnds: { 2: 21 } });
    const tribes = [first, second];
    expect(stepRelations({ eco, tribes }, world).tribes.map(({ wars }) => wars)).toEqual([[3], [2]]);
    expect(stepRelations({ eco: { ...eco, monthsRun: 21 }, tribes }, world).tribes.map(({ wars }) => wars))
      .toEqual([[], []]);
  });

  it('resolves raids between unknown tribes without reporting them to the player', () => {
    const world = tiny([[], [2], [1]]);
    const eco = newEconomy(world, [0]);
    const tribes = [
      tribe(world, 2, [1], 200, { met: false, wars: [3], warEnds: { 3: 36 } }),
      tribe(world, 3, [2], 200, { met: false, wars: [2], warEnds: { 2: 36 } }),
    ];
    let losses = 0;
    for (let monthsRun = 1; monthsRun <= 12; monthsRun++) {
      const next = stepRelations({ eco: { ...eco, monthsRun }, tribes }, world);
      expect(next.eco.events).toEqual([]);
      expect(next.eco.authority).toBe(eco.authority);
      losses += 400 - next.tribes.reduce((sum, tribe) => sum + totalPop(tribe.eco), 0);
    }
    expect(losses).toBeGreaterThan(0);
  });
});
