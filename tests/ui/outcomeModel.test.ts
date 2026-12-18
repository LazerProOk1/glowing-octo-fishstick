import { describe, expect, it } from 'vitest';
import type { BattleReport } from '../../src/game/battles';
import type { Economy } from '../../src/game/economy';
import type { GameEvent } from '../../src/game/events';
import { provinceName } from '../../src/game/names';
import type { VictoryProgress } from '../../src/game/outcome';
import { newStats } from '../../src/game/stats';
import { tribeName } from '../../src/game/tribes';
import { chronicleSummary, resultsModel, victoryPathView, yearsText } from '../../src/ui/outcomeModel';

const progress = (patch: Partial<VictoryProgress> = {}): VictoryProgress => ({
  landShare: 125, landTarget: 500, ownLand: 5, totalLand: 40, landmassCore: 0,
  rivalsOnLandmass: 5, rivalsSubdued: 2, ...patch,
});

const battle = (tick: number, lossA: number, lossD: number, winner: number): GameEvent => {
  const report: BattleReport = {
    province: 7, attacker: { owner: 1, start: 100, end: 100 - lossA }, defender: { owner: 2, start: 80, end: 80 - lossD },
    winner, terrain: 'plains', river: false, ratio: 1, reasons: { ours: [], theirs: [] },
  };
  return { kind: 'battleEnded', tick, province: 7, enemy: 2, report };
};

describe('victoryPathView', () => {
  it('shows the land share against the 50 % goal and subdued rivals', () => {
    const view = victoryPathView(progress());
    expect(view.ratio).toBe(0.25);
    expect(view.landValue).toBe('12,5 % из 50 %');
    expect(view.rivalsValue).toBe('2 из 5');
    expect(view.defeat).toContain('20 чел.');
  });

  it('does not fill the bar at 60 % if only 3 of 15 provinces are held', () => {
    const view = victoryPathView(progress({ landShare: 600, ownLand: 3 }));
    expect(view.ratio).toBe(0.2);
    expect(view.landValue).toBe('60 % из 50 %');
    expect(view.provincesValue).toBe('3 / 15');
  });

  it('caps the bar once both conditions are met and handles a landmass without rivals', () => {
    const view = victoryPathView(progress({ landShare: 700, ownLand: 15, rivalsOnLandmass: 0, rivalsSubdued: 0 }));
    expect(view.ratio).toBe(1);
    expect(view.landValue).toBe('70 % из 50 %');
    expect(view.rivalsValue).toBe('нет соседей');
  });

  it.each([
    { rivals: 0, subdued: 0, value: 'нет соседей' },
    { rivals: 1, subdued: 0, value: '0 из 1' },
    { rivals: 1, subdued: 1, value: '1 из 1' },
  ])('explains why conquest cannot win against $rivals original rivals ($subdued subdued)', ({ rivals, subdued, value }) => {
    const view = victoryPathView(progress({ rivalsOnLandmass: rivals, rivalsSubdued: subdued }));
    expect(view.rivalsValue).toBe(value);
    expect(view.rivalsHint).toBe('Победа через покорение недоступна на этом материке: для неё нужно не меньше 2 исходных соперников.');
  });

  it.each([2, 5])('shows how to win through conquest when there are %i original rivals', (rivals) => {
    const view = victoryPathView(progress({ rivalsOnLandmass: rivals, rivalsSubdued: 1 }));
    expect(view.rivalsValue).toBe(`1 из ${rivals}`);
    expect(view.rivalsHint).toContain('Или покорите все племена');
    expect(view.rivalsHint).toContain('получайте дань 24 месяца');
  });

  it('keeps progress below full at 49.9 % even with the required province count', () => {
    expect(victoryPathView(progress({ landShare: 499, ownLand: 15 })).ratio).toBeLessThan(1);
  });
});

describe('yearsText', () => {
  it('uses Russian plural forms', () => {
    expect(yearsText(100)).toBe('меньше чем за год');
    expect(yearsText(365)).toBe('за 1 год');
    expect(yearsText(365 * 3)).toBe('за 3 года');
    expect(yearsText(365 * 37 + 10)).toBe('за 37 лет');
    expect(yearsText(365 * 11)).toBe('за 11 лет');
    expect(yearsText(365 * 21)).toBe('за 21 год');
  });
});

describe('chronicleSummary', () => {
  it('picks the major events oldest first, with the biggest battle by losses', () => {
    const events: GameEvent[] = [
      { kind: 'metTribe', tick: 10, tribe: 3 },
      { kind: 'metTribe', tick: 20, tribe: 4 },
      battle(400, 5, 5, 1),
      { kind: 'warDeclared', tick: 300, tribe: 3, by: 'player' },
      battle(500, 30, 40, 2),
      { kind: 'provinceCaptured', tick: 600, province: 9, from: 3 },
      { kind: 'provinceCaptured', tick: 700, province: 10, from: 3 },
    ];
    const lines = chronicleSummary(events, 's');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain(`Первая встреча с племенем «${tribeName('s', 1)}»`);
    expect(lines[1]).toContain('Первая война');
    expect(lines[2]).toContain(`у «${provinceName('s', 7)}»: пало 70 воинов, мы отступили`);
    expect(lines[3]).toContain(`«${provinceName('s', 9)}»; всего взято 2`);
  });

  it('remembers settlement, shortage, era and treaty in a peaceful chronicle', () => {
    const lines = chronicleSummary([
      { kind: 'settled', tick: 20, province: 1 },
      { kind: 'famine', tick: 350, deaths: 7 },
      { kind: 'eraAdvanced', tick: 450, era: 'bronze', technology: 'S08' },
      { kind: 'tributeStarts', tick: 500, tribe: 2, payer: 'player', food: 3100, until: 36 },
    ], 's');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain(provinceName('s', 1));
    expect(lines[1]).toContain('7');
    expect(lines[2]).toContain('Бронзовый век');
    expect(lines[3]).toContain('Мы обязались платить дань');
  });

  it('keeps at most five lines and says so when nothing happened', () => {
    const many: GameEvent[] = Array.from({ length: 8 }, (_, i) => ({ kind: 'tribeDestroyed', tick: i, tribe: i + 2, by: 1 }));
    expect(chronicleSummary(many, 's')).toHaveLength(5);
    expect(chronicleSummary([], 's')).toEqual(['Летопись молчит: громких событий не было.']);
  });
});

describe('resultsModel', () => {
  it('builds the victory page', () => {
    const eco = { events: [], seed: 's', provinces: [], fallenTribes: [] } as unknown as Economy;
    const stats = { ...newStats({ provinces: [] }, 0), peakPop: 1234, battlesWon: 3, battlesLost: 1, wars: 2 };
    const model = resultsModel({ kind: 'victory', reason: 'subdued' }, {
      eco, tribes: [], stats, progress: progress(), tick: 365 * 5,
    });
    expect(model.victory).toBe(true);
    expect(model.title).toBe('Победа');
    expect(model.years).toBe('за 5 лет');
    expect(model.stats).toHaveLength(6);
    expect(model.stats[2]?.value).toBe('3 / 1');
    expect(model.stats[4]?.value).toBe('2 / 0');
    const defeat = resultsModel({ kind: 'defeat', reason: 'noLand' }, { eco, tribes: [], stats, progress: progress(), tick: 0 });
    expect(defeat.victory).toBe(false);
    expect(defeat.reason).toBe('Племя потеряло последнюю землю.');
    expect(defeat.victoryText).toBeNull();
    expect(defeat.replayIdea).toContain('сдержать расширение');
    expect(model.replayIdea).toContain('половину заселённой земли');
    expect(model.victoryText).toContain('2 из 5');
  });

  it('connects each of the other endings to a different replay decision', () => {
    const eco = { events: [], seed: 's', provinces: [], fallenTribes: [] } as unknown as Economy;
    const ctx = { eco, tribes: [], stats: newStats({ provinces: [] }, 0), progress: progress(), tick: 0 };
    const land = resultsModel({ kind: 'victory', reason: 'land' }, ctx);
    expect(land.replayIdea).toContain('дань');
    expect(land.victoryText).toContain('13');
    const scattered = resultsModel({ kind: 'defeat', reason: 'scattered' }, ctx);
    expect(scattered.replayIdea).toContain('прогноз еды');
    expect(scattered.victoryText).toBeNull();
  });
});

it('only suggests tribute on the same map when the subjugation victory is available', () => {
  const eco = { events: [], seed: 's', provinces: [], fallenTribes: [] } as unknown as Economy;
  const model = resultsModel({ kind: 'victory', reason: 'land' }, {
    eco, tribes: [], stats: newStats({provinces: []}, 0), progress: progress({rivalsOnLandmass: 1}), tick: 0,
  });
  expect(model.replayIdea).toContain('другой карте');
});

it('remembers the win without inviting the player to continue on zero land', () => {
  const eco = { events: [], seed: 's', provinces: [], fallenTribes: [] } as unknown as Economy;
  const ctx = { eco, tribes: [], stats: newStats({provinces: []}, 0), progress: progress({ownLand: 0,
    totalLand: 0, landmassCore: null, landShare: 0, rivalsOnLandmass: 0, rivalsSubdued: 0}), tick: 0 };
  const result = resultsModel({kind: 'victory', reason: 'subdued'}, ctx);
  expect(result).toMatchObject({ victory: true, canContinue: false, victoryText: null });
  expect(result.reason).toContain('по-прежнему выиграна');
  expect(resultsModel({kind: 'victory', reason: 'subdued'}, { ...ctx, progress: progress() }).canContinue).toBe(true);
});
