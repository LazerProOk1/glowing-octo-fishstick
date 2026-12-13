import { restoreArmyOrigins } from '../game/armies';
import { newClock, SPEEDS, type Clock } from '../game/clock';
import type { HistoryState } from '../game/history';
import type { GameSave } from '../game/save';
import { initializeTribeResearch, researchOf } from '../game/tech/integration';
import type { World } from '../sim/world/types';
import { saveVisibility } from './saveControl';
import { restoredSessionHistory } from './sessionHistory';
import type { SteppedDayState } from './sessionStep';
import { restoreTribes } from './tribeSession';

export interface RestoredSession {
  day: SteppedDayState;
  clock: Clock & { history: HistoryState };
}

/** The data-only part of the actual session restore. Legacy defaults never replay paid commands. */
export function restoreSessionState(save: GameSave, world: World): RestoredSession | null {
  const vis = saveVisibility(save, world);
  if (!vis) return null;
  const tribes = restoreTribes(save, world, save.eco.provinces.map(p => p.id));
  if (tribes === null) return null;
  const initialized = tribes.map(t => t.eco.research ? t : initializeTribeResearch(t, world, save.clock.tick));
  const history = save.tribes === null ? restoredSessionHistory(save.clock.tick, tribes)
    : save.history ?? restoredSessionHistory(save.clock.tick, tribes);
  const speed = Math.min(Math.max(save.clock.speed, 0), SPEEDS.length - 1);
  return {
    day: {
      eco: { ...save.eco, research: researchOf(save.eco) }, vis, scouts: save.scouts, settlers: save.settlers,
      tribes: initialized, armies: restoreArmyOrigins(save.armies, save.eco, initialized, world),
      battles: save.battles, stats: save.stats, outcome: save.outcome,
    },
    clock: { ...newClock(), tick: save.clock.tick, speed, history },
  };
}
