/** Initial requested number, before the player edits it. */
export function defaultRelocationCount(population: number): number {
  return Math.max(1, population - 15);
}
