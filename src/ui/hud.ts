import { dateOfTick } from '../game/calendar';
import type { Economy } from '../game/economy';
import type { Scouts } from '../game/scouts';
import type { Tribe } from '../game/tribes';
import { formatDate, t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import type { BattleEndedEvent } from './armyControl';
import { EventFeed } from './eventFeed';
import { GoalTracker } from './goalTracker';
import { ResourceBar } from './resourceBar';

/** Game days between reminders about scouts standing without orders (about three months). */
export const IDLE_REMIND_DAYS = 91;

/** True for a province of the tribe or one bordering it: finds there are worth a toast. */
export function nearOwnLand(eco: Economy, world: World): (province: number) => boolean {
  const own = new Set(eco.provinces.map(({ id }) => id));
  return (province) => own.has(province) || (world.provinces[province]?.neighbors ?? []).some((id) => own.has(id));
}

/** Scouts that stand without orders and were not announced yet; `announced` is updated in place. */
export function newIdleScouts(scouts: Scouts, announced: Set<number>): number[] {
  const idle = scouts.list.filter(({ auto, next }) => !auto && next === null).map(({ id }) => id);
  for (const id of announced) if (!idle.includes(id)) announced.delete(id);
  const fresh = idle.filter((id) => !announced.has(id));
  for (const id of fresh) announced.add(id);
  return fresh;
}

/** Whether to toast about idle scouts now, and the next reminder tick (null while none is idle). */
export function idleReminder(anyIdle: boolean, tick: number, remindAt: number | null): { show: boolean; remindAt: number | null } {
  if (!anyIdle) return { show: false, remindAt: null };
  if (remindAt !== null && tick < remindAt) return { show: false, remindAt };
  return { show: true, remindAt: tick + IDLE_REMIND_DAYS };
}

/** The always-on top-left of the screen: stocks, the goals strip and the toasts. */
export class Hud {
  private readonly resources: ResourceBar;
  private readonly tracker: GoalTracker;
  private readonly feed: EventFeed;
  private readonly idle = new Set<number>();
  /** Tick before which no idle-scout toast is shown again; null while no scout is idle. */
  private remindAt: number | null = null;

  constructor(parent: HTMLElement, onGoals: () => void, onBattle?: (event: BattleEndedEvent) => void) {
    this.resources = new ResourceBar(parent);
    this.tracker = new GoalTracker(parent, onGoals);
    this.feed = new EventFeed(parent, onBattle);
  }

  /** What the left column must stay below. */
  get bars(): HTMLElement[] {
    return [this.resources.element, this.tracker.element];
  }

  setVisible(on: boolean): void {
    this.resources.setVisible(on);
    this.tracker.setVisible(on);
  }

  update(eco: Economy, world: World, tick: number, tribes?: readonly Tribe[]): void {
    this.resources.update(eco, world, tick);
    this.tracker.update(eco, world);
    this.feed.update(eco.events, eco.seed, nearOwnLand(eco, world), tribes);
  }

  /** A toast when a scout is left without orders, repeated every ~3 months while any stays idle. */
  watchScouts(scouts: Scouts, tick: number): void {
    newIdleScouts(scouts, this.idle);
    const { show, remindAt } = idleReminder(this.idle.size > 0, tick, this.remindAt);
    this.remindAt = remindAt;
    if (!show) return;
    this.feed.notify({ date: formatDate(dateOfTick(tick)), text: t('scout.idle'), tone: 'neutral', icon: 'explore' });
  }

  reset(): void {
    this.feed.update([], '');
    this.idle.clear();
    this.remindAt = null;
  }
}
