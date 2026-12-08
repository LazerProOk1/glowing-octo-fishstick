import { totalPop, type Economy } from './economy';
import type { GameEvent } from './events';
import type { Tribe } from './tribes';

export interface GameStats {
  startTick: number;
  peakPop: number;
  peakProvinces: number;
  battlesWon: number;
  battlesLost: number;
  provincesCaptured: number;
  provincesLost: number;
  tribesDestroyed: number;
  tribesMet: number;
  wars: number;
  /** Total tribute food received by the player (in hundredths, same unit as `eco.food`). */
  tributesReceived: number;
  choicesMade: number;
}

export function newStats(eco: Pick<Economy, 'provinces'>, startTick = 0): GameStats {
  return {
    startTick,
    peakPop: eco.provinces.reduce((sum, { pop }) => sum + pop, 0),
    peakProvinces: eco.provinces.length,
    battlesWon: 0,
    battlesLost: 0,
    provincesCaptured: 0,
    provincesLost: 0,
    tribesDestroyed: 0,
    tribesMet: 0,
    wars: 0,
    tributesReceived: 0,
    choicesMade: 0,
  };
}

/** Tribute food paid by tribes to the player during one `stepRelations` call (mirrors `payTribute`). */
export function tributeReceivedFromStep(
  beforeTribes: readonly Tribe[],
  afterTribes: readonly Tribe[],
  month: number,
): number {
  const before = new Map(beforeTribes.map((tribe) => [tribe.id, tribe]));
  let total = 0;
  for (const tribe of afterTribes) {
    const prev = before.get(tribe.id);
    if (!prev) continue;
    const final = prev.tribute;
    const tribute = tribe.tribute ?? (final?.until === month ? final : undefined);
    if (tribute?.payer === 'tribe') {
      total += Math.min(prev.eco.food, tribute.food);
    }
  }
  return total;
}

export interface StatsExtra {
  tributesReceived?: number;
  choicesMade?: number;
}

/** Update stats from events added since `prevEvents`, plus current population/province peaks and optional extras. */
export function updateStats(
  stats: GameStats,
  prevEvents: readonly GameEvent[],
  eco: Economy,
  extra?: StatsExtra,
): GameStats {
  const seen = new Set(prevEvents);
  let {
    peakPop, peakProvinces, battlesWon, battlesLost, provincesCaptured, provincesLost,
    tribesDestroyed, tribesMet, wars, tributesReceived, choicesMade,
  } = stats;
  let changed = false;

  const pop = totalPop(eco);
  if (pop > peakPop) { peakPop = pop; changed = true; }
  if (eco.provinces.length > peakProvinces) { peakProvinces = eco.provinces.length; changed = true; }

  for (const event of eco.events) {
    if (seen.has(event)) continue;
    switch (event.kind) {
      case 'battleEnded':
        if (event.report.winner === 1) battlesWon += 1;
        else battlesLost += 1;
        changed = true;
        break;
      case 'provinceCaptured':
        provincesCaptured += 1;
        changed = true;
        break;
      case 'provinceLost':
        provincesLost += 1;
        changed = true;
        break;
      case 'tribeDestroyed':
        if (event.by === 1) {
          tribesDestroyed += 1;
          changed = true;
        }
        break;
      case 'metTribe':
        tribesMet += 1;
        changed = true;
        break;
      case 'warDeclared':
        wars += 1;
        changed = true;
        break;
      case 'choiceMade':
      case 'neighbourChoice':
        choicesMade += 1;
        changed = true;
        break;
      default:
        break;
    }
  }

  if (extra?.tributesReceived && extra.tributesReceived > 0) {
    tributesReceived += extra.tributesReceived;
    changed = true;
  }
  if (extra?.choicesMade && extra.choicesMade > 0) {
    choicesMade += extra.choicesMade;
    changed = true;
  }

  if (!changed) return stats;
  return {
    startTick: stats.startTick,
    peakPop,
    peakProvinces,
    battlesWon,
    battlesLost,
    provincesCaptured,
    provincesLost,
    tribesDestroyed,
    tribesMet,
    wars,
    tributesReceived,
    choicesMade,
  };
}

const STATS_KEYS = [
  'startTick', 'peakPop', 'peakProvinces', 'battlesWon', 'battlesLost',
  'provincesCaptured', 'provincesLost', 'tribesDestroyed', 'tribesMet',
  'wars', 'tributesReceived', 'choicesMade',
] as const;

export function validStats(v: unknown): v is GameStats {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const obj = v as Record<string, unknown>;
  if (!Object.keys(obj).every((k) => (STATS_KEYS as readonly string[]).includes(k))) return false;
  return STATS_KEYS.every((k) => {
    const n = obj[k];
    return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  });
}
