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
