import type { Economy } from '../game/economy';
import { findPath } from '../game/scouts';
import { canSendSettlers, settleTargetError, settlerDays, type SettleError, type Settlers } from '../game/settlers';
import { t } from '../i18n/ru';
import type { ScoutPath, ScoutToken } from '../render/scoutLayer';
import type { World } from '../sim/world/types';
import { provinceCenter, scoutLift, scoutPosition } from './scoutControl';

interface SettleRoute { points: ScoutPath['points']; days: number }
export type SettleTarget = SettleRoute | { error: SettleError };

export function settleHint(home: number | null): string | null {
  return home === null ? null : t('settle.hint');
}

export function settleTooltip(target: SettleTarget | null): string | null {
  if (!target) return null;
  return 'error' in target ? t(`settle.${target.error}`) : t('settle.days').replace('{n}', String(target.days));
}

/** Recheck changing eligibility without recomputing the land route for the same hover. */
export class SettlePreview {
  private cached: { world: World; home: number; to: number; route: SettleTarget } | null = null;

  target(world: World, eco: Economy, vis: Uint8Array, group: Settlers | null, home: number, to: number): SettleTarget {
    const error = canSendSettlers(eco, group, home) ?? settleTargetError(eco, world, vis, to);
    if (error !== null) return { error };
    const { cached } = this;
    if (cached?.world === world && cached.home === home && cached.to === to) return cached.route;
    const path = findPath(world, home, to);
    const route: SettleTarget = path === null ? { error: 'unreachable' } : {
      points: [home, ...path].map((id) => provinceCenter(world, id)),
      days: path.reduce((days, id) => days + settlerDays(world, id), 0),
    };
    this.cached = { world, home, to, route };
    return route;
  }

  clear(): void {
    this.cached = null;
  }
}

export function settlerMarker(world: World, eco: Economy, group: Settlers, fraction: number): {
  token: ScoutToken; path: ScoutPath | null;
} {
  const position = scoutPosition(world, group, fraction, settlerDays);
  return {
    token: { id: -1, kind: 'settlers', ...position, lift: scoutLift(world, eco, group, fraction, settlerDays), selected: false },
    path: group.next === null ? null : {
      points: [position, ...[group.next, ...group.path].map((id) => provinceCenter(world, id))], preview: false,
    },
  };
}
