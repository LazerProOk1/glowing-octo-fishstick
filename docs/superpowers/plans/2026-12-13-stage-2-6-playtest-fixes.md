# Stage 2.6 — Playtest fixes

Path: docs/superpowers/plans/2026-12-13-stage-2-6-playtest-fixes.md
Branch: stage-2-6-playtest
Reviewed revision: ba0a5fad332c64596e92f2a2cca2c35424896bbf
Date: 2026-12-13

## 1. Context and scope

Sources reviewed in full:
- CLAUDE.md
- docs/PROGRESS.md
- docs/feedback/2026-12-12-playtest-novice.md
- docs/feedback/2026-12-12-playtest-veteran.md
- docs/feedback/2026-12-07-agent-playtest.md

The novice rated the game 6/10; the veteran rated it 7/10.
Exploration, seasonal survival, diplomacy and warfare are working as engaging mechanics.
The veteran's defeat was largely caused by strategic mistakes, not unfair combat.
The novice's main difficulty was understanding actions and anticipating consequences.
Both stopped after approximately three years without reaching a final outcome.

Stage objective: make milestone 2 understandable, predictable and fair before the author's playtest.
Do not introduce era progression, naval gameplay or a major economic redesign.

Audit limitations: static inspection through GitHub; no browser reproduction or test execution.
The local, git-ignored Graphify report was unavailable. Source files were inspected directly.
Proposed priorities and balance policies below are triage decisions, not previously approved design rules.
No repository files were modified during this audit.

## 2. Priorities and estimates

- P1: misleading information, avoidable losses, broken interaction or exploitable rules.
- P2: substantial usability, feedback or progression improvements.
- P3: minor polish, uncertain balance findings or deferred investigation.
- S: localized change; M: coordinated changes across several modules; L: systemic change.
- N = novice; V = veteran; B = both; R = historical playtest rounds.
- Confirmed = directly supported by source; UX = intended mechanics with inadequate presentation.

## 3. Consolidated findings

### Military, survival and diplomacy

| ID | Finding / reporter | Classification and code evidence | Proposed resolution | Size / priority |
|---|---|---|---|---|
| F01 | Equal or inferior enemy labelled much stronger. B | Confirmed mismatch. src/ui/neighboursModel.ts: tribeCardModel compares enemy strength including levy against current player strength. src/ui/tribeWindowModel.ts: tribeWindowModel displays strength without levy. | Compare identical metrics; separately expose ready troops, gathering troops and estimated reinforcement. | M/P1 |
| F02 | Settlement captured before player understands the threat. V | UX. src/game/occupation.ts: stepOccupation advances occupation to OCCUPY_DAYS=20. src/render/armyLayer.ts: layoutArmies renders a small progress ring. No dedicated invasion-start notification in this path. | Visible province countdown, persistent warning and configurable invasion auto-pause. | L/P1 |
| F03 | Completed occupation bar remains at 19/20. V, R | Probable CSS defect. stepOccupation resets occupyDays; src/ui/armyControl.ts: armyRowModel suppresses progress on own land; ArmyPanel.update sets hidden, but src/ui/armyPanel.css sets display:flex on .army-panel__occupy without a matching hidden rule. | Fix hidden-state rendering; regression-test computed visibility and stale progress. | S/P1 |
| F04 | Starvation arrives without sufficient warning; recruitment impact unclear. N | Confirmed forecast gap. src/game/economy.ts: stepEconomy consumes army food; foodProjection supports armyWarriors. src/game/foodOutlook.ts: foodOutlook omits it. src/ui/resourceBar.ts and wayModel.ts omit it too. | Army-aware forecasts, pre-recruitment preview and starvation-risk warning with optional pause. | L/P1 |
| F05 | Demand tribute instead of paying 10 authority to declare war. V | Confirmed loophole. src/game/relations.ts: tributeError has no authority cost; demandTribute calls beginWar(...,'tribe') on refusal; beginWar charges only player declarations. | Charge WAR_COST for the predictable war-producing demand; show cost and enforce atomically. | M/P1 |
| F06 | Disbanded warriors disappear for 20 days without visible status. B | UX, not missing population. src/game/armies.ts: disbandArmy creates returningWarriors; src/game/occupation.ts: stepReturningWarriors restores them. armyRowModel attaches return status to surviving army rows, so the final disbanded army has none. | Independent returning-groups list with destination, people and days remaining. | M/P2 |
| F07 | Gathering status absent from map; inappropriate task controls. N, R | Partial UX defect. recruitArmy sets gatherDays=20; marchArmy and setArmyTask reject gathering armies. armyRowModel disables march but not every task rejected by core. armyLayer does not visibly distinguish gathering. | Map gathering indicator, clear remaining-day text and consistent action availability. | M/P2 |
| F08 | One day of war displays one month. V | Intended monthly accounting, misleading label. relations.ts: beginWar records warSince=monthsRun; warMonths subtracts month indexes; peaceError checks PEACE_MIN_MONTHS=6. | Show first eligible peace date and month-update semantics; retain existing balance. | S/P2 |
| F09 | Apparently excessive AI reinforcements. V | Not proven cheating. src/game/armyAi.ts: stepArmyAi recruits toward a population-based target and deducts population/wood; src/game/strength.ts: levy is 25% of population, not exact affordable additional recruitment. | Explain estimated versus actual reinforcement; test accounting. Avoid nerfing AI without evidence. Merge into F01. | M/P2 |

### Economy, progression and decisions

| ID | Finding / reporter | Classification and code evidence | Proposed resolution | Size / priority |
|---|---|---|---|---|
| F10 | Feast consumes resources at full authority. V | Confirmed. src/game/feast.ts: holdFeast clamps gain but always charges resources and cooldown. src/ui/actionChips.ts: feastBlocker checks only cooldown. ChroniclePanel displays fixed +6. | Block at cap; preview actual partial gain; preserve goal completion after a valid feast. | S/P1 |
| F11 | First building hard to discover; construction ETA hidden. N, R | UX. src/ui/goalTracker.ts: GoalTracker opens chronicle, not construction. ProvincePanel renders empty slots as small buttons. src/ui/buildMenu.ts: buildingSlotModel provides remaining time primarily through tooltip. | Guided first-granary action, visible construction countdown and resume-time cue. | M/P2 |
| F12 | Empty province has no direct settlement action. N | UX. ProvincePanel.setSettlerAction requires owned construction context. src/game/settlers.ts: settleTargetError requires adjacency to any owned land; canSendSettlers requires 15 emigrants plus 15 remaining. | Target-first settlement with eligible origins and route/cost preview; explain territorial adjacency. | M/P2 |
| F13 | Scout selection and auto/manual modes appear contradictory; exhausted scouts spam reminders. N, R | Confirmed UX gap. GameSession.lead sets order without opening scout panel or changing auto. sessionUnits.orderHintText omits scouts. scouts.ts: stepScouts disables auto when no route; Hud.watchScouts treats all idle manual scouts alike. | Explicit manual ordering state and exploration-exhausted state; suppress irrelevant reminders. | M/P2 |
| F14 | Trade costs/reasons detached from actions; stone unavailable. B, R | Confirmed UI defect plus legitimate scarcity. src/ui/tribeActions.ts: renderTribeActions appends shared trade chips and generic blocker below both buttons. tribeCardModel collapses several trade errors into generic reasons. diplomacy.ts: checkTrade validates actual stocks, attitude and cooldown. | Separate complete exchange rows and precise blockers; identify available suppliers among met tribes. | M/P2 |
| F15 | Population 250 and 400 goals visible simultaneously; peaceful recovery lacks decisions. V, R | Confirmed design weakness. src/game/goals.ts: activeGoals takes first three unfinished goals regardless of type or circumstances. | Show varied goal categories, no simultaneous population thresholds; prioritize actionable recovery objectives. | M/P2 |
| F16 | Land victory bar full at 3 provinces. N | Confirmed misleading progress. src/game/outcome.ts: gameOutcome requires MIN_OWN_LAND=15 and 50% share. src/ui/outcomeModel.ts: victoryPathView exposes share only; ChroniclePanel.victoryPath shows minimum in prose. | Display both counters and prevent full completion indication until both are satisfied. | S/P2 |
| F17 | Journal omits selected event option and contact identity. V | Confirmed partial data loss. src/game/choices.ts: resolveChoice records option, but ordinary choiceMade lacks tribe. src/ui/eventFeed.ts: eventMessage ignores option. | Record and display selected option and relevant tribe, preserving old saves. | M/P2 |
| F18 | Defectors event pauses for a single mandatory choice. V | Intended rule with needless interaction. choices.ts: defectors has one option; choiceOptions adds population; ChoiceModal renders all pending choices as required. | Auto-resolve forced arrival through existing effect pipeline; show meaningful notification. | M/P3 |
| F19 | Paused calendar hides year. V | Confirmed. src/ui/topBar.ts: TopBar.update replaces year with bar.paused. | Keep date visible and show pause separately. | S/P2 |
| F20 | Journal and Chronicle confused. N | UX. src/ui/logModel.ts exposes filtered events; chronicleModel.ts provides goals and selected historical events. | Distinct subtitles: event history versus goals and tribal development. | S/P3 |
| F21 | Goal "own a find" allegedly not awarded. R | Not reproduced; no demonstrated core defect. goals.ts: ownFind uses ownedFinds; finds.ts requires known find and ownership. settlers.ts checks goals on founding; economy.ts checks monthly. | Test discovered-find founding, conquest and delayed discovery; fix only reproducible failure. | S/P3 |

### Balance observations requiring more evidence

| ID | Finding / reporter | Code evidence and disposition | Size / priority |
|---|---|---|---|
| F22 | Fishing and farms dominate; granary not attractive initially. V, R | buildings.ts: buildingDef and granary; economy.ts: foodCap, report, monthlyFood. Starting stock and spare capacity make granary situational. Keep goal guidance, collect multi-seed data before retuning. | M/P3 |
| F23 | First-contact gift makes a decade-long pact too easy; hostile recovery expensive. V | relations.ts: pactError/proposePact; diplomacy.ts: applyContactChoice, stepAttitude, giveGift. Intentional diplomatic trade-offs; test alternate starts before changing pact duration/cost. | M/P3 |
| F24 | Stone scarcity, surplus wood, slow postwar recovery. B, R | diplomacy.ts: checkTrade; economy.ts: monthlyPop and materialCap; buildings.ts: buildingDef. Quarry works in novice run. Improve access information via F14/F15; defer systemic rebalance pending longer runs. | L/P3 |
| F25 | Disbanding permits population relocation. V | armies.ts: disbandArmy deliberately uses current province. Recruitment costs wood, time and production; not free migration. Preserve unless repeated abuse is demonstrated. | S/P3 |
| F26 | Victory too remote, late-game decisions scarce. B, R | outcome.ts: victoryProgress/gameOutcome; goals.ts: finite GOALS. Both current runs ended early. Improve F15/F16; require longer playtest before changing victory thresholds. | L/P3 |

## 4. Historical findings excluded from active fix scope

Verified fixes or implemented mechanics:
- Granary requires stone: buildings.ts now defines 50 wood, zero stone.
- Fixed authority ceiling: economy.ts authorityCap scales with province count.
- Single settler group globally: settlers.ts canSendSettlers limits by origin.
- No settlement target highlighting: settlerControl.ts settleMarks exists; novice confirmed it.
- No visible goals: GoalTracker is always visible.
- No idle-scout notification: Hud.watchScouts exists; remaining issue is F13.
- Passive neighbours: neighbourEvents.ts, relations.ts and armyAi.ts implement active neighbours.
- No tribe locating/sorting: NeighboursPanel and neighboursListModel implement both.
- Misleading tribute outcome prediction: tributeOutlook and demandTribute share tributeDecision.
  The old prediction defect is fixed; the remaining exploit is F05.
- No army merge / global army numbering: armyMerge.ts provides mergeArmies and nextOwnerNumber.
- Incorrect combat ratios: battleReasons.ts battleReasonLines derives actual start-size ratio.
- March while gathering: marchArmy rejects it; armyRowModel disables march.
- Recruitment camera jump: ArmyController.recruit no longer requests camera flight.
- Fractional tribute formatting: tribeSession.ts formatRelationFood.
- No food forecast: foodOutlook and foodForecastModel exist; remaining defect is F04.
- Scout exhaustion not announced: stepScouts emits mapExplored; remaining issue is F13.
- Missing construction ETA entirely: buildingSlotModel exposes it through tooltip; F11 improves visibility.
- Missing province sorting: provinceListPanel.ts now includes sorting.

Historical items not sufficiently reproduced, not declared fixed:
- Tooltip overlap/sticking, map label collisions, similar tribal names, headless toast timers.
- Top-bar wrapping: barLayout.ts has collision-handling code; verify at narrow resolutions.
- Esc behavior, exact food-number agreement, migration breakdown signs and town-tier feedback.
- Long-term resource saturation, shrine dominance, unrest frequency, late-game event variety.
- Old visual polish and performance concerns remain in existing project backlog.
Do not reopen broad historical complaints without a current reproduction.

## 5. Implementation briefs

### Mandatory contract for every implementer

Read CLAUDE.md, this plan, relevant source and existing tests before editing.
TypeScript strict + noUncheckedIndexedAccess; no any; keep files approximately <=450 lines.
src/sim and src/game must not depend on UI, DOM, Pixi, i18n or nondeterministic APIs
(Math.random, Date, performance.now, crypto, setTimeout, fetch, self).
src/game must also avoid lint-forbidden inexact Math functions.
All player-facing text belongs in src/i18n/ru.ts, through the existing t() interface.
Preserve existing translation modules imported by ru.ts; do not duplicate translation keys.
If ru.ts approaches its size limit, follow its existing split-dictionary structure.
Preserve deterministic simulation, save compatibility and existing gameplay unless stated.
Do not modify world generation or GEN_VERSION. Do not touch main.
UI: warm ink, restrained styling, no new decorative effects; read docs/visual-checklist.md.
Every task requires npm test, npm run lint and npx tsc --noEmit to pass.
For visual changes also provide before/after screenshots and a concrete browser check.
Use fresh implementer and separate reviewer. Fix Critical/Important findings before merging.
The controller owns decisions and integration; implementers must not edit unrelated files.

### T01 — Military strength and reinforcement clarity [F01,F09; P1; M]

Goal: remove contradictory military comparisons without changing combat balance.
Files: src/game/strength.ts, src/game/armyAi.ts (read; edit only if shared estimator needed),
src/ui/neighboursModel.ts, src/ui/tribeWindowModel.ts, src/ui/tribeWindow.ts,
src/ui/neighboursPanel.ts, src/i18n/ru.ts.
Implementation: derive displayed numbers and danger label from one comparable metric.
Separate ready and gathering warriors; explain militia and estimated additional recruitment.
Do not describe raw levy() as guaranteed recruits; account for existing forces and limits,
or explicitly mark it as a rough population-based estimate.
Ensure sorting labels correspond to actual sort metrics.
Tests: tests/ui/neighboursModel.test.ts, tests/ui/tribeWindowModel.test.ts,
tests/game/armyAi.test.ts, tests/game/warPolish.test.ts.
Acceptance: equal comparable strengths show equal; 49 versus 55 cannot show enemy much stronger
on the same metric; gathering and recruitment estimates are separately understandable.
Conflict: T04, T08, and all tasks changing ru.ts.

### T02 — Occupation warning and stale progress [F02,F03; P1; L]

Goal: warn before losing settlements and eliminate stale occupation bars.
Files: src/game/occupation.ts, src/game/armies.ts, src/ui/armySession.ts,
src/ui/sessionStep.ts, src/ui/gameSession.ts, src/ui/armyControl.ts,
src/ui/armyPanel.ts, src/ui/armyPanel.css, src/ui/hud.ts, src/render/armyLayer.ts,
src/i18n/ru.ts; new src/ui/threatAlerts.ts if needed.
Implementation: detect first valid occupation of player-owned land using live occupation state.
Show province, remaining days and map emphasis; retain warning until resolved.
Provide invasion auto-pause preference, enabled by default; keep preference in UI layer.
Interrupt multi-day stepping at the actual warning tick and synchronize the clock.
Fix explicit hidden CSS and clear obsolete progress data; verify the reported 19/20 case.
Do not create repeated pauses for the same continuous occupation or reveal fogged enemy armies.
Tests: tests/game/occupation.test.ts, tests/ui/armyUi.test.ts,
tests/ui/armyRender.test.ts, new tests/ui/threatAlerts.test.ts.
Acceptance: at x30 player gets a warning before capture; pause occurs on the correct tick;
capture, retreat or cancellation clears the warning; completed bar is not rendered.
Conflict: T03, T05, T06, T07 and all tasks changing ru.ts.

### T03 — Food forecast and recruitment risk [F04; P1; L]

Goal: show the economic consequences of raising armies before the player commits.
Files: src/game/economy.ts, src/game/foodOutlook.ts, src/game/breakdown.ts,
src/ui/wayModel.ts, src/ui/resourceBar.ts, src/ui/hud.ts, src/ui/sessionView.ts,
src/ui/sessionStep.ts, src/ui/gameSession.ts, src/ui/armyControl.ts,
src/ui/provincePanelModel.ts, src/ui/provincePanel.ts, src/i18n/ru.ts.
Implementation: thread live player warrior count through monthly balance and food forecast.
Use the same consumption and production rules as stepEconomy; do not invent a second model.
Preview recruitment using the resulting province population and resulting army consumption.
Show population removed, food-balance change and approximate first shortage month.
Add persistent starvation-risk warning and optional auto-pause before the predicted shortage.
Reuse T02 alert/clock integration; avoid repeated pauses while risk remains unchanged.
Forecast must be described as conditional on current conditions, not guaranteed survival.
Tests: tests/game/economy.test.ts, tests/game/breakdown.test.ts,
tests/ui/seasonFood.test.ts, tests/ui/resourceBar.test.ts, tests/ui/armyUi.test.ts.
Acceptance: recruiting 30 warriors changes the forecast consistently with simulation;
warning is visible without hover; high-speed stepping cannot silently skip first risk alert.
Conflict: T02, T05, T06, T07, T08, T09 and ru.ts.

### T04 — Tribute loophole and peace timing [F05,F08; P1; M]

Goal: remove free offensive-war initiation and make peace eligibility explicit.
Files: src/game/relations.ts, src/ui/tribeWindowModel.ts, src/ui/actionChips.ts,
src/ui/tribeWindow.ts, src/ui/tribeSession.ts, src/ui/neighboursModel.ts, src/i18n/ru.ts.
Implementation: if tributeDecision predicts refusal followed by war, require WAR_COST.
Show that cost before action; deduct exactly once on execution; reject insufficient authority
without changing attitude, events or relations. Leave genuine AI declarations free.
Keep accepted and peaceful-refusal demands under their current rules.
Display first eligible peace month/year using warSince and PEACE_MIN_MONTHS.
Do not change existing monthly peace timing, truce duration or tribute balance.
Tests: tests/game/relations.test.ts, tests/game/relationSession.test.ts,
tests/game/warPolish.test.ts, tests/ui/tribeWindowModel.test.ts.
Acceptance: guaranteed-war demand costs the same 10 authority as declaration;
low authority blocks it; June 30 declaration displays the actual December eligibility date.
Conflict: T01, T08, T09 and ru.ts.

### T05 — Gathering and returning warriors [F06,F07; P2; M]

Goal: make all stages of military mobilization and demobilization visible.
Files: src/game/armies.ts, src/game/occupation.ts (read unless defect confirmed),
src/ui/armyControl.ts, src/ui/armyPanel.ts, src/ui/armyPanel.css,
src/ui/sessionUnits.ts, src/ui/sidePanels.ts, src/render/armyLayer.ts, src/i18n/ru.ts.
Implementation: render returningWarriors independently from existing army rows.
Show count, destination, remaining days; update even with zero active armies.
Explain capture-related loss of returning groups consistently with existing rules.
Expose gathering status on map and panel; disable task commands rejected by core.
Preserve intentional recruitment, disbanding and population relocation mechanics.
Tests: tests/game/armies.test.ts, tests/game/occupation.test.ts,
tests/ui/armyUi.test.ts, tests/ui/armyRender.test.ts, tests/game/save.test.ts.
Acceptance: disband final army of 19; status appears immediately, counts down and disappears
when 19 people return after 20 days. Gathering indicator clears when army becomes ready.
Conflict: T02, T03, T06, T07 and ru.ts.

### T06 — Discoverable construction and settlement [F11,F12; P2; M]

Goal: let a first-time player build and expand without guessing interaction order.
Files: src/ui/goalTracker.ts, src/ui/hud.ts, src/ui/buildMenu.ts,
src/ui/provincePanel.ts, src/ui/provincePanelModel.ts, src/ui/provincePanel.css,
src/ui/settlerControl.ts, src/ui/sessionUnits.ts, src/ui/gameSession.ts, src/i18n/ru.ts.
Implementation: expose a contextual first-granary hint and direct construction guidance.
Show remaining construction months outside tooltip; suggest resuming time after ordering.
Add settle action on explored eligible unowned land with selectable departure settlements.
Use canSendSettlers, settleTargetError and actual findPath; show blocked origins and reasons.
Preserve origin-first workflow, territorial adjacency, costs, population and travel rules.
Do not add a mandatory tutorial or automatically spend resources.
Tests: tests/ui/buildMenu.test.ts, tests/ui/provincePanel.test.ts,
tests/ui/settlerControl.test.ts, tests/game/settlers.test.ts.
Acceptance: fresh player finds granary and sees its three-month ETA; adjacent 17-person
origin is correctly blocked while a reachable distant eligible origin can send settlers.
Conflict: T02, T03, T05, T07 and ru.ts.

### T07 — Scout interaction and exhaustion [F13; P2; M]

Goal: distinguish automatic exploration, manual orders and exhausted exploration.
Files: src/game/scouts.ts, src/ui/scoutPanel.ts, src/ui/scoutControl.ts,
src/ui/sessionUnits.ts, src/ui/gameSession.ts, src/ui/hud.ts, src/i18n/ru.ts.
Implementation: selecting a scout exposes its panel or a visible contextual order hint.
Make manual-order intent explicit; successful manual order disables auto.
Canceling a manual order must not silently change the previous automatic mode.
Distinguish lack of reachable unexplored land from ordinary idle status.
Suppress repeated idle reminders for exhausted scouts; allow manual control and renewed auto
if reachable unexplored territory becomes available. Do not reveal hidden map information.
Tests: tests/game/scouts.test.ts, tests/ui/scoutControl.test.ts,
tests/ui/scoutPanel.test.ts, tests/ui/eventFeed.test.ts.
Acceptance: click auto scout, understand manual target mode, issue/cancel orders;
exhaustion shows a clear status without repeating useless reminders every 91 game days.
Conflict: T02, T03, T05, T06 and ru.ts.

### T08 — Trade clarity and accessible suppliers [F14; P2; M]

Goal: explain every diplomatic exchange and help players find materials.
Files: src/game/diplomacy.ts, src/ui/neighboursModel.ts, src/ui/neighboursPanel.ts,
src/ui/tribeWindowModel.ts, src/ui/tribeActions.ts, src/ui/neighboursPanel.css,
src/ui/actionChips.ts, src/i18n/ru.ts.
Implementation: show each trade's input, actual output and specific disabled reason together.
Use tradeMaterialAmount and tradeError, including surplus-price and storage-cap effects.
Distinguish lack of partner stock, insufficient relations, cooldown and player food shortage.
Show nearest currently eligible met supplier; distinguish unavailable from unknown suppliers.
Do not expose unmet tribes, change rates, generate free stone or relax diplomatic requirements.
Tests: tests/game/diplomacy.test.ts, tests/ui/neighboursModel.test.ts,
tests/ui/tribeWindowModel.test.ts, tests/ui/actionChips.test.ts.
Acceptance: no orphan cost/reason labels; 60 food exchange shows actual material received;
stone scarcity has an actionable explanation even when no known supplier can trade.
Conflict: T01, T04, T09 and ru.ts.

### T09 — Chronicle, goals and feast [F10,F15,F16,F20,F21; P1/P2; M]

Goal: prevent wasteful feasts and provide honest, varied progression feedback.
Files: src/game/feast.ts, src/game/goals.ts, src/game/finds.ts (read),
src/ui/actionChips.ts, src/ui/chroniclePanel.ts, src/ui/chronicleModel.ts,
src/ui/goalTracker.ts, src/ui/outcomeModel.ts, src/i18n/ru.ts.
Implementation: introduce shared feast validation and effective authority gain.
At full authority reject without spending resources or cooldown; at partial cap show exact gain.
Keep three active goals, but select distinct categories where possible.
Reuse existing goal IDs and predicates; prioritize feasible construction, settlement and finds.
Do not create new save-dependent objectives or change rewards in this pass.
Display both ownLand/MIN_OWN_LAND and landShare/landTarget; both required for completion.
Clarify Chronicle versus Journal. Test ownFind on settlement and conquest before changing it.
Tests: tests/game/feast.test.ts, tests/game/goals.test.ts, tests/game/finds.test.ts,
tests/ui/midgameUi.test.ts, tests/ui/chronicleModel.test.ts, tests/ui/outcomeModel.test.ts.
Acceptance: 90/90 feast blocked; 88/90 previews +2; no duplicate population thresholds;
3/15 at 60%/50% visibly remains incomplete; valid owned-find goal rewards only once.
Conflict: T03, T04, T06, T08 and ru.ts.

### T10 — Journal decisions and paused calendar [F17,F19; P2; M]

Goal: retain context of past decisions and keep the calendar readable while paused.
Files: src/game/choices.ts, src/game/events.ts, src/game/save.ts,
src/ui/eventFeed.ts, src/ui/logModel.ts, src/ui/topBar.ts, src/ui/topbar.css, src/i18n/ru.ts.
Implementation: include selected option in journal text; preserve optional tribe ID for first contact.
Use existing event option index, localized option names and tribeNameById.
Update strict save-event validators; old events lacking tribe information remain readable.
Keep day, month and year visible at all speeds; put pause label beside existing pause control.
Do not change event effects, calendar rules or existing pause behavior.
Tests: tests/game/choices.test.ts, tests/game/save.test.ts,
tests/game/restoreNeighbourChoice.test.ts, tests/ui/eventFeed.test.ts,
tests/ui/logModel.test.ts, tests/ui/topBar.test.ts.
Acceptance: journal identifies first-contact gift recipient and selected stranger option;
legacy saves load; paused and running calendar show the same year.
Conflict: all tasks changing ru.ts.

## 6. Execution order and integration

Recommended order: T01 → T02 → T03 → T04 → T05 → T06 → T07 → T08 → T09 → T10.
All tasks share the localization entry point; default to serial implementation.
Parallel execution is permitted only after controller assigns disjoint write sets,
including translation dictionaries, shared tests and CSS.
Never parallelize tasks with an unresolved shared-file conflict listed above.
T02 must precede T03 so both alerts use one clock-interruption mechanism.
T03 must precede T05/T06; T01 and T04 must precede T08.
If any task exceeds its stated file scope, notify controller before expanding it.

## 7. Stage acceptance

- Full suite: npm test && npm run lint && npx tsc --noEmit && npm run build.
- Existing century, midgameBalance and longGame simulations remain green.
- Replay the novice path (report docs/feedback/2026-12-12-playtest-novice.md): construction, scouting, settlement, recruitment and winter warning.
- Replay the veteran path (report docs/feedback/2026-12-12-playtest-veteran.md): strength comparison, invasion, tribute refusal, peace, disband and feast.
- Verify alerts at x1, x10 and x30; no skipped simulation days, repeated pauses or stale panels.
- Verify old version-11 saves, save/reload during gathering, occupation and warrior return.
- Run at least one extended peaceful game and one war-heavy game through a final outcome.
- Record actual duration, victory progress, resource bottlenecks and recovery decisions.
- Capture before/after screenshots and review against docs/visual-checklist.md.
- Final whole-branch review; resolve Critical/Important findings.
- Update docs/PLAN.md, docs/PROGRESS.md and stage decisions with verified results.
- Defer unproven P3 balance changes until after the author's live playtest.
- Milestone 3 begins only after milestone 2 is accepted by the author.