# Stage 2.5 — Victory, defeat, results, AI balance

Spec §5.10 (Conquest victory) + §8 2.5. Branch `stage-2-5-victory`.

## A. Game (src/game/outcome.ts, stats.ts)
- `GameStats` on the session state (saved, SAVE_VERSION 10): startTick, peakPop, peakProvinces, battlesWon, battlesLost, provincesCaptured, provincesLost, tribesDestroyed (by the player), tribesMet, wars, tributesReceived (food total), choicesMade. Updated from events in the monthly/daily steps.
- `victoryProgress(state)`: `{ landShare /* own land provinces ÷ all land provinces on the player's landmass, ‰ */, landTarget: 500, rivalsOnLandmass, rivalsSubdued /* destroyed or paying tribute to the player */ }`.
- `gameOutcome(state)`: `{ kind: 'victory', reason: 'land' | 'subdued' }` when landShare ≥ 50 % of the landmass, or every tribe that started on the player's landmass is destroyed or pays tribute to the player (and there were ≥ 2); `{ kind: 'defeat', reason: 'noLand' | 'scattered' }` when the player owns no provinces, or total pop < 20; else null. Checked monthly; once decided it is stored (`outcome`) and not re-fired; the player may continue playing after victory.
- Long bot (`tests/game/longGame.test.ts`, 100 years, seeds 1–3, player bot = greedy expander + recruits when at war + accepts white peace): no exceptions, no negative stocks, tribes neither all die by year 20 nor all survive unchanged; report per-seed outcome and when; total runtime within budget. Tune AI (armyAi/relations constants only) if the player bot always wins before year 20 or always loses.
- Journal events: victory, defeat.

## B. UI (src/ui/resultsScreen.ts/.css, Летопись progress)
- Letopis panel: «Путь к победе» block at top: land share bar (x % of 50 %) with the landmass name, rivals subdued «2 из 5», short text of both win paths and the defeat condition.
- Results screen (modal over a dimmed map, chronicle-page style like the event modal, wider 560px): title «Победа» / «Поражение» + reason line, years played («за 37 лет»), a compact stats grid (peak people, provinces, battles won/lost, captured/lost, tribes subdued/destroyed, wars), a 3–5 line generated chronicle summary from the journal's major events (first contact, first war, biggest battle, captures), buttons «Продолжить» (victory only) and «Новая игра» (clears save, reloads).
- Pauses the game when shown.
