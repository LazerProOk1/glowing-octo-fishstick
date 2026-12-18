import { createRng } from '../sim/rng';
import type { Way } from '../content/biomes/types';
import type { World } from '../sim/world/types';
import { authorityCap, foodCap, foodForecast, materialCap, type Economy, type ProvinceEco } from './economy';
import { MAX_EVENTS, type GameEvent } from './events';
import { ownedFinds } from './finds';
import { provinceName } from './names';
import type { PeaceKind, RelationChoiceId } from './relations';

export const NEIGHBOUR_CHOICE_IDS = ['famineRequest', 'borderDispute', 'defectors', 'marriage'] as const;
export type NeighbourChoiceId = typeof NEIGHBOUR_CHOICE_IDS[number];

export function isNeighbourChoiceId(id: unknown): id is NeighbourChoiceId {
  return NEIGHBOUR_CHOICE_IDS.some((choice) => choice === id);
}

export type ChoiceId =
  | 'strangers' | 'drought' | 'wolves' | 'feast' | 'fishRun' | 'sickTraveller'
  | 'quarrel' | 'richHarvest' | 'lostChild' | 'flintTraders' | 'hardWinter' | 'stoneCircle'
  | 'firstContact' | NeighbourChoiceId | RelationChoiceId;

function isRelationChoiceId(id: ChoiceId): id is RelationChoiceId {
  return id === 'peaceOffer' || id === 'tributeDemand';
}

/** `monthsRun` when each choice was last made. */
export type ChoiceMonths = Partial<Record<ChoiceId, number>>;

/** Whole units; `pop` applies to the event's province, `foodPercent` to the current food store. */
export interface ChoiceEffect {
  food?: number;
  wood?: number;
  stone?: number;
  authority?: number;
  pop?: number;
  foodPercent?: number;
  attitude?: number;
  minProvinces?: number;
  grudge?: number;
  kin?: true;
  cede?: true;
  reserve?: number;
}

export interface PendingChoice {
  id: ChoiceId;
  province: number | null;
  tick: number;
  tribe?: number;
  month?: number;
  people?: number;
  settleWay?: Way | null;
  settleSlots?: number;
  peaceKind?: PeaceKind;
  /** Further peace offers made in the same month; picked with option index 2 + position. */
  alsoPeace?: { tribe: number; peaceKind: PeaceKind }[];
}

/** What a choice may depend on beyond the economy. */
export interface ChoiceContext {
  world: World;
  tick: number;
  /** Scouts out in the land. */
  scouts: number;
  /** Player warriors in armies (for food forecast). */
  armyWarriors?: number;
}

interface ChoiceDef {
  id: ChoiceId;
  options: readonly ChoiceEffect[];
  /** The event's province, null for a tribe-wide event, or undefined when the event cannot happen. */
  site: (eco: Economy, ctx: ChoiceContext) => number | null | undefined;
}

const MIN_GAP_MONTHS = 8;
/** Contacts and neighbour decisions share this quiet period; war diplomacy remains independent. */
export const CIVILIAN_CHOICE_GAP = 6;
const ROLL_ODDS = 10;
/** The same event never comes back sooner than ten years after it was decided. */
export const REPEAT_MONTHS = 120;
/** The first choice comes no earlier than MIN_GAP_MONTHS into the game: the start is for settling in. */
export const START_CHOICE_MONTH = 0;
const STONE_CIRCLE = 40;
const HARD_WINTER_MONTHS = 4;

function byPop(provinces: readonly ProvinceEco[]): ProvinceEco[] {
  return [...provinces].sort((a, b) => b.pop - a.pop || a.id - b.id);
}

function largest(provinces: readonly ProvinceEco[]): number | undefined {
  return byPop(provinces)[0]?.id;
}

function smallest(provinces: readonly ProvinceEco[]): number | undefined {
  let best: ProvinceEco | undefined;
  for (const province of provinces) if (!best || province.pop < best.pop) best = province;
  return best?.id;
}

const tribe = (eco: Economy, when: boolean) => (when && eco.provinces.length > 0 ? null : undefined);
const largestWhen = (eco: Economy, when: boolean) => (when ? largest(eco.provinces) : undefined);

/** The quarrel's two villages: the event's province is the second largest, the other the largest. */
function quarrelPair(eco: Economy): [number, number] | undefined {
  const [first, second] = byPop(eco.provinces);
  return first && second ? [second.id, first.id] : undefined;
}

export const CHOICES: readonly ChoiceDef[] = [
  {
    id: 'strangers',
    options: [{ pop: 12, food: -20 }, { food: 60, wood: -20 }, { authority: 3 }],
    site: (eco) => smallest(eco.provinces),
  },
  {
    id: 'drought',
    options: [{ authority: -5 }, { foodPercent: -25 }],
    site: (eco) => tribe(eco, eco.season === 'summer'),
  },
  {
    id: 'wolves',
    options: [{ pop: -3, authority: 2 }, { wood: -30 }],
    site: (eco) => largest(eco.provinces.filter(({ way }) => way === 'herds')),
  },
  {
    id: 'feast',
    options: [{ foodPercent: -25, authority: 8 }, {}],
    site: (eco) => tribe(eco, eco.season === 'autumn' && eco.food * 100 >= foodCap(eco) * 60),
  },
  {
    id: 'fishRun',
    options: [{ wood: -10, food: 80 }, {}],
    site: (eco) => eco.season === 'spring'
      ? largest(eco.provinces.filter(({ way }) => way === 'fish')) : undefined,
  },
  {
    id: 'sickTraveller',
    options: [{ authority: 2, pop: -4 }, { authority: -1 }],
    site: (eco) => largestWhen(eco, eco.season === 'winter'),
  },
  {
    id: 'quarrel',
    options: [{ pop: -5, authority: 3 }, { food: -40 }, { authority: -4 }],
    site: (eco) => quarrelPair(eco)?.[0],
  },
  {
    id: 'richHarvest',
    options: [{ wood: -20, food: 90 }, { food: 30, authority: 4 }, { food: 20, stone: 25 }],
    site: (eco) => eco.season === 'autumn'
      ? largest(eco.provinces.filter(({ way }) => way === 'fields')) : undefined,
  },
  {
    id: 'lostChild',
    options: [{ food: -25, authority: 4 }, { pop: 8, food: -40 }, { pop: 1, authority: -3 }],
    site: (eco, { scouts }) => largestWhen(eco, scouts > 0),
  },
  {
    id: 'flintTraders',
    options: [{ stone: -15, food: 60 }, { stone: -15, wood: 40 }, { authority: 2 }],
    site: (eco, { world }) => ownedFinds(eco, world).find(({ find }) => find === 'flint')?.province,
  },
  {
    id: 'hardWinter',
    options: [{ foodPercent: 20, authority: -4 }, { pop: -2, food: 40 }, { wood: -30, food: 35 }],
    site: (eco, { world, tick, armyWarriors }) => largestWhen(
      eco, eco.season === 'winter' && foodForecast(eco, world, tick, armyWarriors) < HARD_WINTER_MONTHS,
    ),
  },
  {
    id: 'stoneCircle',
    options: [{ stone: -40, authority: 10 }, { wood: -30, authority: 4 }, { authority: -3 }],
    site: (eco) => largestWhen(eco, eco.stone >= STONE_CIRCLE * 100),
  },
];

export const FIRST_CONTACT_CHOICE: ChoiceDef = {
  id: 'firstContact',
  options: [
    { food: -40, attitude: 25 },
    { authority: 2 },
    { minProvinces: 5, authority: 6, attitude: -20 },
  ],
  site: () => null,
};

const NEIGHBOUR_CHOICES: Record<NeighbourChoiceId, ChoiceDef> = {
  famineRequest: {
    id: 'famineRequest', options: [{ food: -80, attitude: 20, grudge: -5 }, { attitude: -10 }], site: () => null,
  },
  borderDispute: {
    id: 'borderDispute', options: [{ attitude: 15, cede: true }, { attitude: -15, grudge: 5, reserve: 12 }], site: () => null,
  },
  defectors: {
    id: 'defectors', options: [{ attitude: -5 }], site: () => null,
  },
  marriage: {
    id: 'marriage', options: [{ food: -30, attitude: 25, kin: true }, { attitude: -10 }], site: () => null,
  },
};

export function choiceDef(id: ChoiceId): ChoiceDef {
  if (isNeighbourChoiceId(id)) return NEIGHBOUR_CHOICES[id];
  // Both relation options are selectable; their effects need live tribe state.
  if (isRelationChoiceId(id)) return { id, options: [{}, {}], site: () => null };
  return id === 'firstContact' ? FIRST_CONTACT_CHOICE : CHOICES.find((choice) => choice.id === id)!;
}

/** Effects shared by the choice dialog and both sides of resolution. */
export function choiceOptions(pending: PendingChoice): readonly ChoiceEffect[] {
  const { id, people } = pending;
  const options = choiceDef(id).options;
  return id === 'defectors' && people !== undefined ? options.map((effect) => ({ ...effect, pop: people })) : options;
}

export function canAfford(eco: Economy, province: number | null, effect: ChoiceEffect): boolean {
  const { food = 0, wood = 0, stone = 0, authority = 0, pop = 0, minProvinces = 0 } = effect;
  if (eco.provinces.length < minProvinces) return false;
  if (eco.food + food * 100 < 0 || eco.wood + wood * 100 < 0 || eco.stone + stone * 100 < 0) return false;
  if (eco.authority + authority * 100 < 0) return false;
  if (pop === 0) return true;
  const owned = eco.provinces.find(({ id }) => id === province);
  return owned !== undefined && owned.pop + pop >= 1;
}

/** `monthsRun` of the latest civilian choice (ordinary, contact or neighbour). */
export function lastChoice(eco: Economy): number {
  return Math.max(START_CHOICE_MONTH, ...Object.values(eco.lastChoiceMonth));
}

/** Allow the first contact immediately, but never stack civilian choices after a decision. */
export function civilianChoiceReady(eco: Economy): boolean {
  return Object.values(eco.lastChoiceMonth).every(month => eco.monthsRun - month >= CIVILIAN_CHOICE_GAP);
}

function recent(eco: Economy, id: ChoiceId): boolean {
  const at = eco.lastChoiceMonth[id];
  return at !== undefined && eco.monthsRun - at < REPEAT_MONTHS;
}

/** Choices that can happen now, each with its province; every one has an affordable option. */
export function eligibleChoices(eco: Economy, ctx: ChoiceContext): PendingChoice[] {
  const eligible: PendingChoice[] = [];
  for (const { id, options, site } of CHOICES) {
    if (recent(eco, id)) continue;
    const province = site(eco, ctx);
    if (province === undefined) continue;
    if (!options.some((effect) => canAfford(eco, province, effect))) continue;
    eligible.push({ id, province, tick: 0 });
  }
  return eligible;
}

/** Monthly roll, after the economy step: one chance in ten, at least eight months apart. */
export function rollChoice(eco: Economy, ctx: ChoiceContext): Economy {
  if (eco.pending !== null || (eco.pendingContacts?.length ?? 0) > 0 || eco.monthsRun - lastChoice(eco) < MIN_GAP_MONTHS) return eco;
  const rng = createRng(`${eco.seed}#c#${eco.monthsRun}`);
  if (rng.int(0, ROLL_ODDS) !== 0) return eco;
  const eligible = eligibleChoices(eco, ctx);
  if (eligible.length === 0) return eco;
  const picked = eligible[rng.int(0, eligible.length)]!;
  return { ...eco, pending: { ...picked, tick: ctx.tick } };
}

/** Live values a choice's texts may mention: `{name}`, `{other}`, `{tribe}`, `{pop}`, `{food}`, `{wood}`, `{stone}`, `{months}`. */
export function choiceVars(
  eco: Economy, pending: PendingChoice, world: World, tick: number, tribeName?: string, armyWarriors = 0,
): Record<string, string> {
  const { province, id } = pending;
  const owned = eco.provinces.find((entry) => entry.id === province);
  const vars: Record<string, string> = {
    pop: String(Math.floor(owned?.pop ?? 0)),
    food: String(Math.floor(eco.food / 100)),
    wood: String(Math.floor(eco.wood / 100)),
    stone: String(Math.floor(eco.stone / 100)),
  };
  if (province !== null) vars.name = provinceName(eco.seed, province);
  if (tribeName !== undefined) vars.tribe = tribeName;
  if (id === 'quarrel') {
    const other = byPop(eco.provinces).find((entry) => entry.id !== province);
    if (other) vars.other = provinceName(eco.seed, other.id);
  }
  if (id === 'hardWinter') vars.months = String(foodForecast(eco, world, tick, armyWarriors));
  return vars;
}

/** Replaces `{key}` with its value; unknown keys stay as they are. */
export function fillText(text: string, vars: Readonly<Record<string, string>>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => vars[key] ?? match);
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
  next.authority = gain(eco.authority, authority * 100, authorityCap(next));
  return next;
}

export function resolveChoice(
  eco: Economy, world: World, index: number, tick: number,
): Economy | 'notPending' | 'cannotAfford' {
  void world;
  const { pending } = eco;
  if (pending === null || isRelationChoiceId(pending.id)) return 'notPending';
  const effect = choiceOptions(pending)[index];
  if (effect === undefined || !canAfford(eco, pending.province, effect)) return 'cannotAfford';
  const { id, province, tribe, month, people, settleSlots, settleWay } = pending;
  let event: GameEvent;
  if (isNeighbourChoiceId(id)) {
    if (tribe === undefined || month === undefined) return 'notPending';
    if (id === 'borderDispute' && (province === null || settleSlots === undefined || settleWay === undefined)) return 'notPending';
    if (id === 'defectors' && (province === null || people === undefined)) return 'notPending';
    event = {
      kind: 'neighbourChoice', tick, choice: id, option: index, tribe,
      ...(province !== null ? { province } : {}),
      ...(people !== undefined ? { people } : {}),
    };
  } else {
    event = { kind: 'choiceMade', tick, choice: id, option: index,
      ...(id === 'firstContact' && tribe !== undefined ? { tribe } : {}) };
  }
  const next = applyEffect(eco, pending.province, effect);
  const lastChoiceMonth = { ...eco.lastChoiceMonth, [id]: eco.monthsRun };
  return {
    ...next,
    pending: null,
    lastChoiceMonth,
    events: [...next.events, event].slice(-MAX_EVENTS),
  };
}
