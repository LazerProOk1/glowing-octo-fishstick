# Sub-stage 1.6b "Finds, goals, choices" — plan

Author: "Да, дальше" (2026-12-07) after the living economy. Source: brainstorm summary items 3–4.
Goal: scouting pays off, the player always has a visible next goal, and every couple of years a
choice with a price. All game logic pure, deterministic (seeded `createRng`), integer, immutable.

## F1. Finds (deposits)
- `src/game/finds.ts`. `type FindId = 'copper' | 'flint' | 'salt' | 'amber' | 'obsidian'`.
- `findsOf(world): ReadonlyMap<number, FindId>` — deterministic from `world.params.seed` (cache per
  world in a WeakMap). About 1 in 8 land provinces gets a find, picked by a seeded draw per province
  among the finds allowed there; none in the three start provinces' group is required.
  Allowed: copper — hill or mountain biomes; flint — hills, plains, steppe, desert; salt — coastal
  provinces, desert, steppe; amber — coastal forest/taiga; obsidian — mountains, ash_wastes.
  Unknown biome ids → none. Provinces without any allowed find → none.
- Discovery: `discoverFinds(eco, world, vis, tick): Economy` — every find in a province with
  `vis != UNKNOWN` not yet in `eco.knownFinds: number[]` is added (sorted) with event
  `found {province, find}`. Called whenever visibility changes and at start.
- Effects while the province is **owned**:
  - every owned find: +50 authority (0.50) per month;
  - salt: spoilage 4 % → 3 % (not stacking below 2 %, i.e. −1 pp per owned salt, min 2 %);
  - flint: that province's wood and stone production +20 %;
  - copper, amber, obsidian: an extra +50 authority per month (prestige goods).
- Export `findEffectsText`-free data only; texts live in ru.ts.

## F2. Goals ("Летопись")
- `src/game/goals.ts`. Ordered list; the first three not done are "active". Checked monthly in
  `stepEconomy` (or a wrapper) → `eco.goalsDone: GoalId[]`, event `goalDone {goal}` and the reward
  added to authority (respecting the cap).
  | id | condition | reward |
  |---|---|---|
  | firstWinter | reached 1 March of the second year with pop > 0 | 5 |
  | pop250 | total pop ≥ 250 | 5 |
  | granary | a finished granary anywhere | 3 |
  | secondVillage | 4 or more provinces | 5 |
  | firstFind | `knownFinds.length ≥ 1` | 3 |
  | ownFind | an owned province with a find | 5 |
  | pop400 | total pop ≥ 400 | 8 |
  | fiveProvinces | 5 or more provinces | 8 |
  | allWays | provinces living by at least 3 different ways | 6 |
  | eightProvinces | 8 or more provinces | 12 |
- `goalProgress(eco, world, id): { value: number; target: number }` for the UI (booleans → 0/1).

## F3. Choice events
- `src/game/choices.ts`. `eco.pending: { id: ChoiceId; province: number | null; tick: number } | null`,
  `eco.lastChoiceMonth: number` (monthsRun of the last one; start −12).
- Monthly roll (after the economy step): if no pending and ≥ 8 months since the last, draw
  `createRng(`${seed}#c#${monthsRun}`)`: 1 in 12 → pick uniformly among **eligible** events.
  Tests: over 30 years the count is between 5 and 25.
- `resolveChoice(eco, world, index, tick): Economy | 'notPending' | 'cannotAfford'`; applies the
  effect, clears pending, sets `lastChoiceMonth`, pushes event `choiceMade {choice, option}`.
- Each option has a declarative cost/effect so the UI can print it: `{ food?, wood?, stone?,
  authority?, pop?, foodPercent? }` (pop applies to the event's province; `foodPercent` is a
  percentage of the current store, negative = loss). Options whose costs cannot be paid are
  unaffordable (UI disables them); there is always at least one affordable option.
  | id | eligible | options |
  |---|---|---|
  | strangers | always | take in: pop +12 (province = smallest own), food −20 · trade: food +60, wood −20 · drive off: authority +3 |
  | drought | summer | ritual: authority −5 · endure: foodPercent −25 |
  | wolves | an own province with herds (province = it) | hunt: pop −3, authority +2 · pens: wood −30 |
  | feast | autumn and food ≥ 60 % of the cap | feast: foodPercent −25, authority +8 · save: nothing |
  | fishRun | spring and an own province with fish (province = it) | boats: wood −10, food +80 · ignore: nothing |
  | sickTraveller | winter | shelter: authority +2, pop −4 (province = largest own) · turn away: authority −1 |
  Amounts above are whole units (food/wood in the store's hundredths ×100).

## F4. UI
- Map: a small find marker (16 px, constant screen size) at known finds: a dark ink disc with the
  find glyph in parchment, like scout tokens (rasterise on a 2D canvas, no tint). Tooltip line
  «Медь» etc. Province panel: a line «Находка: Медь — +0,5 власти/мес., …».
- Goals card «Летопись» top-right (below where the debug panel would be; the debug panel is dev-only):
  three active goals as rows: check box glyph, title, progress «212 / 250». A done goal flashes
  accent for 1 s then the list shifts. Collapsible to a single line «Летопись · 3/10».
- Choice modal: when `eco.pending` appears the clock pauses; a centred card (max 420 px): title,
  two-line text, option buttons with their effect line («+12 чел. · −20 еды»), unaffordable options
  disabled with a reason. Esc does nothing (a choice is required). After choosing, the game stays
  paused.
- Event feed: texts and icons for `found`, `goalDone`, `choiceMade`.
- Icons (Phosphor duotone, credit): copper = `cube`? pick fitting ones: copper `hexagon`, flint
  `diamond`, salt `drop-half`, amber `circle-half`, obsidian `diamonds-four`; goals `scroll`;
  choice `signpost`. All text in ru.ts with an epoch-fitting tone.

## Acceptance
`npx tsc --noEmit && npm run lint && npm test && npm run build`; the century bot (resolving every
choice with its first affordable option) still keeps the tribe alive and bounded on 2 seeds.
