import type { GameEvent } from '../game/events';
import type { BattleEndedEvent } from './armyControl';

function isPlayerBattle(event: GameEvent): event is BattleEndedEvent {
  return event.kind === 'battleEnded'
    && (event.report.attacker.owner === 1 || event.report.defender.owner === 1);
}

/** Player battles among `events` that were not in `previous` (events keep their identity). */
export function newPlayerBattles(
  previous: readonly GameEvent[], events: readonly GameEvent[],
): BattleEndedEvent[] {
  const seen = new Set(previous);
  return events.filter(isPlayerBattle).filter((event) => !seen.has(event));
}

/**
 * The battle to show unasked: the latest lost one, or the very first battle of the game.
 * A won battle after that stays in the journal and toast feed.
 */
export function battleToAutoOpen(
  battles: readonly BattleEndedEvent[], seenBattle: boolean,
): BattleEndedEvent | null {
  if (battles.length === 0) return null;
  const lost = battles.filter((event) => event.report.winner !== 1);
  if (lost.length > 0) return lost[lost.length - 1]!;
  return seenBattle ? null : battles[0]!;
}

/** Per-game state: opens the battle report for the first battle and for every loss. */
export class BattleAuto {
  private seenBattle = false;

  reset(): void {
    this.seenBattle = false;
  }

  /** A loaded save already has history: its earlier battles are not "the first battle". */
  markSeen(events: readonly GameEvent[]): void {
    this.seenBattle = events.some((event) => isPlayerBattle(event));
  }

  update(
    previous: readonly GameEvent[], events: readonly GameEvent[], open: (event: BattleEndedEvent) => void,
  ): void {
    if (events === previous) return;
    const battles = newPlayerBattles(previous, events);
    const next = battleToAutoOpen(battles, this.seenBattle);
    if (battles.length > 0) this.seenBattle = true;
    if (next) open(next);
  }
}
