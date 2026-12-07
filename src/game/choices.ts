import { createRng } from '../sim/rng';
import type { World } from '../sim/world/types';
import { AUTHORITY_CAP, foodCap, materialCap, type Economy, type ProvinceEco } from './economy';
import { MAX_EVENTS, type GameEvent } from './events';
import type { Season } from './seasons';

export type ChoiceId = 'strangers' | 'drought' | 'wolves' | 'feast' | 'fishRun' | 'sickTraveller';

/** Whole units; `pop` applies to the event's province, `foodPercent` to the current food store. */
export interface ChoiceEffect {
  food?: number;
  wood?: number;
  stone?: number;
  authority?: number;
  pop?: number;
  foodPercent?: number;
}

export interface PendingChoice {
  id: ChoiceId;
  province: number | null;
  tick: number;
}

interface ChoiceDef {
  id: ChoiceId;
  options: readonly ChoiceEffect[];
  /** The event's province, null for a tribe-wide event, or undefined when the event cannot happen. */
  site: (eco: Economy, season: Season) => number | null | undefined;
}

const MIN_GAP_MONTHS = 8;
const ROLL_ODDS = 12;
// The first choice comes no earlier than MIN_GAP_MONTHS into the game: the start is for settling in.
export const START_CHOICE_MONTH = 0;

function largest(provinces: readonly ProvinceEco[]): number | undefined {
  let best: ProvinceEco | undefined;
  for (const province of provinces) if (!best || province.pop > best.pop) best = province;
  return best?.id;
}

function smallest(provinces: readonly ProvinceEco[]): number | undefined {
  let best: ProvinceEco | undefined;
  for (const province of provinces) if (!best || province.pop < best.pop) best = province;
  return best?.id;
}

const tribe = (eco: Economy, when: boolean) => (when && eco.provinces.length > 0 ? null : undefined);

export const CHOICES: readonly ChoiceDef[] = [
  {
    id: 'strangers',
    options: [{ pop: 12, food: -20 }, { food: 60, wood: -20 }, { authority: 3 }],
    site: (eco) => smallest(eco.provinces),
  },
  {
    id: 'drought',
    options: [{ authority: -5 }, { foodPercent: -25 }],
    site: (eco, season) => tribe(eco, season === 'summer'),
  },
  {
    id: 'wolves',
    options: [{ pop: -3, authority: 2 }, { wood: -30 }],
    site: (eco) => largest(eco.provinces.filter(({ way }) => way === 'herds')),
  },
  {
    id: 'feast',
    options: [{ foodPercent: -25, authority: 8 }, {}],
    site: (eco, season) => tribe(eco, season === 'autumn' && eco.food * 100 >= foodCap(eco) * 60),
  },
  {
    id: 'fishRun',
    options: [{ wood: -10, food: 80 }, {}],
    site: (eco, season) => season === 'spring'
      ? largest(eco.provinces.filter(({ way }) => way === 'fish')) : undefined,
  },
  {
    id: 'sickTraveller',
    options: [{ authority: 2, pop: -4 }, { authority: -1 }],
    site: (eco, season) => season === 'winter' ? largest(eco.provinces) : undefined,
  },
];

export function choiceDef(id: ChoiceId): ChoiceDef {
  return CHOICES.find((choice) => choice.id === id)!;
}

export function canAfford(eco: Economy, province: number | null, effect: ChoiceEffect): boolean {
  const { food = 0, wood = 0, stone = 0, authority = 0, pop = 0 } = effect;
  if (eco.food + food * 100 < 0 || eco.wood + wood * 100 < 0 || eco.stone + stone * 100 < 0) return false;
  if (eco.authority + authority * 100 < 0) return false;
  if (pop === 0) return true;
  const owned = eco.provinces.find(({ id }) => id === province);
  return owned !== undefined && owned.pop + pop >= 1;
}

/** Choices that can happen now, each with its province; every one has an affordable option. */
export function eligibleChoices(eco: Economy): PendingChoice[] {
  const eligible: PendingChoice[] = [];
  for (const { id, options, site } of CHOICES) {
    const province = site(eco, eco.season);
    if (province === undefined) continue;
    if (!options.some((effect) => canAfford(eco, province, effect))) continue;
    eligible.push({ id, province, tick: 0 });
  }
  return eligible;
}

/** Monthly roll, after the economy step: about one choice in twelve months, at least eight apart. */
export function rollChoice(eco: Economy, tick: number): Economy {
  if (eco.pending !== null || eco.monthsRun - eco.lastChoiceMonth < MIN_GAP_MONTHS) return eco;
  const rng = createRng(`${eco.seed}#c#${eco.monthsRun}`);
  if (rng.int(0, ROLL_ODDS) !== 0) return eco;
  const eligible = eligibleChoices(eco);
  if (eligible.length === 0) return eco;
  const picked = eligible[rng.int(0, eligible.length)]!;
  return { ...eco, pending: { ...picked, tick } };
}

/** Adds a gain up to the cap, never removing what is already stored above it. */
function gain(stock: number, delta: number, cap: number): number {
  return delta > 0 ? Math.max(stock, Math.min(cap, stock + delta)) : stock + delta;
}

function applyEffect(eco: Economy, province: number | null, effect: ChoiceEffect): Economy {
  const { food = 0, wood = 0, stone = 0, authority = 0, pop = 0, foodPercent = 0 } = effect;
  const provinces = pop === 0 ? eco.provinces
    : eco.provinces.map((owned) => owned.id === province ? { ...owned, pop: owned.pop + pop } : owned);
  const next: Economy = { ...eco, provinces };
  const percentDelta = foodPercent < 0
    ? -Math.floor(eco.food * -foodPercent / 100) : Math.floor(eco.food * foodPercent / 100);
  next.food = gain(eco.food, percentDelta + food * 100, foodCap(next));
  const matCap = materialCap(next);
  next.wood = gain(eco.wood, wood * 100, matCap);
  next.stone = gain(eco.stone, stone * 100, matCap);
  next.authority = gain(eco.authority, authority * 100, AUTHORITY_CAP);
  return next;
}

export function resolveChoice(
  eco: Economy, world: World, index: number, tick: number,
): Economy | 'notPending' | 'cannotAfford' {
  void world;
  const { pending } = eco;
  if (pending === null) return 'notPending';
  const effect = choiceDef(pending.id).options[index];
  if (effect === undefined || !canAfford(eco, pending.province, effect)) return 'cannotAfford';
  const next = applyEffect(eco, pending.province, effect);
  const event: GameEvent = { kind: 'choiceMade', tick, choice: pending.id, option: index };
  return {
    ...next,
    pending: null,
    lastChoiceMonth: eco.monthsRun,
    events: [...next.events, event].slice(-MAX_EVENTS),
  };
}
