import type { BuildingId } from './buildings';
import type { ChoiceId, NeighbourChoiceId } from './choices';
import type { FindId } from './finds';
import type { GoalId } from './goals';
import type { RelationEvent } from './relations';

export type GameEvent =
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
  | { kind: 'choiceMade'; tick: number; choice: ChoiceId; option: number }
  | { kind: 'neighbourChoice'; tick: number; choice: NeighbourChoiceId; option: number; tribe: number; province?: number; people?: number }
  | { kind: 'metTribe'; tick: number; tribe: number }
  | { kind: 'unrestWarning'; tick: number }
  | { kind: 'seceded'; tick: number; tribe: number; province: number }
  | { kind: 'giftGiven'; tick: number; tribe: number; resource: 'food' | 'wood' }
  | { kind: 'tradeDone'; tick: number; tribe: number; give: 'food'; get: 'stone' | 'wood' }
  | RelationEvent;

export const MAX_EVENTS = 50;
