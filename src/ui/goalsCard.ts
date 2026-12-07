import { GOALS, activeGoals, goalProgress, type GoalId } from '../game/goals';
import type { Economy } from '../game/economy';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { el } from './dom';
import { icon } from './icons';
import './goalsCard.css';

const FLASH_MS = 1000;

export interface GoalRow {
  id: GoalId;
  title: string;
  progress: string;
  done: boolean;
}

export interface GoalsModel {
  header: string;
  rows: GoalRow[];
}

/** Goals just reached (`flashing`) come first, then the three active ones. */
export function goalsModel(eco: Economy, world: World, flashing: readonly GoalId[] = []): GoalsModel {
  const row = (id: GoalId, done: boolean): GoalRow => {
    const { value, target } = goalProgress(eco, world, id);
    return {
      id,
      title: t(`goal.${id}`),
      progress: t('goals.progress').replace('{value}', String(done ? target : value)).replace('{target}', String(target)),
      done,
    };
  };
  const shown = flashing.filter((id) => eco.goalsDone.includes(id));
  return {
    header: t('goals.header').replace('{done}', String(eco.goalsDone.length)).replace('{total}', String(GOALS.length)),
    rows: [...shown.map((id) => row(id, true)), ...activeGoals(eco).map((id) => row(id, false))],
  };
}

/** Top-right chronicle card: three active goals, collapsible to its header. */
export class GoalsCard {
  readonly element = el('section', 'goals-card ui-panel');
  private readonly head = el('button', 'goals-card__head');
  private readonly title = el('span', 'goals-card__title');
  private readonly list = el('ul', 'goals-card__list');
  private flashing: GoalId[] = [];
  private known: readonly GoalId[] | null = null;
  private last: { eco: Economy; world: World } | null = null;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(parent: HTMLElement) {
    this.element.hidden = true;
    this.head.type = 'button';
    this.head.title = t('goals.toggle');
    this.head.setAttribute('aria-expanded', 'true');
    this.head.append(icon('goals', 'goals-card__icon'), this.title);
    this.head.addEventListener('click', () => {
      const collapsed = this.element.classList.toggle('goals-card--collapsed');
      this.head.setAttribute('aria-expanded', String(!collapsed));
    });
    this.element.append(this.head, this.list);
    parent.append(this.element);
  }

  update(eco: Economy, world: World): void {
    const before = this.known;
    this.known = eco.goalsDone;
    if (before !== null && before !== eco.goalsDone) {
      const fresh = eco.goalsDone.filter((id) => !before.includes(id));
      if (fresh.length > 0) {
        this.flashing = [...this.flashing, ...fresh];
        const timer = setTimeout(() => {
          this.timers.delete(timer);
          this.flashing = this.flashing.filter((id) => !fresh.includes(id));
          if (this.last) this.render(this.last.eco, this.last.world);
        }, FLASH_MS);
        this.timers.add(timer);
      }
    }
    this.last = { eco, world };
    this.render(eco, world);
  }

  clear(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.flashing = [];
    this.known = null;
    this.last = null;
    this.element.hidden = true;
  }

  private render(eco: Economy, world: World): void {
    const model = goalsModel(eco, world, this.flashing);
    this.element.hidden = false;
    this.title.textContent = model.header;
    this.list.replaceChildren(...model.rows.map((entry) => {
      const item = el('li', entry.done ? 'goals-card__row goals-card__row--done' : 'goals-card__row');
      item.append(
        el('span', 'goals-card__check'),
        el('span', 'goals-card__goal', entry.title),
        el('span', 'goals-card__progress', entry.progress),
      );
      if (entry.done) item.title = t('goals.done');
      return item;
    }));
  }
}
