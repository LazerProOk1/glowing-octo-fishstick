import { describe, expect, it } from 'vitest';
import { BASE_BIOMES } from '../../src/content/packs/base/biomes';
import type { Army } from '../../src/game/armies';
import { newEconomy } from '../../src/game/economy';
import type { GameEvent } from '../../src/game/events';
import { tributeOutlook, WAR_COST, type RelationChoiceId } from '../../src/game/relations';
import type { Tribe } from '../../src/game/tribes';
import { defaultParams } from '../../src/sim/world/params';
import type { Province, World } from '../../src/sim/world/types';
import { choiceModel } from '../../src/ui/choiceModal';
import { eventRow, newToasts } from '../../src/ui/eventFeed';
import { logEntries } from '../../src/ui/logModel';
import { performChoice, performTribute } from '../../src/ui/tribeSession';

const seed = 'relation-session';
const tick = 900;
const provinces: Province[] = [[1], [0, 2], [1]].map((neighbors, id) => ({
  id, neighbors, biome: 'plains', isLand: true, water: null, center: { x: id, y: 0 },
  cellCount: 320, coastal: false, lakeside: false,
}));
const world = { params: defaultParams(seed), biomes: BASE_BIOMES, provinces } as World;

function makeTribe(id: number, name: string): Tribe {
  const eco = newEconomy(world, [id - 1]);
  eco.provinces[0]!.pop = 200;
  return {
    id, name, colour: 0, eco, settlers: [], kin: false, parent: null, attitude: 25, met: true, lastGiftMonth: -99,
  };
}

function setup(id: RelationChoiceId) {
  const neighbour = makeTribe(2, 'Камыши');
  const eco = { ...newEconomy(world, [0]), monthsRun: 36 };
  eco.provinces[0]!.pop = 30;
  const pending = id === 'peaceOffer'
    ? { id, tick, tribe: neighbour.id, province: null, peaceKind: 'tribute' as const }
    : { id, tick, tribe: neighbour.id, province: null };
  const tribes = [id === 'peaceOffer' ? { ...neighbour, relation: 'war' as const, warSince: 30 } : neighbour];
  return { eco: { ...eco, pending }, pending, tribes };
}

describe('relation choices in the session', () => {
  it('only commits a provoked war with sufficient authority', () => {
    const tribes = [makeTribe(2, 'Камыши')];
    const eco = { ...newEconomy(world, [0]), authority: WAR_COST };
    const month = Array.from({ length: 12 }, (_, i) => i).find((monthsRun) =>
      tributeOutlook({ eco: { ...eco, monthsRun }, tribes }, 2) === 'refuse');
    if (month === undefined) throw new Error('Expected a month with retaliation');
    const state = { ...eco, monthsRun: month };
    expect(performTribute({ ...state, authority: WAR_COST - 1 }, tribes, world, tick, 2)).toBeNull();
    expect(performTribute(state, tribes, world, tick, 2)).toMatchObject({
      eco: { authority: 0, events: [{ kind: 'tributeRefused' }, { kind: 'warDeclared', by: 'tribe' }] },
      tribes: [{ relation: 'war' }],
    });
  });

  it('accepts tribute peace and commits the truce, payment terms and events together', () => {
    const { eco, tribes } = setup('peaceOffer');

    expect(performChoice(eco, tribes, world, tick, 0)).toMatchObject({
      eco: { pending: null, food: eco.food, events: [
        { kind: 'peaceMade', tick, tribe: 2, peaceKind: 'tribute' },
        { kind: 'tributeStarts', tick, tribe: 2, payer: 'player', food: 100, until: 72 },
      ] },
      tribes: [{ relation: 'truce', truceUntil: 60, tribute: { payer: 'player', food: 100, until: 72 } }],
    });
  });

  it('refuses peace without ending the war or creating a payment', () => {
    const { eco, tribes } = setup('peaceOffer');

    expect(performChoice(eco, tribes, world, tick, 1)).toEqual({ eco: { ...eco, pending: null }, tribes });
  });

  it('accepts a tribute demand without an immediate payment, but refusing it starts an incoming war', () => {
    const { eco, tribes } = setup('tributeDemand');

    expect(performChoice(eco, tribes, world, tick, 0)).toMatchObject({
      eco: { pending: null, food: eco.food, events: [{ kind: 'tributeStarts', tick, tribe: 2, payer: 'player', until: 60 }] },
      tribes: [{ tribute: { payer: 'player', until: 60 } }],
    });
    expect(performChoice(eco, tribes, world, tick, 1)).toMatchObject({
      eco: { pending: null, authority: eco.authority, events: [{ kind: 'warDeclared', tick, tribe: 2, by: 'tribe' }] },
      tribes: [{ relation: 'war', warSince: 36 }],
    });
  });

  it('previews the actual tribute payer when gathering warriors change negotiation strength', () => {
    const { eco, pending, tribes } = setup('peaceOffer');
    const armies: Army[] = [{
      id: 1, owner: 1, province: 0, warriors: 40, startWarriors: 40, gatherDays: 2,
      task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0,
    }];
    const result = performChoice(eco, tribes, world, tick, 0, undefined, armies);
    expect(result?.tribes[0]?.tribute?.payer).toBe('tribe');
    const model = choiceModel(eco, pending, world, tick, tribes, 40, armies);
    expect(model.options[0]?.effects[1]?.tone).toBe('positive');
  });

  it('previews the named peace offer, exact terms and refusal without mutating the session', () => {
    const { eco, pending, tribes } = setup('peaceOffer');
    const before = structuredClone({ eco, tribes });

    const model = choiceModel(eco, pending, world, tick, tribes);

    expect(model.text).toBe('Племя «Камыши» предлагает прекратить войну на условиях дани.');
    expect(model.options).toMatchObject([
      { enabled: true, effects: [
        { text: 'Перемирие на 24 мес.', tone: 'positive' },
        { text: 'Платим 1 еды в месяц · 36 мес.', tone: 'negative' },
      ] },
      { enabled: true, effects: [{ text: 'Война продолжится', tone: 'negative' }] },
    ]);
    expect({ eco, tribes }).toEqual(before);
  });
});

describe('relation events in the interface', () => {
  const tribes = [makeTribe(2, 'Камыши'), makeTribe(3, 'Горцы')];
  const incoming: GameEvent = { kind: 'raid', by: 'tribe', tick, tribe: 2, raids: 2, people: 3, food: 1250 };
  const outgoing: GameEvent = { ...incoming, by: 'player', tick: tick + 1 };
  const incomingWar: GameEvent = { kind: 'warDeclared', by: 'tribe', tick: tick - 2, tribe: 2 };
  const outgoingWar: GameEvent = { kind: 'warDeclared', by: 'player', tick: tick - 1, tribe: 3 };
  const tribeWar: GameEvent = { kind: 'tribeWar', tick: tick + 2, tribe: 2, other: 3, atWar: true };
  const tribePeace: GameEvent = { ...tribeWar, tick: tick + 3, atWar: false };
  const events = [incomingWar, outgoingWar, incoming, outgoing, tribeWar, tribePeace];
  const row = (event: GameEvent) => eventRow(event, seed, tribes);

  it('distinguishes incoming and outgoing raids', () => {
    expect(row(incoming)).toMatchObject({ tone: 'warning',
      text: 'Набеги племени «Камыши»: 2 · убито или уведено: 3 чел. · потеряно 13 еды',
    });
    expect(row(outgoing)).toMatchObject({ tone: 'neutral',
      text: 'Наши набеги на «Камыши»: 2 · у противника убито или взято в плен: 3 чел. · потеряно 13 еды',
    });
  });

  it('distinguishes who declares war and names both sides in AI war and peace', () => {
    expect(row(incomingWar)).toMatchObject({ tone: 'warning', text: 'Племя «Камыши» объявило нам войну' });
    expect(row(outgoingWar)).toMatchObject({ tone: 'warning', text: 'Мы объявили войну племени «Горцы»' });
    expect(row(tribeWar)).toMatchObject({ tone: 'warning', text: 'Племя «Камыши» объявило войну племени «Горцы»' });
    expect(row(tribePeace)).toMatchObject({ tone: 'neutral', text: 'Племена «Камыши» и «Горцы» заключили мир' });
  });

  it('only shows a toast for a new incoming raid', () => {
    expect(newToasts([], events)).toEqual([incoming]);
    expect(newToasts([incoming], events)).toEqual([]);
  });

  it('keeps both raids and AI conflicts in the tribe journal, but only incoming raids under key events', () => {
    const allRows = [tribePeace, tribeWar, outgoing, incoming, outgoingWar, incomingWar].map(row);
    expect(logEntries(events, seed, 'all', tribes)).toEqual(allRows);
    expect(logEntries(events, seed, 'tribe', tribes)).toEqual(allRows);
    expect(logEntries(events, seed, 'key', tribes)).toEqual([row(incoming)]);
    expect(logEntries(events, seed, 'nature', tribes)).toEqual([]);
  });
});

describe('merged peace offers', () => {
  it('lets the player pick peace with the second tribe only', () => {
    const { eco, tribes } = setup('peaceOffer');
    const other = { ...makeTribe(3, 'Тростники'), relation: 'war' as const, warSince: 30 };
    const merged = { ...eco, pending: { ...eco.pending!, peaceKind: 'white' as const, alsoPeace: [{ tribe: 3, peaceKind: 'white' as const }] } };
    const result = performChoice(merged, [...tribes, other], world, tick, 2)!;
    expect(result.eco.pending).toBeNull();
    expect(result.tribes.map(({ relation }) => relation)).toEqual(['war', 'truce']);
    expect(performChoice(merged, [...tribes, other], world, tick, 3)).toBeNull();
  });
});
