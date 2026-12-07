import type { BuildingId } from './buildings';

export type GameEvent =
  | { kind: 'winterStarts' | 'springStarts'; tick: number }
  | { kind: 'famine'; tick: number; deaths: number }
  | { kind: 'disease'; tick: number; province: number; deaths: number }
  | { kind: 'built'; tick: number; province: number; building: BuildingId }
  | { kind: 'townGrew'; tick: number; province: number; tier: 2 | 3 };

export const MAX_EVENTS = 50;
