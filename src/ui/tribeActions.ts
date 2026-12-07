import { t } from '../i18n/ru';
import { renderChips } from './actionChips';
import { el } from './dom';
import type { DiplomacyHandlers, TribeCardModel } from './neighboursModel';

export function actionButton(
  label: string,
  actionKey: string,
  disabled: boolean,
  onClick: () => void,
): HTMLButtonElement {
  const button = el('button', 'ui-button neighbours__btn', label);
  button.type = 'button';
  button.disabled = disabled;
  button.dataset.tribeAction = actionKey;
  button.addEventListener('click', () => {
    if (!button.disabled) onClick();
  });
  button.addEventListener('keydown', (event) => {
    if (event.code === 'Space') event.stopPropagation();
  });
  return button;
}

export function renderTribeTitle(
  card: Pick<TribeCardModel, 'name' | 'colour' | 'kin'> & Partial<Pick<TribeCardModel, 'relation' | 'hasPact'>>,
): HTMLElement {
  const row = el('div', 'tribe-identity');
  const swatch = el('span', 'tribe-swatch');
  swatch.setAttribute('aria-hidden', 'true');
  swatch.style.backgroundColor = card.colour;
  const name = el('span', 'tribe-identity__name', card.name);
  row.append(swatch, name);
  if (card.kin) row.append(el('span', 'tribe-badge', t('neighbours.kin')));
  if (card.relation === 'war') row.append(el('span', 'tribe-badge tribe-badge--war', t('relation.war')));
  else if (card.relation === 'truce') row.append(el('span', 'tribe-badge tribe-badge--truce', t('relation.truce')));
  if (card.hasPact) row.append(el('span', 'tribe-badge tribe-badge--pact', t('relation.pact')));
  return row;
}

export function renderAttitudeMeter(
  card: Pick<TribeCardModel, 'attitude' | 'attitudeWord' | 'attitudeLabel' | 'attitudeRatio'>,
): HTMLElement {
  const wrap = el('div', 'tribe-attitude');
  const head = el('div', 'tribe-attitude__head');
  const signed = card.attitude > 0 ? `+${card.attitude}` : card.attitude < 0 ? `−${-card.attitude}` : '0';
  const word = el('span', `tribe-attitude__word tribe-attitude__word--${card.attitudeWord}`);
  word.append(
    el('span', undefined, `${card.attitudeLabel} `),
    el('span', 'tribe-attitude__num ui-num', `(${signed})`),
  );
  head.append(el('span', 'tribe-attitude__label', t('neighbours.attitude')), word);

  const bar = el('div', 'tribe-attitude__bar');
  bar.setAttribute('role', 'meter');
  bar.setAttribute('aria-label', t('neighbours.attitude'));
  bar.setAttribute('aria-valuemin', '-100');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-valuenow', String(card.attitude));
  bar.title = t('neighbours.attitudeTitle').replace('{value}', String(card.attitude));
  const fill = el('div', `tribe-attitude__fill tribe-attitude__fill--${card.attitudeWord}`);
  fill.style.width = `${Math.round(card.attitudeRatio * 100)}%`;
  bar.append(fill);
  wrap.append(head, bar);
  return wrap;
}

export function renderTribeActions(card: TribeCardModel, handlers: DiplomacyHandlers): HTMLElement {
  const root = el('div', 'tribe-actions');

  const giftGrid = el('div', 'tribe-actions__gifts');
  const giftFoodBox = el('div', 'tribe-actions__cell');
  giftFoodBox.append(
    actionButton(card.giftFood.label, `${card.id}:gift-food`, card.giftFood.disabled, () => handlers.onGift(card.id, 'food')),
    renderChips(card.giftFood.chips),
  );
  const giftWoodBox = el('div', 'tribe-actions__cell');
  giftWoodBox.append(
    actionButton(card.giftWood.label, `${card.id}:gift-wood`, card.giftWood.disabled, () => handlers.onGift(card.id, 'wood')),
    renderChips(card.giftWood.chips),
  );
  giftGrid.append(giftFoodBox, giftWoodBox);
  root.append(giftGrid);
  if (card.giftBlocker) root.append(el('p', 'tribe-actions__reason', card.giftBlocker));

  const tradeBox = el('div', 'tribe-actions__trade');
  tradeBox.append(
    actionButton(card.tradeStone.label, `${card.id}:trade-stone`, card.tradeStone.disabled, () => handlers.onTrade(card.id, 'stone')),
  );
  if (card.tradeStone.blocker) tradeBox.append(el('p', 'tribe-actions__reason', card.tradeStone.blocker));
  tradeBox.append(
    actionButton(card.tradeWood.label, `${card.id}:trade-wood`, card.tradeWood.disabled, () => handlers.onTrade(card.id, 'wood')),
  );
  if (card.tradeWood.blocker) tradeBox.append(el('p', 'tribe-actions__reason', card.tradeWood.blocker));
  tradeBox.append(renderChips(card.tradeChips));
  if (card.tradeBlocker) tradeBox.append(el('p', 'tribe-actions__reason', card.tradeBlocker));
  root.append(tradeBox);

  return root;
}
