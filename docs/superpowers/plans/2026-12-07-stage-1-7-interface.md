# Sub-stage 1.7 "Interface" — plan

Author feedback 2026-12-07 (screenshots): season bars unclear; needless notifications; events feel
artificial and repeat; the way-of-life switcher is odd; disabled buttons with a red reason line are
unclear; the chronicle card is odd; wants HoI4-style hover breakdowns ("what changes per month and
why"); separate menus for scouts / chronicle / events that can be hidden and read apart; terms a
player cannot understand. "The map has an aesthetic, the interface does not."

## Style (applies to every task)
- Diagnosis: the map is an atlas (paper, ink, muted earth colours); the UI was a generic dark app.
- Tokens in `src/ui/styles.css` (already done): warm ink panels `--panel`, parchment text `--text`,
  ochre `--accent`, the player's red `--player`, nearly square corners (3–4 px), panel frame
  `box-shadow: var(--frame), var(--shadow)` (double rule), `.ui-title` = PT Serif for names and
  titles, `.ui-label` = small-caps legend labels, `.ui-num` = tabular figures.
- Rules: use only tokens (no new hex colours); PT Serif only for names/titles; numbers tabular;
  no gradients, no emoji, no rounded pills, no icon-only controls without a visible text label
  (icons accompany words); every number or term the player sees has a hover explanation.
- Tone of texts: plain Russian, concrete, a little of the epoch («стоянка», «старейшины»), never
  game-jargon («модификатор», «бафф»).

## T2. Breakdown tooltips (HoI4-like)
- `src/game/breakdown.ts` (pure): `monthBreakdown(eco, world, tick)` → for food, wood, stone,
  authority, population: `{ total, lines: { key, amount, detail? }[] }` in hundredths (pop in
  people), the same numbers `stepEconomy` will apply next month (share helpers; do not duplicate
  formulas — export what is needed from economy.ts/ways.ts). Lines e.g. food: per-way production
  («Рыболовство · 3 провинции · зима ×60 %»), «Едят: 160 чел.», «Портится: 4 % сверх амбаров»,
  settling/retrain penalties; authority: «От людей», «Находки», «Цели» (not monthly — omit),
  «Содержание провинций (6)»; population: growth, overcrowding, disease risk this month (as text).
- `src/ui/richTooltip.ts`: a reusable hover card (same look as the map tooltip): title row with the
  value, then a two-column table (label left, signed amount right, positive green / negative
  warning), then an optional muted footnote. Attach to resource bar cells and to province panel
  numbers. Appears after 150 ms, follows nothing (anchored under the element), keyboard focus shows it.

## T3. Left menu and panels
- A vertical stack of 4 buttons on the left edge under the resource bar (36 px squares with icon,
  text label on hover AND a one-letter hotkey hint): Провинции (P), Разведчики (R), Летопись (L),
  Журнал (J). Badge: number of scouts / unread log entries / goals done.
- One left panel at a time (the province card shares the slot; opening one closes the other).
  Panels: province list (moved from the resource bar button), scouts (moved from the bottom-left
  card), chronicle (replaces the top-right goals card), log (full event history, newest first,
  filter chips «Все · Важное · Природа · Племя»).
- Chronicle panel: «Цели» — three current goals, each with a sentence, progress bar and the reward
  in words («+5 власти вождя»); below, «Летопись племени» — done goals and key events as dated
  chronicle lines in PT Serif italic-free regular («3000 г. до н. э. — Пережили первую зиму.»).

## T4. Province panel
- Way of life: row «Промысел: Поля» + text button «Сменить». The season strip is four labelled
  cells «Зима · Весна · Лето · Осень» with percentages (current season highlighted), not bare bars.
  «Сменить» opens a popover list: each way with name, one sentence, its strip, «за год: 125 %»,
  and the cost «полгода переучивания: еды вдвое меньше».
- Costs as chips: «15 чел.» «60 еды» «30 дерева» «10 власти»; a chip the player cannot pay is in
  the warning colour with a tooltip «есть 7 из 10»; the button is disabled without an extra red
  sentence. Limits (e.g. 2 scouts) show as a muted line «Разведчиков: 2 из 2».
- Hover explanations on «Население», «Работа», «За месяц» lines (reuse T2 tooltips).

## T5. Events and notifications
- Toasts (bottom-right) only for: famine, disease, found, settled, settleFailed, goalDone,
  townGrew, mapExplored. Everything else only in the log. Toasts fade after 8 s; at most 3.
- Choices: never the same event twice within 5 years; odds 1 in 16 per eligible month; texts name
  the province and use current numbers where natural; add 6 more events (12 total) with real
  trade-offs tied to the state (e.g. a quarrel between two villages when there are ≥ 2; a good
  harvest in fields; a lost child found by a scout; flint traders when a flint find is owned;
  a hard winter when food forecast < 4; elders ask for a stone circle when stone ≥ 40).
