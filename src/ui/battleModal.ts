import type { FallenTribe } from '../game/economy';
import type { Tribe } from '../game/tribes';
import { formatInt, t } from '../i18n/ru';
import { battleReportModel, type BattleEndedEvent } from './armyControl';
import { el } from './dom';
import { icon } from './icons';
import './battleModal.css';

/** Small modal showing a completed battle's sides, winner, terrain, and reasons. */
export class BattleModal {
  private readonly root = el('div', 'battle-modal');
  private readonly card = el('section', 'battle-modal__card ui-panel');

  constructor(parent: HTMLElement) {
    this.root.hidden = true;
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-modal', 'true');
    this.card.setAttribute('aria-label', t('battle.modal'));
    this.card.tabIndex = -1;
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });
    this.root.append(this.card);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(
    event: BattleEndedEvent,
    seed: string,
    tribes?: readonly Tribe[],
    fallen?: readonly FallenTribe[],
  ): void {
    const model = battleReportModel(event, seed, tribes, fallen);
    this.root.hidden = false;

    const closeBtn = el('button', 'ui-button battle-modal__close', '×');
    closeBtn.type = 'button';
    closeBtn.title = t('battle.close');
    closeBtn.setAttribute('aria-label', t('battle.close'));
    closeBtn.addEventListener('click', () => this.close());
    closeBtn.addEventListener('keydown', (ev) => {
      if (ev.code === 'Space') ev.stopPropagation();
    });

    const head = el('header', 'battle-modal__head');
    const titleWrap = el('div', 'battle-modal__title-wrap');
    const title = el('h2', `battle-modal__title ui-title${model.won ? '' : ' battle-modal__title--lose'}`);
    title.append(icon('sword', 'battle-modal__icon'), el('span', undefined, model.title));
    titleWrap.append(el('p', 'battle-modal__flavour ui-label', model.flavour), title);
    head.append(titleWrap, closeBtn);

    const sides = el('div', 'battle-modal__sides');
    for (const side of model.sides) {
      const row = el('div', `battle-modal__side${side.isWinner ? ' battle-modal__side--winner' : ''}`);
      const left = el('div', 'battle-modal__side-who');
      left.append(
        el('span', 'battle-modal__side-name', side.name),
        el('span', 'battle-modal__side-role', side.role),
      );
      const count = el(
        'span',
        'battle-modal__side-count ui-num',
        t('battle.warriorsChange')
          .replace('{start}', formatInt(side.start))
          .replace('{end}', formatInt(side.end)),
      );
      row.append(left, count);
      sides.append(row);
    }

    const facts = el('dl', 'battle-modal__facts');
    const winnerRow = el('div', 'battle-modal__fact');
    const winnerVal = el('dd', model.won ? 'battle-modal__winner--us' : 'battle-modal__winner--them', model.winnerText);
    winnerRow.append(el('dt', undefined, t('battle.winnerLabel')), winnerVal);

    const terrainRow = el('div', 'battle-modal__fact');
    terrainRow.append(el('dt', undefined, t('battle.terrainLabel')), el('dd', undefined, model.terrainText));
    facts.append(winnerRow, terrainRow);

    const whyHead = el('h3', 'battle-modal__subhead ui-label', model.whyTitle);
    const whyBody = model.whyOurs.length === 0 && model.whyTheirs.length === 0
      ? el('p', 'battle-modal__why-empty', t('battle.whyNone'))
      : (() => {
        const wrap = el('div', 'battle-modal__why-columns');
        const oursCol = el('div', 'battle-modal__why-col');
        const oursHead = el('h4', 'battle-modal__why-col-head', t('battle.whyOurs'));
        const oursList = el('ul', 'battle-modal__reasons');
        for (const reason of model.whyOurs) oursList.append(el('li', 'battle-modal__reason', reason));
        oursCol.append(oursHead, oursList);

        const theirsCol = el('div', 'battle-modal__why-col');
        const theirsHead = el('h4', 'battle-modal__why-col-head', t('battle.whyTheirs'));
        const theirsList = el('ul', 'battle-modal__reasons');
        for (const reason of model.whyTheirs) theirsList.append(el('li', 'battle-modal__reason', reason));
        theirsCol.append(theirsHead, theirsList);

        wrap.append(oursCol, theirsCol);
        return wrap;
      })();

    this.card.replaceChildren(head, sides, facts, whyHead, whyBody);
    this.card.focus({ preventScroll: true });
  }

  close(): boolean {
    if (this.root.hidden) return false;
    this.root.hidden = true;
    this.card.replaceChildren();
    return true;
  }
}
