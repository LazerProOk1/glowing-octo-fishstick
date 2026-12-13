import type { BattleReport } from './battles';
import type { BuildingId } from './buildings';
import type { ChoiceId, NeighbourChoiceId } from './choices';
import type { FindId } from './finds';
import type { GoalId } from './goals';
import type { DefeatReason, VictoryReason } from './outcome';
import type { RelationChoiceId, RelationEvent } from './relations';

import type { EraId, TechId } from '../content/technologies';
import type { ResearchMilestoneId } from './tech/state';

export type GameEvent =
  | { kind: 'technologyCompleted'; tick: number; technology: TechId }
  | { kind: 'eraAdvanced'; tick: number; era: EraId; technology: TechId }
  | { kind: 'knownTribeEraAdvanced'; tick: number; tribe: number; era: EraId }
  | { kind: 'researchFocusAvailable'; tick: number; source: ResearchMilestoneId }
  | { kind: 'winterStarts' | 'springStarts'; tick: number }
  | { kind: 'unrestStarts' | 'unrestEnds'; tick: number }
  | { kind: 'famine'; tick: number; deaths: number }
  | { kind: 'disease'; tick: number; province: number; deaths: number }
  | { kind: 'built'; tick: number; province: number; building: BuildingId }
  | { kind: 'townGrew'; tick: number; province: number; tier: 2 | 3 }
  | { kind: 'scoutHired'; tick: number; province: number }
  | { kind: 'scoutArrived'; tick: number; province: number }
  | { kind: 'settled'; tick: number; province: number }
  | { kind: 'settleFailed'; tick: number; province: number }
  | { kind: 'mapExplored'; tick: number }
  | { kind: 'found'; tick: number; province: number; find: FindId }
  | { kind: 'goalDone'; tick: number; goal: GoalId }
  | {
    kind: 'choiceMade'; tick: number; choice: Exclude<ChoiceId, NeighbourChoiceId | RelationChoiceId>;
    option: number; tribe?: number; tribeName?: string;
  }
  | { kind: 'neighbourChoice'; tick: number; choice: NeighbourChoiceId; option: number; tribe: number; province?: number; people?: number }
  | { kind: 'metTribe'; tick: number; tribe: number }
  | { kind: 'tribeRumours'; tick: number; tribe: number; province: number }
  | { kind: 'unrestWarning'; tick: number }
  | { kind: 'relocationStarted'; tick: number; province: number; target: number; people: number }
  | { kind: 'relocationRedirected'; tick: number; province: number; target: number; people: number }
  | { kind: 'relocationArrived'; tick: number; province: number; people: number; deaths: number }
  | { kind: 'relocationLost'; tick: number; province: number; deaths: number }
  | { kind: 'relocationRefuge'; tick: number; province: number; tribe: number; people: number; deaths: number }
  | { kind: 'provinceAbandoned'; tick: number; province: number }
  | { kind: 'provinceReleased'; tick: number; province: number; tribe: number }
  | { kind: 'controlWarning'; tick: number; province: number }
  | { kind: 'seceded'; tick: number; tribe: number; province: number }
  | { kind: 'giftGiven'; tick: number; tribe: number; resource: 'food' | 'wood' }
  | { kind: 'tradeDone'; tick: number; tribe: number; give: 'food'; get: 'stone' | 'wood' }
  | { kind: 'battleStarted'; tick: number; province: number; enemy: number }
  | { kind: 'battleEnded'; tick: number; province: number; enemy: number; report: BattleReport }
  | { kind: 'provinceCaptured'; tick: number; province: number; from: number }
  | { kind: 'provinceLost'; tick: number; province: number; by: number }
  | { kind: 'occupationWarning'; tick: number; province: number; by: number }
  | { kind: 'armyReady'; tick: number; province: number; warriors: number }
  | { kind: 'militaryLost'; tick: number; tribe: number; warriors: number }
  | { kind: 'warriorsReturned'; tick: number; province: number; warriors: number }
  | { kind: 'tribeDestroyed'; tick: number; tribe: number; by: number }
  | { kind: 'victory'; tick: number; reason: VictoryReason }
  | { kind: 'defeat'; tick: number; reason: DefeatReason }
  | RelationEvent;

export const MAX_EVENTS = 50;
