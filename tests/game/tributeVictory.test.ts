import { describe, expect, it } from 'vitest';
import type { Army } from '../../src/game/armies';
import { newEconomy } from '../../src/game/economy';
import { gameOutcome, victoryProgress } from '../../src/game/outcome';
import { stepRelations } from '../../src/game/raids';
import { offerPeace, resolveRelationChoice } from '../../src/game/relations';
import { stepSecession } from '../../src/game/secession';
import { parseGame, serializeGame } from '../../src/game/save';
import { newScouts } from '../../src/game/scouts';
import { startVisibility } from '../../src/game/visibility';
import { choiceModel } from '../../src/ui/choiceModal';
import { tribeWindowModel } from '../../src/ui/tribeWindowModel';
import type { Tribe } from '../../src/game/tribes';
import type { World } from '../../src/sim/world/types';
import { line } from './saveFixtures';

function tribe(world: World, id: number, province: number, pop: number): Tribe {
  const eco = newEconomy(world, [province]);
  eco.provinces[0]!.pop = pop;
  return { id, name: 'Rival ' + id, colour: id - 2, eco, settlers: [], kin: false,
    parent: null, attitude: -30, met: true, lastGiftMonth: -99 };
}

describe('victory cannot be manufactured by releasing settlements', () => {
  it('ignores actual seceded tribes both when independent and when paying or destroyed', () => {
    const world = line(8);
    const eco = { ...newEconomy(world, [0, 1, 2]), monthsRun: 30 };
    eco.provinces[0]!.pop = 300;
    for (const p of eco.provinces.slice(1)) {
      p.control = 10;
      p.lowControlMonths = 3;
    }
    const original = tribe(world, 2, 5, 100);
    const split = stepSecession(eco, [original], world, 900);
    const children = split.tribes.filter(t => t.parent === 1);
    expect(children).toHaveLength(2);
    expect(victoryProgress({ ...split, world })).toMatchObject({ rivalsOnLandmass: 1, rivalsSubdued: 0 });
    const paid = children.map(t => ({ ...t, tributeMonths: 24,
      tribute: { payer: 'tribe' as const, food: 100, until: 60 } }));
    const fallen = { ...split.eco, fallenTribes: [{ id: original.id, name: original.name, origin: 5 }] };
    const state = { eco: fallen, tribes: paid, world };
    expect(victoryProgress(state)).toMatchObject({ rivalsOnLandmass: 1, rivalsSubdued: 1 });
    expect(gameOutcome(state)).toBeNull();
    const destroyed = { ...fallen, fallenTribes: [...fallen.fallenTribes,
      ...children.map(t => ({ id: t.id, name: t.name, origin: t.origin! }))] };
    expect(victoryProgress({ eco: destroyed, tribes: [], world })).toMatchObject({ rivalsOnLandmass: 1, rivalsSubdued: 1 });
    expect(gameOutcome({ eco: destroyed, tribes: [], world })).toBeNull();
  });

  it('keeps original rivals after marriage and does not let later splinters block a legitimate victory', () => {
    const world = line(8);
    const eco = newEconomy(world, [0]);
    const paid = { ...tribe(world, 2, 4, 100), kin: true, tributeMonths: 24 };
    const other = { ...tribe(world, 3, 5, 100), tributeMonths: 24 };
    const child = { ...tribe(world, 4, 6, 30), name: null, origin: 6, kin: true, parent: 3 };
    const state = { eco, tribes: [paid, other, child], world };
    expect(victoryProgress(state)).toMatchObject({ rivalsOnLandmass: 2, rivalsSubdued: 2 });
    expect(gameOutcome(state)).toEqual({ kind: 'victory', reason: 'subdued' });
    expect(victoryProgress({ ...state, tribes: [paid, { ...other, tributeMonths: 23 }, child] }).rivalsSubdued).toBe(1);
  });
});

function demandSetup() {
  const world = line(3);
  const eco = { ...newEconomy(world, [0]), monthsRun: 30, season: 'summer' as const };
  eco.provinces[0]!.pop = 300;
  const enemy = tribe(world, 2, 1, 600);
  const offered = stepRelations({ eco, tribes: [enemy], tick: 900 }, world);
  expect(offered.eco.pending?.id).toBe('tributeDemand');
  const state = { ...offered, world, tick: 900 };
  const accepted = resolveRelationChoice(state, 'tributeDemand', 2, 0);
  const refused = resolveRelationChoice(state, 'tributeDemand', 2, 1);
  expect(accepted.tribes[0]?.tribute?.payer).toBe('player');
  expect(refused.tribes[0]?.relation).toBe('war');
  return { state, refused, price: accepted.tribes[0]!.tribute!.food, world };
}

describe('refusing tribute is not a cheap peace shortcut', () => {
  it('does not reduce a stronger enemy’s demand by waiting for a winter peace offer', () => {
    const { refused, price, world } = demandSetup();
    expect(price).toBeGreaterThan(100);
    const later = { ...refused, tick: 1080, eco: { ...refused.eco, monthsRun: 36, season: 'winter' as const } };
    const proposed = offerPeace(later, 2, 'tribute');
    if (typeof proposed === 'string') throw new Error(proposed);
    expect(proposed.tribes[0]?.tribute?.food).toBeGreaterThanOrEqual(price);
    const incoming = stepRelations(later, world);
    expect(incoming.eco.pending).toMatchObject({ id: 'peaceOffer', peaceKind: 'tribute', tribe: 2 });
    const agreed = resolveRelationChoice({ ...incoming, world, tick: 1080 }, 'peaceOffer', 2, 0);
    expect(agreed.tribes[0]?.tribute?.food).toBeGreaterThanOrEqual(price);
    expect(agreed.tribes[0]?.tribute?.until).toBe(72);
    expect(agreed.tribes[0]?.refusedTributeFood).toBeUndefined();
    const modal = choiceModel(incoming.eco, incoming.eco.pending!, world, 1080, incoming.tribes);
    expect(modal.options[0]?.effect).toContain('Платим ' + price / 100 + ' еды в месяц · 36 мес.');
    expect(tribeWindowModel(later.eco, later.tribes[0]!, world).peaceTribute.note)
      .toBe('После отказа от дани требуют не меньше ' + price / 100 + ' еды в месяц на 36 мес.');
    expect(offerPeace({ ...later, eco: { ...later.eco, monthsRun: 42 } }, 2, 'white')).toBe('refused');
  });

  it('preserves the demand across a save and restores ordinary peace when the player becomes stronger', () => {
    const { refused, price, world } = demandSetup();
    expect(refused.tribes[0]?.refusedTributeFood).toBe(price);
    const snapshot = { worldKey: '#seed=1', clock: { tick: 900, speed: 0 as const }, eco: refused.eco,
      vis: startVisibility(world, [0]), scouts: newScouts(), settlers: [], tribes: refused.tribes };
    const saved = parseGame(serializeGame(snapshot));
    expect(saved?.tribes?.[0]?.refusedTributeFood).toBe(price);
    if (!saved?.tribes) throw new Error('save');
    const later = { eco: { ...saved.eco, monthsRun: 36, season: 'winter' as const }, tribes: saved.tribes, world };
    const peace = offerPeace(later, 2, 'tribute');
    if (typeof peace === 'string') throw new Error(peace);
    expect(peace.tribes[0]?.tribute?.food).toBe(price);
    expect(peace.tribes[0]?.refusedTributeFood).toBeUndefined();

    const playerWins = { ...later, eco: { ...later.eco, provinces: later.eco.provinces.map(p => ({ ...p, pop: 1200 })) } };
    const white = offerPeace(playerWins, 2, 'white');
    if (typeof white === 'string') throw new Error(white);
    expect(white.tribes[0]?.relation).toBe('truce');
    expect(white.tribes[0]?.refusedTributeFood).toBeUndefined();

    const ordinary = { ...refused.tribes[0]! };
    delete ordinary.refusedTributeFood;
    const legacy = parseGame(serializeGame({ ...snapshot, tribes: [ordinary] }));
    expect(legacy?.tribes?.[0]?.refusedTributeFood).toBeUndefined();
    for (const invalid of [-100, 0, 101, 100.5]) {
      expect(parseGame(serializeGame({ ...snapshot, tribes: [{ ...refused.tribes[0]!, refusedTributeFood: invalid }] }))).toBeNull();
    }
    expect(parseGame(serializeGame({ ...snapshot, tribes: [{ ...refused.tribes[0]!, relation: 'peace' }] }))).toBeNull();
  });

  it('puts pressure on an undefended border even if the demanding tribe has a home guard', () => {
    const { refused, world } = demandSetup();
    const guard: Army = { id: 1, owner: 2, province: 1, warriors: 20, startWarriors: 20,
      task: 'defend', target: null, path: [], daysLeft: 0, battle: null, occupyDays: 0 };
    const later = { ...refused, eco: { ...refused.eco, monthsRun: 31 }, tick: 930, armies: [guard] };
    const next = stepRelations(later, world);
    expect(next.eco.events).toContainEqual(expect.objectContaining({ kind: 'raid', tribe: 2, by: 'tribe' }));
    expect(next.eco.food).toBeLessThan(later.eco.food);
    expect(stepRelations(later, world)).toEqual(next);
    const defense = { ...guard, id: 2, owner: 1, province: 0, warriors: 5, startWarriors: 5 };
    const defended = stepRelations({ ...later, armies: [guard, defense] }, world);
    expect(defended.eco.events.filter(e => e.kind === 'raid' && e.by === 'tribe')).toEqual([]);
  });

  it('does not issue empty threats from far away, from a weaker tribe or during recovery', () => {
    const world = line(3);
    const eco = { ...newEconomy(world, [0]), monthsRun: 30 };
    for (const enemy of [tribe(world, 2, 2, 600), tribe(world, 2, 1, 20)]) {
      expect(stepRelations({ eco, tribes: [enemy] }, world).eco.pending).toBeNull();
    }
    const recovering = tribe(world, 2, 1, 600);
    recovering.eco.famineStreak = 1;
    expect(stepRelations({ eco, tribes: [recovering] }, world).eco.pending).toBeNull();
    const { state } = demandSetup();
    const weakened = { ...state, tribes: [tribe(state.world, 2, 1, 20)] };
    for (const index of [0, 1]) {
      const resolved = resolveRelationChoice(weakened, 'tributeDemand', 2, index);
      expect(resolved.eco.pending).toBeNull();
      expect(resolved.tribes[0]?.relation).not.toBe('war');
      expect(resolved.tribes[0]?.tribute).toBeUndefined();
    }
  });
});
