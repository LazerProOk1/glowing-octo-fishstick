import './richTooltip.css';
import { el } from './dom';

export type Tone = 'positive' | 'negative' | 'neutral';
export interface CardRow { label: string; amount: string; tone: Tone }

/** What a hover card shows: title and value, signed rows, an optional total and a muted footnote. */
export interface TooltipCard {
  title: string;
  value: string;
  rows: CardRow[];
  total?: CardRow;
  note?: string;
}

export const SHOW_DELAY_MS = 150;
const GAP = 6;
const MARGIN = 4;

/** Screen areas a card keeps clear of: open left panels (right edge) and the goals strip (bottom edge). */
export interface CardAvoid {
  /** Right edge of the open left panel the anchor sits in or next to: the card goes right of it. */
  beside?: number;
  /** Bottom edge of the goals strip: a card opening below the anchor starts under it. */
  below?: number;
}

/** Top-left corner of a card under `anchor`, kept inside the viewport (flips above when it would not fit). */
export function placeCard(
  anchor: { left: number; right: number; top: number; bottom: number },
  card: { width: number; height: number },
  viewport: { width: number; height: number },
  avoid: CardAvoid = {},
): { left: number; top: number } {
  const { beside = 0, below: under = 0 } = avoid;
  if (beside > 0 && beside + GAP + card.width <= viewport.width - MARGIN) {
    const from = under > 0 ? Math.max(anchor.top, under + GAP) : anchor.top;
    return { left: beside + GAP, top: Math.max(MARGIN, Math.min(from, viewport.height - card.height - MARGIN)) };
  }
  const left = Math.max(MARGIN, Math.min(anchor.left, viewport.width - card.width - MARGIN));
  const below = Math.max(anchor.bottom, under) + GAP;
  const top = below + card.height <= viewport.height - MARGIN ? below : Math.max(MARGIN, anchor.top - GAP - card.height);
  return { left, top };
}

/** Left-column panels a card must not cover; cards of the menu column and the stocks bar go right of them. */
const LEFT_PANELS = '.province-panel, .side-panel';
const TOP_BARS = '.resourcebar';
const TRACKER = '.goal-tracker';

/** What the card of `target` keeps clear of, read from the open panels on screen. */
function avoidFor(target: HTMLElement): CardAvoid {
  const avoid: CardAvoid = {};
  if (target.closest(`${LEFT_PANELS}, .side-menu, ${TOP_BARS}`)) {
    for (const panel of document.querySelectorAll<HTMLElement>(LEFT_PANELS)) {
      const rect = panel.getBoundingClientRect();
      if (!panel.hidden && rect.width > 0) avoid.beside = Math.max(avoid.beside ?? 0, rect.right);
    }
  }
  const tracker = document.querySelector<HTMLElement>(TRACKER);
  const rect = tracker?.getBoundingClientRect();
  if (target.closest(TOP_BARS) && tracker && !tracker.hidden && rect && rect.height > 0) avoid.below = rect.bottom;
  return avoid;
}

export function renderCard(card: TooltipCard): HTMLElement[] {
  const head = el('div', 'rich-tip__head');
  head.append(el('span', 'rich-tip__title', card.title), el('span', 'rich-tip__value ui-num', card.value));
  const nodes = [head];
  const line = (row: CardRow, extra = ''): HTMLElement => {
    const item = el('div', `rich-tip__row${extra}`);
    item.append(el('span', 'rich-tip__label', row.label), el('span', `rich-tip__amount ui-num rich-tip__amount--${row.tone}`, row.amount));
    return item;
  };
  if (card.rows.length > 0) nodes.push(el('div', 'rich-tip__table'));
  const table = nodes[1];
  for (const row of card.rows) table?.append(line(row));
  if (card.total) table?.append(line(card.total, ' rich-tip__row--total'));
  if (card.note) nodes.push(el('div', 'rich-tip__note', card.note));
  return nodes;
}

let shared: HTMLElement | null = null;
let shownFor: HTMLElement | null = null;
let cancelPending: (() => void) | null = null;
let globalAttached = false;

function root(): HTMLElement {
  if (!shared) {
    shared = el('div', 'rich-tip ui-panel');
    shared.setAttribute('role', 'tooltip');
    shared.hidden = true;
    document.body.append(shared);
  }
  return shared;
}

function attachGlobal(): void {
  if (globalAttached) return;
  globalAttached = true;
  document.addEventListener('pointermove', watchTarget, true);
  document.addEventListener('pointerdown', hideRichTooltip, true);
  window.addEventListener('wheel', hideRichTooltip, { capture: true, passive: true });
  document.addEventListener('scroll', hideRichTooltip, true);
  window.addEventListener('blur', hideRichTooltip);
  document.addEventListener('pointerleave', hideRichTooltip);
}

function detachGlobal(): void {
  if (!globalAttached) return;
  globalAttached = false;
  document.removeEventListener('pointermove', watchTarget, true);
  document.removeEventListener('pointerdown', hideRichTooltip, true);
  window.removeEventListener('wheel', hideRichTooltip, true);
  document.removeEventListener('scroll', hideRichTooltip, true);
  window.removeEventListener('blur', hideRichTooltip);
  document.removeEventListener('pointerleave', hideRichTooltip);
}

export function hideRichTooltip(): void {
  const cancel = cancelPending;
  cancelPending = null;
  cancel?.();
  shownFor = null;
  if (shared) shared.hidden = true;
  detachGlobal();
}

export function hideDetachedRichTooltip(): void {
  if (shownFor && (!shownFor.isConnected || shownFor.getClientRects().length === 0)) hideRichTooltip();
}

/** The target may be rebuilt under a card that is open; close it once the pointer has gone. */
function watchTarget(): void {
  if (shownFor && (!shownFor.isConnected || shownFor.getClientRects().length === 0
      || !(shownFor.matches(':hover') || shownFor === document.activeElement))) {
    hideRichTooltip();
  }
}

export interface TooltipHandle { refresh(): void; destroy(): void }

/**
 * Shows `card()` under `target` after a short delay on hover, at once on keyboard focus. A null
 * card means nothing to show. `refresh` redraws an open card after the data changed.
 */
export function attachRichTooltip(target: HTMLElement, card: () => TooltipCard | null): TooltipHandle {
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (target.tabIndex < 0) target.tabIndex = 0; // Divs are not focusable by default.

  const cancelTimer = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (cancelPending === cancelTimer) cancelPending = null;
  };
  const show = (): void => {
    cancelTimer();
    if (!target.isConnected || target.getClientRects().length === 0) {
      hideRichTooltip();
      return;
    }
    const data = card();
    if (!data) return hideRichTooltip();
    const tip = root();
    tip.replaceChildren(...renderCard(data));
    tip.hidden = false;
    shownFor = target;
    const anchor = target.getBoundingClientRect();
    const { left, top } = placeCard(anchor, { width: tip.offsetWidth, height: tip.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }, avoidFor(target));
    tip.style.transform = `translate(${left}px, ${top}px)`;
    attachGlobal();
  };
  const later = (): void => {
    cancelPending?.();
    timer = setTimeout(show, SHOW_DELAY_MS);
    cancelPending = cancelTimer;
    attachGlobal();
  };
  const hide = (): void => {
    cancelTimer();
    if (shownFor === target) hideRichTooltip();
    else if (!shownFor && !cancelPending) detachGlobal();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') hide();
  };
  target.addEventListener('pointerenter', later);
  target.addEventListener('pointerleave', hide);
  target.addEventListener('pointercancel', hide);
  target.addEventListener('pointerdown', hide);
  target.addEventListener('focus', show);
  target.addEventListener('blur', hide);
  target.addEventListener('keydown', onKeyDown);
  return {
    refresh: () => {
      if (shownFor === target) show();
    },
    destroy: () => {
      hide();
      target.removeEventListener('pointerenter', later);
      target.removeEventListener('pointerleave', hide);
      target.removeEventListener('pointercancel', hide);
      target.removeEventListener('pointerdown', hide);
      target.removeEventListener('focus', show);
      target.removeEventListener('blur', hide);
      target.removeEventListener('keydown', onKeyDown);
    },
  };
}
