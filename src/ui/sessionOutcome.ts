import type { Economy } from '../game/economy';
import type { HistoryState } from '../game/history';
import { victoryProgress, type GameOutcome } from '../game/outcome';
import { newStats, type GameStats } from '../game/stats';
import type { Tribe } from '../game/tribes';
import type { World } from '../sim/world/types';
import { endedVictoryContinuation, resultsModel } from './outcomeModel';
import { ResultsScreen } from './resultsScreen';

export interface OutcomeContext {
  eco: Economy;
  tribes: readonly Tribe[];
  world: World;
  tick: number;
  history?: HistoryState;
}

export interface OutcomeHandlers {
  context(): OutcomeContext | null;
  /** The results page opened: stop the clock. */
  pause(): void;
  /** «Продолжить» after a victory. */
  resume(): void;
  /** «Новая игра»: clear the save and start again. */
  newGame(): void;
}

/** Holds the game's stats and decided outcome; opens the results page once, when the outcome is first decided. */
export class SessionOutcome {
  stats: GameStats | null = null;
  outcome: GameOutcome | null = null;
  private readonly screen: ResultsScreen;

  constructor(parent: HTMLElement, private readonly handlers: OutcomeHandlers) {
    this.screen = new ResultsScreen(parent, { onContinue: handlers.resume, onNewGame: handlers.newGame });
    if (import.meta.env.DEV) {
      Object.assign(window, {
        __debugOutcome: (kind: 'victory' | 'defeat' = 'victory'): boolean => this.show(
          kind === 'victory' ? { kind, reason: 'land' } : { kind: 'defeat', reason: 'noLand' },
        ),
      });
    }
  }

  get isOpen(): boolean {
    return this.screen.isOpen;
  }

  /** Reset the page before mounting a fresh or restored map. */
  begin(eco: Economy, tick: number, saved?: { stats?: GameStats; outcome?: GameOutcome | null }): void {
    this.stats = saved?.stats ?? newStats(eco, tick);
    this.outcome = saved?.outcome ?? null;
    this.screen.close();
  }

  /** Only a playable victory can resume. Do not recalculate or revoke an earned result. */
  showFinishedCampaign(): void {
    const homeCount = this.handlers.context()?.eco.provinces.length;
    if (this.outcome && (this.outcome.kind === 'defeat'
      || (homeCount !== undefined && endedVictoryContinuation(this.outcome, homeCount)))) this.show(this.outcome);
  }

  /** Takes the stepped state; opens the page when the outcome has just been decided. */
  update(stats: GameStats, outcome: GameOutcome | null): void {
    const decided = this.outcome === null && outcome !== null;
    this.stats = stats;
    this.outcome = outcome;
    if (decided) this.show(outcome);
  }

  /** Stats and outcome for stepping and saving. */
  state(): { stats?: GameStats; outcome: GameOutcome | null } {
    return this.stats ? { stats: this.stats, outcome: this.outcome } : { outcome: this.outcome };
  }

  reset(): void {
    this.stats = null;
    this.outcome = null;
    this.screen.close();
  }

  private show(outcome: GameOutcome): boolean {
    const ctx = this.handlers.context();
    if (!ctx || !this.stats) return false;
    const { eco, tribes, world, tick, history } = ctx;
    const progress = victoryProgress({ eco, tribes, world });
    this.screen.open(resultsModel(outcome, { eco, tribes, stats: this.stats, progress, tick, history }));
    this.handlers.pause();
    return true;
  }
}
