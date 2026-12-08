import { t } from '../i18n/ru';
import { el } from './dom';
import type { ResultsModel } from './outcomeModel';
import './resultsScreen.css';

export interface ResultsHandlers {
  onContinue(): void;
  onNewGame(): void;
}

/** End-of-game page over the dimmed map: verdict, years, a stats grid, a short chronicle, two actions. */
export class ResultsScreen {
  private readonly root = el('div', 'results');
  private readonly card = el('section', 'results__card ui-panel');

  constructor(parent: HTMLElement, private readonly handlers: ResultsHandlers) {
    this.root.hidden = true;
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-modal', 'true');
    this.card.setAttribute('aria-label', t('results.dialog'));
    this.card.tabIndex = -1;
    // Keys must not reach the game hotkeys (Space would unpause) while the page is open.
    this.root.addEventListener('keydown', (event) => event.stopPropagation());
    this.root.append(this.card);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(model: ResultsModel): void {
    const head = el('header', 'results__head');
    head.append(
      el('p', 'results__kicker ui-label', `${t('results.kicker')} · ${model.years}`),
      el('h2', `results__title ui-title${model.victory ? '' : ' results__title--defeat'}`, model.title),
      el('p', 'results__reason', model.reason),
    );

    const grid = el('dl', 'results__stats');
    for (const { label, value } of model.stats) {
      const cell = el('div', 'results__stat');
      cell.append(el('dt', 'results__stat-label', label), el('dd', 'results__stat-value ui-num', value));
      grid.append(cell);
    }

    const summary = el('ol', 'results__summary');
    for (const line of model.summary) summary.append(el('li', 'results__line', line));

    const actions = el('div', 'results__actions');
    const fresh = el('button', `ui-button${model.victory ? '' : ' ui-button--primary'}`, t('results.newGame'));
    fresh.type = 'button';
    fresh.addEventListener('click', () => { this.close(); this.handlers.onNewGame(); });
    actions.append(fresh);
    if (model.victory) {
      const go = el('button', 'ui-button ui-button--primary', t('results.continue'));
      go.type = 'button';
      go.addEventListener('click', () => { this.close(); this.handlers.onContinue(); });
      actions.append(go);
    }

    const children = [
      head,
      el('h3', 'results__subhead ui-label', t('results.statsTitle')), grid,
      el('h3', 'results__subhead ui-label', t('results.summaryTitle')), summary,
      actions,
    ];

    if (model.victoryText) {
      const victoryBlock = el('div', 'results__victory');
      victoryBlock.append(el('p', 'results__victory-text ui-num', model.victoryText));
      if (model.victoryNote) {
        victoryBlock.append(el('p', 'results__victory-note', model.victoryNote));
      }
      children.splice(1, 0, victoryBlock);
    }

    this.card.replaceChildren(...children);
    this.root.hidden = false;
    this.card.focus({ preventScroll: true });
  }

  close(): void {
    this.root.hidden = true;
    this.card.replaceChildren();
  }
}
