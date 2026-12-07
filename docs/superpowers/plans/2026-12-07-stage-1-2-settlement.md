# Sub-stage 1.2 "The settlement lives" — plan

Branch `stage-1-2-settlement`. Spec §8 item 1.2. The author delegated all design choices (2026-12-07: "decide yourself, don't wait for approval").

## Rulings
- Ruling: the economy runs on the main thread in `src/game` (pure functions), not in the worker — one tribe of 3 provinces is trivial work; moving pure functions to the worker later is cheap. Cost if wrong: one refactor at milestone 2.
- Ruling: economy steps once per game month (on day 1), not daily — numbers change in readable steps; at top speed a month is 1 s. Cost if wrong: switch to daily with /30 rates.
- Ruling: yields are biome data (`BiomeDef.economy`), not code — keeps modding data-driven. They are not part of `worldHash` / `GEN_VERSION`.
- Ruling: no player decisions in 1.2 (workers split automatically: food first with a 10% surplus target, the rest to wood/stone). Player choices arrive with buildings in 1.3.
- Ruling: provinces get generated names (deterministic from seed + id) — "Province 1234" reads as a placeholder.
- Ruling: the town marker is a hand-made SVG sprite in 3 tiers (hamlet / village / town), not Pixi Graphics.

## Numbers (fixed point: resources in hundredths)
- Consumption: 100 food per person per month.
- Yield per worker per month (hundredths) and capacity (people per 10 cells), by biome:
  plains 140/20/5 cap 30 · steppe 120/5/10 cap 20 · forest 110/120/5 cap 20 · taiga 90/110/5 cap 12 ·
  jungle 115/100/0 cap 18 · hills 100/30/60 cap 15 · mountains 50/20/120 cap 5 · swamp 80/40/0 cap 8 ·
  desert 40/0/40 cap 3 · tundra 50/10/20 cap 4 · glacier 0/0/0 cap 0 · coast 110/10/10 cap 15 ·
  mushroom_forest 130/80/0 cap 22 · magic_forest 115/110/10 cap 20 · ash_wastes 30/0/60 cap 3 ·
  crystal_mountains 40/0/140 cap 5. Water biomes: none.
- Coastal or lakeside province: +20 food per food worker (fish).
- Start: core province 120 people, other group provinces 50 each; food 30000 (300), wood 5000, stone 0.
- Growth per month if food stock > 0 and pop < cap: pop·15‰·(cap−pop)/cap, fractional part carried per province.
- Shortage: food stock clamps at 0; deaths = ceil(shortfall_people · 20%). Over capacity: −2% per month.
- Food stock cap: 50000 + 600·pop (hundredths).

## Tasks
1. Economy core (`src/game/economy.ts`, biome data, tests incl. headless "100 years" on 5 seeds).
2. UI: resource bar (top-left), province panel on click, province names, debug panel moved below.
3. Town marker layer on the map (3 SVG tiers, grows with population, hidden under fog).
4. Look check in the browser, screenshots, merge.
