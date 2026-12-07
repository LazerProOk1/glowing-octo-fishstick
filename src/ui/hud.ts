import { dateOfTick } from '../game/calendar';
import type { Economy } from '../game/economy';
import type { Scouts } from '../game/scouts';
import { formatDate, t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { EventFeed } from './eventFeed';
import { GoalTracker } from './goalTracker';
import { ResourceBar } from './resourceBar';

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

/** The always-on top-left of the screen: stocks, the goals strip and the toasts. */
export class Hud {
  private readonly resources: ResourceBar;
  private readonly tracker: GoalTracker;
  private readonly feed: EventFeed;
  private readonly idle = new Set<number>();

  constructor(parent: HTMLElement, onGoals: () => void) {
    this.resources = new ResourceBar(parent);
    this.tracker = new GoalTracker(parent, onGoals);
    this.feed = new EventFeed(parent);
  }

  /** What the left column must stay below. */
  get bars(): HTMLElement[] {
    return [this.resources.element, this.tracker.element];
  }

  setVisible(on: boolean): void {
    this.resources.setVisible(on);
    this.tracker.setVisible(on);
  }

  update(eco: Economy, world: World, tick: number): void {
    this.resources.update(eco, world, tick);
    this.tracker.update(eco, world);
    this.feed.update(eco.events, eco.seed, nearOwnLand(eco, world));
  }

  /** One toast per scout each time it is left standing without orders. */
  watchScouts(scouts: Scouts, tick: number): void {
    if (newIdleScouts(scouts, this.idle).length === 0) return;
    this.feed.notify({ date: formatDate(dateOfTick(tick)), text: t('scout.idle'), tone: 'neutral', icon: 'explore' });
  }

  reset(): void {
    this.feed.update([], '');
    this.idle.clear();
  }
}
