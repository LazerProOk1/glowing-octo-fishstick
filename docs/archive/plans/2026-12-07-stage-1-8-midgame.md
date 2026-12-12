# Stage 1.8 — Mid-game (after agent playtest)

Source: `docs/feedback/2026-12-07-agent-playtest.md`. Goal: decisions keep coming after year 3; numbers agree; UI stops feeling raw.
Branch `stage-1-8-midgame`. Units: stocks and flows in hundredths (1 food = 100), authority in hundredths.

## Task 1 — Economy rules (src/game only)
1. `authorityUpkeep(n)`: k = max(0, n−3); upkeep = 40·k + 5·k² (k=4 → 2.4/mo, k=7 → 5.25, k=10 → 9).
2. **Unrest instead of a silent floor.** Authority still floors at 0. If this month's income − upkeep would push it below 0, set `eco.unrest = true`, else false. While `unrest`, every province's food/wood/stone production is ×80 % (`report(..., unrest)`). Events `unrestStarts` / `unrestEnds` on change. Settlers cannot be sent while unrest (new SettleError `unrest`).
3. **Growth from plenty.** Base 5 ‰/month. If tribe food stock at month start ≥ 3 months of eating (`totalPop·FOOD_PER_PERSON·3`), rate 9 ‰. `growthTenths(pop, cap, wellFed)` gets the flag.
4. **Internal migration.** After growth/disease: provinces in eco order; a province with pop·100 ≥ cap·70 sends max(1, floor(pop·2/100)) people to its owned neighbour (`world.provinces[id].neighbors`) with the lowest pop/cap whose ratio < 50 % (ties: lower id). Each province sends at most once per month. Record `moved` (signed, this month) on ProvinceEco for display.
5. **Buildings.** Granary: wood 50, stone 0. New `shrine` («Святилище»): wood 30, stone 20, 3 months, max 1, +0.5 authority/mo (new BuildingDef field `authority` in hundredths, summed into income). Quarry: new BuildError `noStoneHere` when the province's biome stone yield is 0.
6. **Feast.** `holdFeast(eco)`: costs 100 food + 20 wood, +5 authority, once per 12 months (`eco.lastFeastMonth`). Errors `noFood` | `noWood` | `tooSoon`.
7. Choice no-repeat window 60 → 120 months.
8. Save: SAVE_VERSION 3; v2 saves load with `unrest=false`, `lastFeastMonth=-12`, `moved` absent.
9. Breakdown (`breakdown.ts`): authority lines for shrines and unrest; food/wood/stone line «Смута −20 %»; people line for migration in/out and the well-fed bonus.
Acceptance: `npm test` (update century bot expectations sensibly: by year 20 the bot should own ≥ 8 provinces, pop ≥ 450), lint, tsc.

## Task 2 — One truth for food
- Top bar food delta = next-month projection (same number as the tooltip total), not last month.
- Replace «Хватит больше чем на год» with a seasonal outlook: `foodOutlook(eco, world, tick)` → `{ emptyMonth: number | null, lowest: number, lowestMonth: number }` over 12 months. Text: «Кончится в апреле» / «До урожая хватит · меньше всего в июне: 120».
- Province list food = current-season report.

## Task 3 — UI fixes
- Top bar: fixed-width resource cells; time bar never moves (drop the stacked jump).
- Rail button tooltip hidden while its panel is open; map hover tooltip hidden while the pointer is over any UI element; never at (0,0).
- Always-visible goals tracker (compact, under the resource bar): the 3 active goals with progress.
- Finds aggregated: one journal/chronicle line per month («Разведчики нашли: кремень ×3, соль»); toast only for finds next to own land.
- Idle scout → toast «Разведчик ждёт приказа» once.
- Disabled build rows show the reason inline (needs X wood / no stone here / already built).
- Renames: Ферма → «Пашня», Лесопилка → «Делянка», Жильё → «Жилища». Effects show absolute numbers where possible.
- Feast button (province card of the capital/first province or authority area), shrine, unrest badge in the top bar.

## Task 4 — Settling with information
- In settler mode, valid targets tinted, others dimmed; invalid click shows the reason.
- Target hover: capacity, best way with year %, stone yes/no, known find, travel days, authority upkeep change («содержание +1,1/мес.»).

## Task 5 — Map labels
- Province names on the map for own provinces always; explored ones when zoomed in. Ysabeau Office 600, small caps, letter-spacing .12em, ink #2a261f ~70 % with a 2 px paper halo. No overlap with town icons; fade with zoom; 60 FPS.

## Task 6 — Visual system (designer's list)
Type scale `--fs-xs 11 / --fs-s 12.5 / --fs-m 14 / --fs-l 17 / --fs-xl 21`; spacing `--sp-1..5 = 4/8/12/16/24`; warmer lifted ink `--panel-solid #221f1a`, `--panel rgba(34,31,26,.94)`, `--line rgba(233,222,196,.16)`, `--line-soft rgba(233,222,196,.09)`; one panel width 320 (modal 440); no boxes-in-boxes (season cells and way cards separated by soft rules, current = 2px accent underline / player left rule; cost chips → inline text); sticky card header; fade mask on scroll; player red as identity rule on card title; event modal as a chronicle page (no preselected option, coloured effects, result toast); panels fade+rise 4px/120ms, toasts slide 8px; build progress bar; warm fog #5a564e and loading clear #1e1b16; one icon weight; Журнал icon not an hourglass.

## Order
Parallel: 1 (game), 5 (render), 6 (css). Then 2, 3, 4 (depend on 1). Then bot check + agent re-playtest + screenshots.
