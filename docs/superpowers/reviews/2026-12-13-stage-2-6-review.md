# Stage 2.6 — Code Review

Path: docs/superpowers/reviews/2026-12-13-stage-2-6-review.md
Date: 2026-12-13
Repository: LazerProOk1/glowing-octo-fishstick
Branch: stage-2-6-playtest
Reviewed commit: 214ff0f
Parent: cad6f6e
Verdict: REQUEST CHANGES

## 1. Review summary

The commit substantially implements all ten tasks. Most changes follow the
existing architecture and preserve the intended simulation rules.

However, several integration defects remain. Passing unit tests do not establish
that the new UI behaves correctly when connected to the actual game session.

Findings: 0 Critical, 6 Important, 5 Minor.

Recommendation: one focused correction wave before the author's playtest.
No architectural rewrite or broad balance changes are necessary.

Review scope:
- Read CLAUDE.md and the complete stage 2.6 implementation plan.
- Compared 214ff0f against cad6f6e: one commit, 95 changed files.
- Inspected per-file patches and relevant surrounding source code.
- Line references below refer to 214ff0f unless stated otherwise.
- Static review only. Tests, lint and TypeScript checks are reported green by the author.
- Browser checks, performance measurements and actual legacy-save replay were not run.
- The local, git-ignored Graphify report was unavailable.
- No repository files were modified.

## 2. Task-by-task acceptance

| Task | Status | Acceptance assessment |
|---|---|---|
| T01 — Military strength | Complete | Comparable ready-strength metrics, consistent danger labels, separate gathering and reinforcement estimates. AI accounting tests added. |
| T02 — Occupation warning | Partial | Persistent countdown, default auto-pause and exact interruption tick implemented. Progress reset and hidden-state fixes present. New warning event has validation and presentation defects. |
| T03 — Food forecast | Partial | Army-aware HUD forecast, recruitment preview and persistent warning implemented. Hard-winter event forecast remains army-blind. |
| T04 — Tribute and peace | Partial | Authority loophole closed; June 30/December 1 timing tested. Peace-with-tribute preview can identify the wrong payer. |
| T05 — Gathering and returning | Complete | Independent returning-groups list, countdown, gathering indicator and command restrictions implemented. Final-army return tested. |
| T06 — Construction and settlement | Partial | Granary guidance, visible ETA and distant eligible departures implemented. New departure controls have lifecycle and rejection-feedback problems. |
| T07 — Scouts | Partial | Manual routing, fog restrictions, exhaustion and reminder suppression implemented. The actual Cancel button does not cancel. |
| T08 — Trade | Complete | Individual exchange rows, actual stored amounts, specific blockers and known-supplier search implemented. |
| T09 — Chronicle and goals | Partial | Feast validation, partial gain, victory counters and ownFind tests implemented. Goal selection can prioritize impossible expansion. |
| T10 — Journal and calendar | Complete | Selected options, first-contact recipient, optional legacy fields and separate pause indicator implemented. |

Complete means the implementation satisfies its principal functional requirements
under static inspection. Mandatory browser acceptance remains unverified.

## 3. Important findings

### I01 — Peace-with-tribute preview can promise the opposite outcome [T01/T04]

Files:
- src/ui/tribeWindowModel.ts:89-90, 133-141, 176-181 — tribeWindowModel
- src/game/relations.ts:132-158, 181-185 — powerPair, weakerPayer, offerPeace

The preview determines the tribute payer using ready warriors only.
The actual negotiation includes gathering warriors. The model already computes
the correct total negotiation strengths but does not use them for this note.

Scenario: both sides have 100 civilians and one settlement. The player has
40 gathering warriors; the opponent has 10 ready warriors.
Ready strengths are 10.5 versus 21; negotiation strengths are 52.5 versus 21.
The UI says the player will pay tribute, but the opponent actually pays.

Fix: expose a shared pure peace-tribute outcome helper from relations.ts.
Use it for validation, execution and preview. Do not duplicate payer thresholds.
Test both payer directions with gathering warriors changing the result.

### I02 — Scout Cancel button does not cancel manual ordering [T07]

Files:
- src/ui/scoutPanel.ts:58-70, 91-96 — ScoutPanel.update/createRow
- src/ui/gameSession.ts:376-378, 430-443 — lead, setOrder
- src/ui/sessionUnits.ts:24-28 — orderHintText

The scout panel changes the manual-order button to Cancel, but its callback
still invokes lead(). lead() always creates another scout order.
setOrder() compares object identity, not order kind and scout ID.

Scenario: enable auto exploration, enter manual ordering, then click Cancel.
The scout remains in manual target-selection mode. Clicking the map can
subsequently issue an unintended order and disable automatic exploration.

Additionally, GameSession calls orderHintText(order) without the scout roster.
The map-only hint therefore omits the explanation that a successful manual
order disables auto while cancellation preserves it.

Fix: toggle the existing order when its kind and scout ID match.
Pass the current scout roster into orderHintText().
Test actual controller callbacks rather than manually updating ScoutPanel.

### I03 — New occupationWarning events bypass strict save validation [T02/T10]

Files:
- src/game/occupation.ts:94-97, 331-333, 364-380
- src/game/save.ts:168-182, 372-384 — validEvent, validSaveNeighboursForWorld
- src/ui/eventFeed.ts:245-248 — eventMessage
- src/game/names.ts:23-48 — provinceName

occupationWarning is emitted and rendered but is missing from ARMY_EVENT_KINDS
and validArmyEvent(). It consequently falls through the generic event validator
and bypasses world-specific province and owner checks.

Scenario: a damaged v11 save contains an occupationWarning with a nonexistent
province, missing attacker or negative tick. The validator can accept it.
A very large province ID causes provinceName() to generate names up to that ID,
potentially freezing the game when the journal is displayed.

Fix: register the new event and validate its exact fields, nonnegative tick,
province ID and attacker owner ID. Apply existing world-reference validation.
Test valid round trips and malformed/missing/out-of-range fields.

### I04 — Army-aware food forecast is inconsistent in hard-winter events [T03]

Files:
- src/game/economy.ts:302-305 — foodForecast
- src/game/choices.ts:160-164, 257-275 — hardWinter eligibility, choiceVars
- src/ui/sessionStep.ts:114-115 — rollChoice

The HUD and recruitment forecasts include army consumption, but foodForecast()
still calls foodProjection() without warrior count. The hardWinter event uses
this civilian-only forecast both for eligibility and its displayed estimate.

Scenario: a large standing army will exhaust food next month, while civilians
alone could survive several months. The HUD warns of imminent shortage, but
the hard-winter decision is either excluded or reports a different estimate.

Fix: thread an optional player-warrior count through the forecast and choice
context. Use the same estimate in the event dialog. Explicitly decide whether
hardWinter eligibility should remain civilian-only to preserve event balance.
Add a winter fixture where army consumption changes the shortage month.

### I05 — Target-first settlement controls are unstable during simulation [T06]

Files:
- src/ui/provincePanel.ts:124-142, 216-226 — ProvincePanel.update
- src/ui/settlerControl.ts:88-122, 220-225 — renderSettleDeparture, rejectText
- src/ui/gameSession.ts:129-134, 243-249, 397-410
- src/ui/sessionUnits.ts:59-64, 90-114 — resolveOrderClick, trySendSettlers

Every neutral-province update recreates the radio inputs and Send button.
Unlike construction, recruitment and diplomacy controls, their focus is not
preserved. The selected origin is remembered, but the DOM nodes are replaced.

Scenario: while playing at high speed, select an origin with the keyboard.
A simulation refresh removes the focused input before the player confirms.

A rejected target-first action also routes its error to the map-order hint.
When no map order is active, that hint is hidden. Live validation prevents
incorrect spending, but the player receives no visible failure explanation.

Fix: reuse departure controls or restore focus by stable origin/action keys.
Return typed rejection information to the target-first panel and render it
there. Keep authoritative execution-time validation.
Add an interactive test with refreshes between origin selection and confirmation.

### I06 — Goal feasibility ignores occupied targets and busy departures [T09]

Files:
- src/game/goals.ts:66-84 — activeGoals
- src/game/settlers.ts:24-51 — settleTargetError, canSendSettlers
- src/ui/chronicleModel.ts:35-36 — goalViews

activeGoals() treats any productive neighboring land not owned by the player
as a potential settlement target. It receives neither actual ownership nor
settler groups, and calls canSendSettlers(eco, [], id).

Scenario: all neighboring productive provinces belong to known rival tribes,
or every eligible settlement already has a travelling settler group.
Expansion is still promoted as an immediately feasible peaceful objective.

Fix: supply the relevant visible ownership and active-settler context.
Reuse settlement validation and distinguish potential from actionable goals.
Do not expose information about unknown tribes through goal prioritization.
Test an occupied frontier and a frontier with all departures busy.

## 4. Minor findings

### M01 — Occupation warning can attribute the player's conquest to a fictitious tribe [T02]

src/game/occupation.ts:94-97 emits occupationWarning for either attacker.
src/ui/eventFeed.ts:245-248 formats both cases as capture by a named tribe.
src/ui/tribeSession.ts:37-42 — tribeNameById has no special handling for owner 1.

Scenario: the player's army reaches 19/20 occupation days. The journal
describes the imminent conquest using a generated neighbour name.

Fix: restrict invasion warnings to enemy occupation of player land, or use
separate localized messages for incoming and outgoing occupation.
The persistent ThreatMonitor already handles incoming threats correctly.

### M02 — Settlement rejection timer can overwrite a subsequent order hint [T06/T07]

src/ui/settlerControl.ts:220-225 — SettleMode.rejectText
src/ui/gameSession.ts:430-443, 452-466 — setOrder, clearUnits

The rejection timer restores the generic settler hint whenever the shared
hint element is visible. It does not check the currently active order.

Scenario: reject a settlement target, then enter scout ordering within 3.5
seconds. The pending timer replaces the scout instructions with settler text.

Fix: cancel the timer on order changes and session reset, or use an order
generation token. Test with fake timers and different consecutive order types.

### M03 — Threat alert listeners lack an explicit disposal path [T02/T03]

src/ui/threatAlerts.ts:106-112, 146-149 — constructor, reset

ResizeObserver and window resize listener are installed but never removed.
Reset only clears alert state. Reusing the same session does not accumulate
listeners, so an ordinary new-game leak is not demonstrated.

Scenario: disposing and recreating the HUD leaves its old alignment callback
registered on window and its observer attached.

Fix: retain both handles and provide disposal where the HUD is destroyed.
Do not disconnect persistent observers during normal game reset.

### M04 — File size rule exceeded

src/ui/gameSession.ts:1-485 grew from 451 to 485 lines.
src/game/save.ts grew from 454 to 461; armies.ts from 454 to 456;
src/i18n/ru.ts from 473 to 475.

The latter files already exceeded the approximate limit in the parent.
gameSession.ts has the clearest new maintainability debt.

Fix: extract cohesive order/selection orchestration from GameSession.
Move additional save validation and translation entries into existing
appropriate modules. Avoid unrelated mechanical refactoring.

### M05 — Event classification test is not exhaustive

tests/ui/logModel.test.ts:40-48 claims to cover every event kind, but its
manually maintained array omits occupationWarning and several army events.

Scenario: adding a new GameEvent variant does not require updating this test.
It remains green without exercising the new event.

Fix: use an exhaustive typed event-fixture record and verify formatting,
filter membership and key-event policy for every variant.

## 5. Simulation, saves and architectural assessment

- No confirmed nondeterministic simulation regression found in reviewed changes.
- Tribute decisions retain seeded RNG and charge authority atomically.
- Daily clock interruption stops at the actual processed day and clears carryMs.
- Pending choices and newly reached outcomes also interrupt multi-day stepping.
- Missing v11 Scout.exhausted is accepted and behaves as ordinary idle.
- Missing first-contact tribe and tribeName fields remain valid legacy data.
- Gathering and returning-warrior progress survive the new round-trip tests.
- New occupationWarning validation remains incomplete (I03).
- No new forbidden DOM imports, Math.random, Date or any usage identified in game changes.
- Split translation dictionaries comply with the explicit plan exception.
- No world-generation or GEN_VERSION changes identified.

## 6. Remaining work and stage acceptance

- T02: correct warning serialization and incoming/outgoing event presentation.
- T03: reconcile army-aware hard-winter estimates.
- T04: unify tribute-peace preview and execution.
- T06: stabilize departure controls and display execution failures.
- T07: implement real cancellation and correct contextual instructions.
- T09: incorporate real expansion feasibility.
- Fix shared hint timer lifecycle and reduce GameSession size.
- Strengthen integration tests, especially actual scout cancellation, tribute payer,
  settlement focus, and computed CSS visibility of completed occupation bars.
- Replay real parent-version v11 saves, including occupation and warrior return.
- Complete browser checks at x1, x10 and x30, novice/veteran replay, extended games,
  production build, screenshots and stage documentation updates.

F18 and F22–F26 are not mandatory T01–T10 implementation requirements.
Their omission is not a defect in this commit.

Final decision: resolve all six Important findings before stage 2.6 sign-off.