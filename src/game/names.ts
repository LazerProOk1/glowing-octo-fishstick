import { createRng } from '../sim/rng';

// Plain transliteration in Cyrillic code point order from U+0430; dashes skip unused letters.
const ALPHABET = 'abvgde-zi-klmnoprstu';
const ONSETS = ['ar', 'be', 'bor', 've', 'vel', 'vol', 'go', 'do', 'dub', 'za', 'i', 'kra',
  'li', 'mi', 'mir', 'no', 'o', 'ra', 'rad', 'ro', 'sta', 'su', 'tu', 'u'];
const MIDDLES = ['ve', 'do', 'le', 'lo', 'mi', 'no', 'ra', 'ro', 'sa', 'se', 'to'];
const ENDINGS = ['ban', 'bor', 'va', 'ven', 'vo', 'ga', 'gor', 'da', 'dan', 'din', 'dol', 'ka',
  'lan', 'mir', 'na', 'no', 'ra', 'rov', 'skov', 'slav', 'stov', 'ta', 'tin', 'tor'];

export function provinceName(seed: string, id: number): string {
  const rng = createRng(`${seed}#${id}`);
  const pick = (parts: readonly string[]): string => parts[rng.int(0, parts.length)]!;
  const parts = pick(ONSETS) + (rng.int(2, 4) === 3 ? pick(MIDDLES) : '') + pick(ENDINGS);
  const name = Array.from(parts, (symbol) => String.fromCharCode(0x0430 + ALPHABET.indexOf(symbol))).join('');
  return name.charAt(0).toUpperCase() + name.slice(1);
}
