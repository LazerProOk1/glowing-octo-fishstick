# Sub-stage 1.6a "Living economy" — plan

Author: "давай экономику" (2026-12-07) after `docs/feedback/2026-12-07-brainstorm-summary.md`.
Goal: fewer people and slower growth, food that depends on *how* a province lives and on the season,
spoilage, and a forecast so the threat is visible before it hits. Everything stays integer and
deterministic (src/game rules).

## E1. Rescale
- `BiomeEconomy.capacity` becomes **people per province** (absolute), not per ten cells:
  plains 220, steppe 140, forest 110, jungle 90, hills 90, swamp 50, taiga 50, mountains 25,
  tundra 20, desert 15, glacier 0; fantasy: mushroom_forest 150, magic_forest 120, ash_wastes 15,
  crystal_mountains 25. Coastal or lakeside: +40. Housing still adds its percent.
- Growth (fed, below cap): `pop * 3 * (cap - pop) / (1000 * cap)` per month, with the existing carry
  (≈3.6 %/year far below the cap). Over the cap: −2 %/month as now.
- Disease: chances per thousand base 5, crowded 60, winter 20; deaths 12 %.
- Start: 90 + 40 + 30 people; food 60000 (600), wood 5000, stone 0.
- Town tiers: 60 / 150 (was 150 / 400).
- Settlers: `SETTLER_POP = 15`, home keeps ≥ 20 (`noPeople`); scouts unchanged.

## E2. Way of life (food source) per province
`type Way = 'fields' | 'herds' | 'forage' | 'fish'`. New `BiomeEconomy.ways: Way[]` (first = default);
`fish` is also allowed in any coastal or lakeside province. Content:
plains [fields, herds, forage], steppe [herds, fields], forest [forage, fields], taiga [forage],
jungle [forage, fields], swamp [forage], hills [herds, fields], mountains [herds], tundra [herds, forage],
desert [herds], glacier []; mushroom_forest [forage, fields], magic_forest [forage], ash_wastes [herds],
crystal_mountains [herds]. A coastal/lakeside province whose biome default is `forage` defaults to `fish`.
A province with no allowed way (glacier inland) produces no food.

Seasonal food percent by way (annual average in brackets) replaces `SEASON_FOOD_PERCENT`:
| way | winter | spring | summer | autumn | avg |
|---|---|---|---|---|---|
| fields | 0 | 30 | 70 | 400 | 125 |
| herds | 80 | 100 | 100 | 100 | 95 |
| forage | 40 | 100 | 130 | 90 | 90 |
| fish | 60 | 130 | 110 | 120 | 105 |
Food workers are still sized to feed everyone at the base yield (`FOOD_TARGET_PERCENT`), production =
workers × base yield × way% × buildings% (farm stays +25 %).

`ProvinceEco.way: Way`, `ProvinceEco.retrain?: number`. `setWay(eco, world, id, way): Economy | WayError`
(`'notOwn' | 'notAllowed' | 'same'`): sets the way and `retrain = 6` (food output ×50 % while > 0,
counted down monthly, like `settling`; both together still ×50 %, not ×25 %). New villages (settlers)
start with their default way. Export `allowedWays(world, id): Way[]`, `defaultWay(world, id): Way | null`,
`WAY_SEASON_PERCENT`.

## E3. Spoilage
Each month after production: `spoiled = floor(max(0, food − protected) * 4 / 100)` where
`protected = builtFoodCap(eco)` (granaries now also protect their 200 food). Report it in
`lastMonth.spoiled` (hundredths) and in `provinceReport`-independent `Economy`.

## E4. Forecast
`foodForecast(eco, world, tick): number` — months (0..12) until the store runs out if nothing changes
(same pop, ways, buildings, seasons ahead, spoilage applied); 12 means "a year or more". Pure, no
events. Used by the UI.

## E5. UI
- Resource bar food cell: when forecast ≤ 3, a warning-coloured note "на N мес." after the value;
  tooltip lists "Испортилось за месяц: N" and the forecast.
- Province panel: section "Промысел": current way name + four tiny season bars (winter→autumn heights
  from `WAY_SEASON_PERCENT`, current season highlighted), and a compact switcher of allowed ways
  (segmented buttons; disabled current); while `retrain > 0` show "Переучиваются: N мес." Way names:
  Поля, Стада, Охота и собирательство (short label "Собирательство"), Рыболовство.
- Province list: way icon per row (Phosphor duotone: fields = grains, herds = cow, forage = basket?
  — use `plant` if no fitting one, fish = fish). Download missing Phosphor icons into assets/icons and credit.
- All strings in ru.ts.

## Acceptance
`npx tsc --noEmit && npm run lint && npm test && npm run build`, plus a headless bot test
(`tests/game/century.test.ts`, new): 100 years from start with a fixed simple policy (build a farm and a
granary in the main province in year 1, send settlers whenever possible) on 3 seeds — the tribe never
dies out, total pop stays below 3000, and at year 20 is between 250 and 1200.
