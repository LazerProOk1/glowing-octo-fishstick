import { SPEEDS, type Clock } from '../game/clock';
import type { Economy } from '../game/economy';
import {
  MAX_SCOUTS, SCOUT_FOOD, SCOUT_POP, findPath, hireScout, setScoutAuto, travelDays, type HireError, type Scout, type Scouts,
} from '../game/scouts';
import { isVisible } from '../game/visibility';
import { t } from '../i18n/ru';
import type { ScoutPath, ScoutToken } from '../render/scoutLayer';
import type { World } from '../sim/world/types';

interface Point { x: number; y: number }
type Walker = Pick<Scout, 'province' | 'next' | 'progress'>;

export function scoutOrderHint(auto = false): string {
  return t('scout.manualHint') + (auto ? ` ${t('scout.manualAutoHint')}` : '');
}

export function dayFraction(clock: Clock): number {
  const speed = SPEEDS[clock.speed] ?? SPEEDS[2];
  return Math.min(1, clock.carryMs * speed / 1000);
}

/** Applies a speed/pause change, keeping the in-day fraction when the speed changes. */
export function changeClock(clock: Clock, f: (c: Clock) => Clock): Clock {
  const next = f(clock);
  const speed = SPEEDS[next.speed] ?? SPEEDS[2];
  return clock.speed === next.speed ? next : { ...next, carryMs: dayFraction(clock) * 1000 / speed };
}

/** Hires a scout that explores on its own, or null when hiring is not possible. */
export function hireAutoScout(eco: Economy, scouts: Scouts, province: number, tick: number): { eco: Economy; scouts: Scouts } | null {
  const result = hireScout(eco, scouts, province, tick);
  if (typeof result === 'string') return null;
  return { eco: result.eco, scouts: setScoutAuto(result.scouts, result.scouts.nextId - 1, true) };
}

export function provinceCenter(world: World, id: number): Point {
  const { x, y } = world.provinces[id]!.center;
  return { x: x + 0.5, y: y + 0.5 };
}

export function scoutPosition(world: World, walker: Walker, fraction: number, days = travelDays): Point {
  const from = provinceCenter(world, walker.province);
  if (walker.next === null) return from;
  const to = provinceCenter(world, walker.next);
  const t = (walker.progress + fraction) / days(world, walker.next);
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

/** How far a token steps aside from towns: 1 in an own province, blended while walking in or out. */
export function scoutLift(world: World, eco: Economy, walker: Walker, fraction: number, days = travelDays): number {
  const own = (id: number): number => (eco.provinces.some((p) => p.id === id) ? 1 : 0);
  if (walker.next === null) return own(walker.province);
  const t = Math.min(1, (walker.progress + fraction) / days(world, walker.next));
  return own(walker.province) * (1 - t) + own(walker.next) * t;
}

/** Matches the hire checks without allocating a scout, economy or event just to render a button. */
export function scoutHireError(eco: Economy, scouts: Scouts, province: number): HireError | null {
  const owned = eco.provinces.find(({ id }) => id === province);
  if (!owned) return 'notOwn';
  if (eco.food < SCOUT_FOOD) return 'noFood';
  if (owned.pop - SCOUT_POP < 2) return 'noPeople';
  if (scouts.list.length >= MAX_SCOUTS) return 'limit';
  return null;
}

/** The line's origin moves each frame; the route also depends on the known map. */
export class ScoutPreview {
  private cached: { world: World; from: number; to: number; vis: Uint8Array; points: Point[] | null } | null = null;

  route(world: World, from: number, to: number, vis: Uint8Array): Point[] | null {
    const { cached } = this;
    if (cached?.world === world && cached.from === from && cached.to === to && cached.vis === vis) return cached.points;
    const route = findPath(world, from, to, vis);
    const points = route?.map((id) => provinceCenter(world, id)) ?? null;
    this.cached = { world, from, to, vis, points };
    return points;
  }

  clear(): void {
    this.cached = null;
  }
}

/** Map tokens of all scouts; their routes (and the preview of the selected one) are pushed to `paths`. */
export function scoutTokens(
  world: World,
  eco: Economy | null,
  scouts: Scouts,
  { fraction, selected, hovered, vis }: { fraction: number; selected: number | null; hovered: number | null; vis: Uint8Array | null },
  preview: ScoutPreview,
  paths: ScoutPath[],
): ScoutToken[] {
  return scouts.list.map((scout) => {
    const position = scoutPosition(world, scout, fraction);
    const isSelected = selected === scout.id;
    if (scout.next !== null && vis) {
      const points = [position];
      for (const id of [scout.next, ...scout.path]) {
        if (!isVisible(vis, id)) break;
        points.push(provinceCenter(world, id));
      }
      if (points.length > 1) paths.push({ points, preview: false });
    }
    if (isSelected && hovered !== null && vis) {
      const route = preview.route(world, scout.province, hovered, vis);
      if (route?.length) paths.push({ points: [position, ...route], preview: true });
    }
    const lift = eco ? scoutLift(world, eco, scout, fraction) : 0;
    return { id: scout.id, ...position, selected: isSelected, lift };
  });
}
