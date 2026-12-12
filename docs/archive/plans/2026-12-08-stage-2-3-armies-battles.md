# Stages 2.3 + 2.4 — Armies, battles, capture

Spec §5.6 (semi-automatic armies with tasks, automatic battles with terrain, provinces pass on occupation) + §8 2.3/2.4. Branch `stage-2-3-armies`. Units: warriors are whole people; stocks in hundredths.

## A. Game (src/game/armies.ts, battles.ts, occupation.ts, armyAi.ts)
1. **Army** `{ id, owner /* 1 player, ≥2 tribe */, province, warriors, startWarriors, task: 'defend' | 'march' | 'home', target: number | null, path: number[], daysLeft: number, battle: number | null, occupyDays: number }` in session state `armies: Army[]` (player + AI), saved (SAVE_VERSION 9).
2. **Recruit** (player, any own province with pop ≥ 30): 10 / 20 / 30 warriors taken from that province's pop; cost 1 wood per warrior; max 3 player armies; warriors eat FOOD_PER_PERSON from the owner's stock like people (counted in consumption, not in totalPop growth/authority). **Disband**: warriors join the province's pop (own province only). Strength in relations (2.2) becomes: warriors in armies × 1.0 + 10 % of pop (militia).
3. **Movement** along `neighbors` of land provinces, day-based (ticks): days per step = 4 base; hills ×1.5, mountains ×2, forest/jungle/swamp ×1.25; crossing a river edge +2 (use world river data — find how riverLayer gets rivers; if edge-level river data is missing, treat both provinces having a river as a crossing). Allowed: own land, free land, land of owners at war with the army's owner; never land of owners at peace/truce/pact.
4. **Tasks.** `march(target)`: path by Dijkstra on step days; on arrival in enemy land it starts occupying. `defend`: stays; each day, if an enemy army is in or adjacent to an own province within 3 steps, re-path to intercept. `home`: march to the nearest own province.
5. **Attrition:** in enemy or free land −1 % warriors per 30 days (min 1 when > 20). Food shortage of the owner: −3 % per month.
6. **Battle** (`battles.ts`) when armies of owners at war share a province (incl. arrival): runs daily until one side breaks. Daily losses: each side loses ceil(enemyPower × 4 / 100 / 10) warriors where power = warriors × terrain × modifiers: defender (army whose owner owns the province, or who was there first if neutral) gets hills ×1.25, mountains ×1.5, forest/jungle ×1.1; attacker who arrived over a river crossing ×0.8 for the first 3 days; outnumbering ≥ 2× gives ×1.1. A side breaks when warriors < 40 % of its battle start; it retreats to the nearest own province (loses 10 % more). Battle report record: sides, start/end warriors, terrain, river, ratio, winner, and the top 3 reasons as keys (`terrainHills`, `riverCrossing`, `outnumbered`, `outnumbering`, `attrition`).
7. **Occupation/capture:** an army alone in an enemy-owned province for 20 days captures it: owner changes (moves the ProvinceEco between economies; pop −10 %, slots kept, way kept), events `provinceCaptured` / `provinceLost`, loser attitude −30 memory «захват». If a tribe has no provinces → `tribeDestroyed` (its armies disband, it leaves the list but stays in memory for the journal). If the player loses all provinces → defeat (2.5).
8. **AI armies** (`armyAi.ts`): a tribe at war keeps armies = 20 % of its pop (recruits monthly up to that, in its biggest province), split into at most 2 armies; target: weakest enemy army within 6 steps, else the nearest enemy province, preferring ones the player left undefended; retreats home when outnumbered 2×. At peace: disbands to 5 % of pop. Truce after war returns no land.
9. **Raids** from 2.2 stay but only where no armies of either side are within 2 steps (border skirmishes), chance halved.
10. Peace terms (2.2) extended: «Мир с уступкой» — loser cedes occupied-by-winner provinces it still holds? (not needed: capture is immediate).
11. Tests: recruit/disband accounting, path costs (hills, river), movement legality (no peace land), battle math with terrain and river, break/retreat, occupation 20 days, tribe destruction, AI army behaviour over a scripted war, determinism, perf (20 tribes × 50 years with wars stays within budget), save v9.

## B. Render (src/render/armyLayer.ts)
- Army figure: rasterised glyph (like scoutLayer) in owner ink colour with a small strength badge (warriors number), stacked offset if several; smooth movement between province centres by day progress; dashed order arrow to the target for the player's selected army; battle marker (crossed spears, gentle pulse) on provinces with a battle; occupation progress ring around enemy-army figure.

## C. UI
- Left menu «Войско» (key В): player armies with warriors, task, location, battle status; buttons «Защищать», «Идти…» (then click a province, like scouts), «Домой», «Распустить».
- Province card (own): «Собрать войско: 10 / 20 / 30» with chips (people, wood) and reasons.
- Selecting an army on the map selects it; right-click or click a province in march mode sets the target; hover shows path days.
- Battle: toast + journal; click opens a battle report («Почему проиграли: враг держал холмы (+25 %), переправа через реку (−20 %), их было вдвое больше»).
- Capture/loss toasts; tribe destroyed in the chronicle.
