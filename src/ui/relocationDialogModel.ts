/** Initial requested number, before the player edits it. */
export function defaultRelocationCount(population: number): number {
  return Math.max(0, Math.min(population - 15, Math.floor(population / 4)));
}
