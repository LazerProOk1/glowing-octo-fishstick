import type { Economy } from '../game/economy';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { goalViews } from './chronicleModel';
import { el } from './dom';
import { icon } from './icons';
import './goalTracker.css';

/**
 * Always-visible strip under the resource bar: the three active goals with a mini progress bar.
 * A click anywhere on it opens «Летопись», where the goals are explained in full.
 */
export class GoalTracker {
  private readonly root = el('button', 'goal-tracker');
  private readonly list = el('span', 'goal-tracker__list');
  private last = '';

  constructor(parent: HTMLElement, onOpen: () => void) {
    this.root.type = 'button';
    this.root.hidden = true;
    this.root.title = t('tracker.hint');
    this.root.setAttribute('aria-label', `${t('tracker.label')}. ${t('tracker.hint')}`);
    this.root.append(icon('goals', 'goal-tracker__icon'), this.list);
    this.root.addEventListener('click', () => {
      onOpen();
      this.root.blur();
    });
    this.root.addEventListener('keydown', (event) => {
      if (event.code === 'Space') event.stopPropagation();
    });
    parent.append(this.root);
  }

  get element(): HTMLElement {
    return this.root;
  }

  update(eco: Economy, world: World): void {
    const goals = goalViews(eco, world);
    const key = goals.map(({ id, progress }) => `${id}:${progress}`).join('|');
    if (key === this.last) return;
    this.last = key;
    this.list.replaceChildren(...goals.map((goal) => {
      const item = el('span', 'goal-tracker__goal');
      item.title = `${goal.title} — ${goal.text}`;
      const head = el('span', 'goal-tracker__head');
      head.append(el('span', 'goal-tracker__name', goal.title), el('span', 'goal-tracker__progress ui-num', goal.progress));
      const bar = el('span', 'goal-tracker__bar');
      const fill = el('span', 'goal-tracker__fill');
      fill.style.width = `${Math.round(goal.ratio * 100)}%`;
      bar.append(fill);
      item.append(head, bar);
      return item;
    }));
    this.root.classList.toggle('goal-tracker--empty', goals.length === 0);
  }

  setVisible(on: boolean): void {
    this.root.hidden = !on;
    if (!on) this.last = '';
  }
}
