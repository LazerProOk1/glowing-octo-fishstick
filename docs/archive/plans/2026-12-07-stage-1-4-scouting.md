# Sub-stage 1.4 "Scouting" — plan

Author decisions (2026-12-07): scouts are **hired for food and one person**; control is **both** manual
("lead": pick the scout, click a province, it walks the path) and **auto** ("explore by itself");
explored-but-not-watched land is **visible but muted** (EU-style), with three fog states.

## Rules
- Hire in an own province: costs `SCOUT_FOOD = 3000` (30 food, hundredths) from the store and
  `SCOUT_POP = 1` person from that province (province must keep ≥ 2 people). At most `MAX_SCOUTS = 2`.
- Scouts walk **land only** (province graph via `Province.neighbors`, land neighbours only).
  Entering a province costs `travelDays` from its biome: new required field `BiomeEconomy.travelDays`.
  Values: plains 3, steppe 3, desert 5, forest 5, taiga 5, hills 5, tundra 5, jungle 7, swamp 7,
  mountains 9, glacier 12; fantasy: mushroom_forest 5, magic_forest 5, ash_wastes 6, crystal_mountains 10.
- One step per game day. A scout sees its province and all its neighbours (land and water).
- Visibility values: `UNKNOWN = 0`, `EXPLORED = 1`, `VISIBLE = 2`. Visible = own provinces and their
  neighbours, plus every scout's province and its neighbours. Anything visible before and not now
  becomes EXPLORED (never back to UNKNOWN).
- Paths: Dijkstra over land, cost = travelDays of the entered province, ties by lower province id.
- Auto: an idle auto scout targets the cheapest reachable land province that is UNKNOWN (ties by id).
  On each arrival, if its target is no longer UNKNOWN, it re-targets. Nothing left → auto off and one
  `mapExplored` event.
- Events: `scoutHired {province}`, `scoutArrived {province}` (manual orders only), `mapExplored`.
- Scouts do not eat and do not die in 1.4.

## Task A — game logic (src/game, tests, content)
Files: new `src/game/scouts.ts`; edit `src/game/visibility.ts`, `src/game/events.ts`,
`src/content/biomes/types.ts`, `src/content/packs/base/biomes.ts`, `src/content/packs/base/fantasyBiomes.ts`,
the biome registry validation if it checks economy fields; `src/ui/eventFeed.ts` + `src/i18n/ru.ts`
only for the three new event texts (reuse an existing icon; Task B swaps it); new tests under `tests/game/`.

API (exact):
```ts
// src/game/visibility.ts
export const UNKNOWN = 0, EXPLORED = 1, VISIBLE = 2;
export function startVisibility(world: World, group: readonly number[]): Uint8Array; // VISIBLE values
export function isVisible(vis: Uint8Array, id: number): boolean; // known: != UNKNOWN (unchanged meaning)
export function isSeenNow(vis: Uint8Array, id: number): boolean; // === VISIBLE
/** New array; never returns UNKNOWN for anything previously known. */
export function updateVisibility(world: World, prev: Uint8Array, own: readonly number[], eyes: readonly number[]): Uint8Array;
export function sameVisibility(a: Uint8Array, b: Uint8Array): boolean;

// src/game/scouts.ts
export const SCOUT_FOOD = 3000, SCOUT_POP = 1, MAX_SCOUTS = 2;
export interface Scout {
  id: number;          // 1, 2, … never reused
  province: number;    // where it stands
  next: number | null; // province it is walking into
  progress: number;    // days walked toward next
  path: number[];      // provinces after next, ending at target
  target: number | null;
  auto: boolean;
}
export interface Scouts { list: Scout[]; nextId: number }
export type HireError = 'notOwn' | 'noFood' | 'noPeople' | 'limit';
export function newScouts(): Scouts;
export function travelDays(world: World, province: number): number;
export function findPath(world: World, from: number, to: number): number[] | null; // excludes from, includes to; [] if from===to
export function hireScout(eco: Economy, scouts: Scouts, province: number, tick: number): { eco: Economy; scouts: Scouts } | HireError;
export function orderScout(scouts: Scouts, world: World, id: number, target: number): Scouts | null; // null: unreachable / not land; sets auto=false
export function setScoutAuto(scouts: Scouts, id: number, on: boolean): Scouts;
/** One game day. */
export function stepScouts(scouts: Scouts, world: World, vis: Uint8Array, tick: number): { scouts: Scouts; events: GameEvent[] };
export function scoutEyes(scouts: Scouts): number[]; // provinces scouts stand in
export function daysLeft(scouts: Scouts, world: World, id: number): number;
```
Also in `src/game/economy.ts` (or events.ts): `pushEvents(eco: Economy, events: GameEvent[]): Economy`
keeping the last `MAX_EVENTS`. All pure, deterministic, no Math.random/Date, immutable updates
(return new objects; never mutate inputs).

Tests: path cost and tie-break on a tiny hand-made world (reuse existing test world helpers if
`tests/game` has them), hire errors, a scout walking a 3-province path day by day, explored states,
auto exploring until `mapExplored`, determinism (same inputs → same output).

Acceptance: `npx tsc --noEmit && npm run lint && npx vitest run tests/game tests/ui tests/content`.

## Task B — render + UI (after A)
1. Fog: `FogFade` becomes rate-based per province (each level moves toward its target at
   255 per `FOG_FADE_MS`, no shared timer), so frequent visibility changes at ×30 never stall.
   Target levels: UNKNOWN 0, EXPLORED `EXPLORED_LEVEL = 150`, VISIBLE 255.
2. `src/render/scoutLayer.ts`: Pixi container above towns, world (cell) coordinates, constant screen
   size like the town layer. Token: 22 px ink disc (#1f1d1a, 0.92 alpha), 1.5 px ring in the player
   colour, the Phosphor `person-simple-hike` glyph in parchment (#efe6d2) inside. Selected: ring 2.5 px
   and a soft player-colour halo. Path: dashed ink line (dash 6 px, gap 5 px screen) through province
   centres from the token to the target, ending in a small hollow ring; a preview path (hover while
   ordering) at 45 % alpha. API: `setScouts(tokens: {id, x, y, selected}[])`, `setPaths(paths: {points: {x,y}[], preview: boolean}[])`,
   `hit(worldX, worldY, zoom): number | null` (within the token radius).
3. MapView: `setScouts`, `setScoutPaths`, `onScoutClick(cb)` (hit-test before the province click),
   `setOrdering(on)` (crosshair cursor). Keep MapView ≤ 420 lines (move helpers out if needed).
4. Smooth motion: GameSession places a walking token at
   `lerp(center(province), center(next), (progress + dayFraction) / travelDays(next))`, dayFraction from
   the clock's carryMs; standing scouts at their province centre.
5. UI: hire button in the province panel of an own province ("Нанять разведчика", cost line
   "30 еды · 1 чел.", disabled with a reason tooltip on HireError). `src/ui/scoutPanel.ts/.css`:
   bottom-left card, one row per scout: glyph, "Разведчик N", status ("Идёт в «X» · N дн." /
   "Ждёт приказа" / "Разведывает сам"), buttons "Вести" (ordering mode for this scout) and "Сам"
   (aria-pressed toggle). Ordering mode: clicks on land order the scout and end the mode; water is
   ignored; Esc / right-click cancel; while ordering, province clicks do not open the panel and hovering
   shows the preview path. Clicking a token selects it and enters ordering mode.
6. Events feed: binoculars icon for scout events. New Phosphor duotone icons: `person-simple-hike`,
   `binoculars` (credit in `assets/CREDITS.md`, same section).
7. GameSession: per game day step economy then scouts; recompute visibility with `updateVisibility`;
   push to view/tooltip only when it changed. Keep files ≤ 450 lines (split GameSession if needed).

Acceptance: `npx tsc --noEmit && npm run lint && npm test && npm run build`; then Claude checks in the
browser: hire, lead, auto, fog states, ×30 run, narrow window.
