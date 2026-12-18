import type { Army } from '../game/armies';
import type { Economy } from '../game/economy';
import type { Tribe } from '../game/tribes';
import { t } from '../i18n/ru';
import { researchRu, techEraRu } from '../i18n/techRu';
import type { World } from '../sim/world/types';
import { renderChips } from './actionChips';
import { el } from './dom';
import { hideRichTooltip } from './richTooltip';
import { actionButton, renderAttitudeMeter, renderTribeActions, renderTribeTitle } from './tribeActions';
import { tribeWindowModel, type RelationActionModel, type TribeWindowHandlers } from './tribeWindowModel';
import { peaceLedger, peaceLedgerLines } from './peaceLedger';
import './tribeWindow.css';

function renderRelationAction(
  action: RelationActionModel,
  actionKey: string,
  onClick: () => void,
  cls?: string,
): HTMLElement {
  const wrap = el('div', 'tribe-window__action');
  const button = actionButton(action.label, actionKey, action.disabled, onClick);
  if (cls) button.classList.add(cls);
  wrap.append(button);
  if (action.chips.length > 0) wrap.append(renderChips(action.chips));
  if (action.reason) wrap.append(el('p', 'tribe-actions__reason', action.reason));
  else if (action.note) wrap.append(el('p', 'tribe-window__note', action.note));
  return wrap;
}

/** Modal window with full tribe details, attitude memory, and relation actions. */
export class TribeWindow {
  private readonly root = el('div', 'tribe-window');
  private readonly card = el('section', 'tribe-window__card ui-panel');
  private tribeId: number | null = null;
  private last: { eco: Economy; tribes: readonly Tribe[]; world?: World; armies?: readonly Army[]; tick: number } | null = null;

  constructor(parent: HTMLElement, private readonly handlers: TribeWindowHandlers) {
    this.root.hidden = true;
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-modal', 'true');
    this.card.setAttribute('aria-label', t('tribe.window'));
    this.card.tabIndex = -1;
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });
    this.root.append(this.card);
    parent.append(this.root);
  }

  get openTribeId(): number | null {
    return this.tribeId;
  }

  open(tribeId: number, eco: Economy, tribes: readonly Tribe[], world?: World, armies?: readonly Army[], tick = 0): void {
    const fresh = this.tribeId !== tribeId;
    this.tribeId = tribeId;
    this.last = { eco, tribes, world, armies, tick };
    this.render();
    if (fresh && !this.root.hidden) this.card.focus({ preventScroll: true });
  }

  update(eco: Economy, tribes: readonly Tribe[], world?: World, armies?: readonly Army[], tick = 0): void {
    this.last = { eco, tribes, world, armies, tick };
    if (this.tribeId !== null) this.render();
  }

  close(): boolean {
    if (this.tribeId === null && this.root.hidden) return false;
    this.tribeId = null;
    this.root.hidden = true;
    this.card.replaceChildren();
    hideRichTooltip();
    return true;
  }

  private render(): void {
    const { tribeId, last } = this;
    if (tribeId === null || !last) {
      this.close();
      return;
    }
    const tribe = last.tribes.find((entry) => entry.id === tribeId && entry.met);
    if (!tribe) {
      this.close();
      return;
    }
    const active = (document.activeElement as { dataset?: { tribeAction?: string } } | null)?.dataset?.tribeAction;
    const model = tribeWindowModel(last.eco, tribe, last.world, last.armies);
    this.root.hidden = false;

    const closeBtn = el('button', 'ui-button tribe-window__close', '×');
    closeBtn.type = 'button';
    closeBtn.title = t('tribe.close');
    closeBtn.setAttribute('aria-label', t('tribe.close'));
    closeBtn.addEventListener('click', () => this.close());

    const head = el('header', 'tribe-window__head');
    head.append(renderTribeTitle(model.card), closeBtn);

    const sizeParts = [model.card.provincesText, model.card.peopleText, ...(model.card.distanceText ? [model.card.distanceText] : [])];
    const size = el('p', 'tribe-window__size ui-num', sizeParts.join(' · '));

    const stats = el('dl', 'tribe-window__stats');
    const strRow = el('div', 'tribe-window__stat');
    strRow.title = t('tribe.strengthHint');
    const strVal = el('dd', 'ui-num', `${model.strengthText} · ${model.ownStrengthText}`);
    if (model.card.dangerWord === 'muchStronger' || model.card.dangerWord === 'stronger') {
      strVal.classList.add('tribe-window__value--warning');
    }
    strRow.append(el('dt', undefined, t('tribe.strengthLabel')), strVal);
    const theirForces = el('div', 'tribe-window__stat');
    theirForces.append(el('dt', undefined, t('tribe.theirForces')), el('dd', 'ui-num', model.card.forceText));
    const ourForces = el('div', 'tribe-window__stat');
    ourForces.append(el('dt', undefined, t('tribe.ourForces')), el('dd', 'ui-num', model.card.ownForceText));
    stats.append(strRow, theirForces, ourForces);
    const intel = last.eco.research?.intelligence.find((entry) => entry.ownerId === tribe.id);
    const researchRow = el('div', 'tribe-window__stat');
    const researchText = intel ? techEraRu[intel.era] + ' · ' + intel.completed.length + ' / 26' : researchRu.unknown;
    researchRow.append(el('dt', undefined, researchRu.title), el('dd', 'ui-num', researchText));
    if (intel) researchRow.title = researchRu.observed.replace('{n}', String(Math.max(0, last.eco.monthsRun - intel.month)));
    stats.append(researchRow);

    const relRow = el('div', 'tribe-window__stat');
    const relVal = el('dd', 'ui-num', model.relationText);
    if (model.relation === 'war') relVal.classList.add('tribe-window__value--warning');
    relRow.append(el('dt', undefined, t('relation.stateLabel')), relVal);
    stats.append(relRow);

    if (model.pactText) {
      const pactRow = el('div', 'tribe-window__stat');
      pactRow.append(el('dt', undefined, t('relation.pact')), el('dd', 'ui-num tribe-window__value--positive', model.pactText));
      stats.append(pactRow);
    }
    if (model.tributeText) {
      const tribRow = el('div', 'tribe-window__stat');
      const val = el('dd', 'ui-num', model.tributeText);
      if (model.tributeTone) val.classList.add(`tribe-window__value--${model.tributeTone}`);
      tribRow.append(el('dt', undefined, t('relation.tributeLabel')), val);
      stats.append(tribRow);
    }

    const memoryTitle = el('h3', 'tribe-window__subhead ui-label', t('tribe.memoryTitle'));
    const memoryBody = model.memory.length === 0
      ? el('p', 'tribe-window__note', t('tribe.memoryEmpty'))
      : (() => {
        const ul = el('ul', 'tribe-window__memory');
        for (const item of model.memory) {
          ul.append(el('li', `tribe-window__memory-item tribe-window__memory-item--${item.tone} ui-num`, item.text));
        }
        return ul;
      })();

    const diplomacyTitle = el('h3', 'tribe-window__subhead ui-label', t('tribe.diplomacyTitle'));
    const relationsTitle = el('h3', 'tribe-window__subhead ui-label', t('tribe.relationsTitle'));
    const relActions = el('div', 'tribe-window__relations');
    relActions.append(
      renderRelationAction(model.pact, `${tribe.id}:pact`, () => this.handlers.onPact(tribe.id)),
      renderRelationAction(model.tribute, `${tribe.id}:tribute`, () => this.handlers.onTribute(tribe.id)),
    );
    const ledger = last.world ? peaceLedger(last.eco, tribe, last.tribes, last.world, last.tick, last.armies) : null;
    const terms = ledger ? el('section', 'tribe-window__ledger') : null;
    if (terms && ledger) {
      terms.append(el('h3', 'ui-label', t(ledger.offer ? 'treaty.offerTitle' : 'treaty.activeTitle')));
      for (const line of peaceLedgerLines(ledger)) terms.append(el('p', undefined, line));
    }

    if (model.relation === 'war') {
      if (terms) relActions.append(terms);
      relActions.append(
        renderRelationAction(model.peaceWhite, `${tribe.id}:peace-white`, () => this.handlers.onPeace(tribe.id, 'white')),
        renderRelationAction(model.peaceTribute, `${tribe.id}:peace-tribute`, () => this.handlers.onPeace(tribe.id, 'tribute')),
      );
    } else {
      relActions.append(
        renderRelationAction(model.war, `${tribe.id}:war`, () => this.handlers.onWar(tribe.id), 'tribe-window__war-btn'),
      );
    }

    this.card.replaceChildren(
      head,
      size,
      stats,
      renderAttitudeMeter(model.card),
      memoryTitle,
      memoryBody,
      diplomacyTitle,
      renderTribeActions(model.card, this.handlers),
      relationsTitle,
      ...(terms && model.relation !== 'war' ? [terms] : []),
      ...(model.negotiationStrengthText ? [el('p', 'tribe-window__note ui-num', model.negotiationStrengthText)] : []),
      relActions,
    );

    if (active) {
      const target = this.card.querySelector<HTMLButtonElement>(`button[data-tribe-action="${active}"]`);
      if (target && !target.disabled) target.focus({ preventScroll: true });
    }
  }
}
