import type { Economy } from '../game/economy';
import { t } from '../i18n/ru';
import type { World } from '../sim/world/types';
import { granaryGuide, type GranaryGuide } from './buildMenu';
import { goalViews } from './chronicleModel';
import { el } from './dom';
import { icon } from './icons';
import type { Settlers } from '../game/settlers';
import './goalTracker.css';

/** Active goals and their contextual action, in one bar for HUD layout and threat alignment. */
export class GoalTracker {
  private readonly root = el('div', 'goal-tracker');
  private readonly list = el('span', 'goal-tracker__list');
  private readonly guideButton = el('button', 'ui-button');
  private guide: GranaryGuide | null = null;
  private last = '';

  constructor(parent: HTMLElement, onOpen: () => void, private readonly onGranary?: (guide: GranaryGuide) => void) {
    this.root.hidden = true;
    this.root.style.cursor = 'default';
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', t('tracker.label'));
    const chronicle = el('button', 'ui-button');
    chronicle.type = 'button';
    chronicle.title = t('tracker.hint');
    chronicle.setAttribute('aria-label', chronicle.title);
    chronicle.append(icon('goals', 'goal-tracker__icon'));
    chronicle.addEventListener('click', onOpen);
    this.guideButton.type = 'button';
    this.guideButton.style.padding = '0 var(--sp-1)';
    this.guideButton.addEventListener('click', () => {
      if (this.guide) this.onGranary?.(this.guide);
    });
    this.root.append(chronicle, this.list);
    parent.append(this.root);
  }

  get element(): HTMLElement {
    return this.root;
  }

  update(eco: Economy, world: World, owners?: Int16Array, settlers?: readonly Settlers[]): void {
    const goals = goalViews(eco, world, owners, settlers);
    this.guide = this.onGranary ? granaryGuide(eco, world) : null;
    const key = `${goals.map(({ id, progress }) => `${id}:${progress}`).join('|')}:${this.guide?.kind ?? ''}:${this.guide?.province ?? ''}:${this.guide?.slot ?? ''}`;
    if (key === this.last) return;
    this.last = key;
    const guideFocused = document.activeElement === this.guideButton;
    if (this.guide) {
      this.guideButton.textContent = t(this.guide.kind === 'choose' ? 'build.firstGranary' : 'build.showGranary');
      this.guideButton.classList.toggle('ui-button--primary', this.guide.kind === 'choose');
      this.guideButton.title = t('goalText.granary');
    }
    const items = goals.map((goal) => {
      const item = el('span', 'goal-tracker__goal');
      item.title = `${goal.title} — ${goal.text}`;
      const head = el('span', 'goal-tracker__head');
      head.append(goal.id === 'granary' && this.guide ? this.guideButton : el('span', 'goal-tracker__name', goal.title));
      head.append(el('span', 'goal-tracker__progress ui-num', goal.progress));
      const bar = el('span', 'goal-tracker__bar');
      const fill = el('span', 'goal-tracker__fill');
      fill.style.width = `${Math.round(goal.ratio * 100)}%`;
      bar.append(fill);
      item.append(head, bar);
      return item;
    });
    if (this.guide && !goals.some(({ id }) => id === 'granary')) {
      const item = el('span', 'goal-tracker__goal');
      item.append(this.guideButton);
      items.unshift(item);
    }
    this.list.replaceChildren(...items);
    if (guideFocused && this.guide) this.guideButton.focus({ preventScroll: true });
    this.root.classList.toggle('goal-tracker--empty', items.length === 0);
  }

  setVisible(on: boolean): void {
    this.root.hidden = !on;
    if (!on) {
      this.last = '';
      this.guide = null;
    }
  }
}
