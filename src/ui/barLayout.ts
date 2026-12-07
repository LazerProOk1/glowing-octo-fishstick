/** Gap (px) the top bar must keep from its neighbours before it drops to a second row. */
const MIN_GAP = 12;

/** True when two boxes come closer than MIN_GAP horizontally (vertical position is ignored on purpose). */
export function crowded(a: { left: number; right: number }, b: { left: number; right: number }): boolean {
  return a.left < b.right + MIN_GAP && b.left < a.right + MIN_GAP;
}

/**
 * Drops the centred top bar under the resource bar whenever the two would touch.
 * Only horizontal extents are compared, so moving the bar down never flips the result back.
 */
export function stackBarsWhenCrowded(topbar: HTMLElement, neighbours: readonly HTMLElement[]): void {
  const check = (): void => {
    if (topbar.hidden) return;
    const t = topbar.getBoundingClientRect();
    const hit = neighbours.some((n) => !n.hidden && crowded(t, n.getBoundingClientRect()));
    topbar.classList.toggle('topbar--stacked', hit);
  };
  const ro = new ResizeObserver(check);
  for (const e of [topbar, ...neighbours]) ro.observe(e);
  window.addEventListener('resize', check);
}

/** Gap (px) between the top bar's bottom and a card that had to drop below it. */
const DROP_GAP = 10;

/**
 * Moves a top-right card under the centred top bar when the two would touch horizontally
 * (narrow screens); otherwise the card keeps its CSS position at the corner.
 */
export function lowerWhenCrowded(card: HTMLElement, topbar: HTMLElement): void {
  const check = (): void => {
    if (card.hidden || topbar.hidden) return;
    const t = topbar.getBoundingClientRect();
    card.style.top = '';
    if (crowded(t, card.getBoundingClientRect())) card.style.top = `${Math.ceil(t.bottom) + DROP_GAP}px`;
  };
  const ro = new ResizeObserver(check);
  ro.observe(topbar);
  ro.observe(card);
  new MutationObserver(check).observe(topbar, { attributes: true, attributeFilter: ['class', 'hidden'] });
  window.addEventListener('resize', check);
}
