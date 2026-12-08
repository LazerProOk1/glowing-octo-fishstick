import { createRng } from '../sim/rng';

// Plain transliteration in Cyrillic code point order from U+0430; dashes skip unused letters.
const ALPHABET = 'abvgde-zi-klmnoprstu';
const ONSETS = ['ar', 'be', 'bor', 've', 'vel', 'vol', 'go', 'do', 'dub', 'za', 'i', 'kra',
  'li', 'mi', 'mir', 'no', 'o', 'ra', 'rad', 'ro', 'sta', 'su', 'tu', 'u'];
const MIDDLES = ['ve', 'do', 'le', 'lo', 'mi', 'no', 'ra', 'ro', 'sa', 'se', 'to'];
const ENDINGS = ['ban', 'bor', 'va', 'ven', 'vo', 'ga', 'gor', 'da', 'dan', 'din', 'dol', 'ka',
  'lan', 'mir', 'na', 'no', 'ra', 'rov', 'skov', 'slav', 'stov', 'ta', 'tin', 'tor'];

const MAX_CACHE_SEEDS = 4;
const seedCache = new Map<string, { names: string[]; used: Set<string> }>();

function rollName(seed: string, id: number, attempt: number, forceMiddle: boolean): string {
  const rng = createRng(attempt === 0 ? `${seed}#${id}` : `${seed}#${id}#${attempt}`);
  const pick = (parts: readonly string[]): string => parts[rng.int(0, parts.length)]!;
  const withMiddle = rng.int(2, 4) === 3 || forceMiddle;
  const parts = pick(ONSETS) + (withMiddle ? pick(MIDDLES) : '') + pick(ENDINGS);
  const name = Array.from(parts, (symbol) => String.fromCharCode(0x0430 + ALPHABET.indexOf(symbol))).join('');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function provinceName(seed: string, id: number): string {
  if (!Number.isInteger(id) || id < 0) return rollName(seed, id, 0, false);
  let entry = seedCache.get(seed);
  if (!entry) {
    if (seedCache.size >= MAX_CACHE_SEEDS) {
      const oldest = seedCache.keys().next().value;
      if (oldest !== undefined) seedCache.delete(oldest);
    }
    entry = { names: [], used: new Set() };
    seedCache.set(seed, entry);
  }
  while (entry.names.length <= id) {
    const k = entry.names.length;
    let chosen = '';
    for (let attempt = 0; attempt < 64; attempt++) {
      const candidate = rollName(seed, k, attempt, attempt >= 16);
      if (!entry.used.has(candidate)) {
        chosen = candidate;
        break;
      }
    }
    if (!chosen) chosen = rollName(seed, k, 64, true);
    entry.used.add(chosen);
    entry.names.push(chosen);
  }
  return entry.names[id]!;
}
