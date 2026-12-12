# Stage 2.6 — Second Code Review

Path: docs/superpowers/reviews/2026-12-13-stage-2-6-rereview.md
Date: 2026-12-13
Branch: stage-2-6-playtest
Reviewed commit: a840e69
Parent: 23b8ef5
Verdict: REQUEST CHANGES

## Scope

Compared all 26 changed files and inspected relevant surrounding code.
Verified that a840e69 is the current branch head.
Read CLAUDE.md again and checked the previous review's eleven findings.

The claim that I01–I06 were not bugs is unsupported by the implementation.
Several fixes are valid, but others introduce regressions.

## Previous findings

| ID | Status | Evidence at a840e69 |
|---|---|---|
| I01 | PARTIAL | tribeWindowModel.ts:135,182 now uses shared peaceTributePayer. However, relations.ts:148-151 and 291 introduce N01/N02. |
| I02 | FIXED | gameSession.ts:378-380 calls toggleScoutOrder; sessionUnits.ts:25-26 cancels matching orders; gameSession.ts:446 supplies the scout roster. |
| I03 | FIXED | occupation.ts:331-334,380-381 registers and validates occupationWarning. Existing save.ts world-reference validation now applies. Tests cover invalid references. |
| I04 | FIXED | economy.ts:302-305, choices.ts:163-165,276, sessionStep.ts:115-116 and sessionView.ts:105 carry warrior consumption into hardWinter eligibility and text. |
| I05 | PARTIAL | provincePanel.ts:232-236 adds persistent rejection feedback. However, settlerControl.ts:127-131 focuses detached elements. Error routing also introduces N04. |
| I06 | PARTIAL | goals.ts:74-84 now checks ownership and busy origins, but incorrectly requires the eligible origin itself to border the target. Ownership context also becomes stale. |
| M01 | PARTIAL | occupation.ts:94-97 stops generating outgoing warnings. Existing v11 warnings with by=1 still display a fictitious tribe through eventFeed.ts:245-248. |
| M02 | FIXED | gameSession.ts:440,474 cancels timers; settlerControl.ts:226-243 prevents replacement of unrelated messages. See N04 for the separate routing defect. |
| M03 | FIXED | threatAlerts.ts:112-115,155-159 retains and disposes both handles. Hud.dispose delegates correctly. main.ts:155 creates one page-lifetime session; no repeated construction is demonstrated. |
| M04 | NOT FIXED | gameSession.ts grew from 485 to 495 lines. Extraction was omitted. |
| M05 | NOT FIXED | tests/ui/logModel.test.ts:40-48 remains unchanged and omits numerous event variants. |

Summary: 4 fixed, 5 partially fixed, 2 not fixed.

## New regressions introduced by a840e69

- N01 — Important — relations.ts:148-151, peaceTributePayer:
  Both effective strengths equal to zero now produce payer='player'.
  Previously equal strengths never produced a payer. Restore equality rejection.

- N02 — Important — relations.ts:291-292, resolveRelationChoice:
  Incoming tribute offers now use the stricter outgoing-offer threshold.
  At enemy strength 75% of player strength, an existing incoming offer is
  consumed without peace. Preserve the previous symmetric 80% acceptance rule.

- N03 — Important — goals.ts:82-84, activeGoals:
  A 17-person border village and a reachable 50-person inland village no
  longer qualify for expansion guidance, although sendSettlers permits it.
  Check land connectivity between eligible origins and free territorial borders.

- N04 — Important — sessionUnits.ts:81 and gameSession.ts:409-411:
  Both settlement workflows now write to both error surfaces.
  A target-first rejection can overwrite an unrelated active scout hint.
  An origin-first rejection can leave a stale departure error in the panel.
  Route errors according to the initiating workflow.

- N05 — Minor — tribeWindowModel.ts:89-90:
  ownH and otherH became unused after the payer-helper change.
  Remove them; the configured TypeScript ESLint recommended rules reject unused variables.

## Additional integration defects found during re-review

- Important — gameSession.ts:245-251; sidePanels.ts:172-177:
  AI territorial changes without a player economy update leave goal ownership
  context stale. Refresh HUD and Chronicle ownership together.
- Important — choiceModal.ts:90; tribeSession.ts:129-131:
  Incoming peace preview still omits armies although execution includes them.
  Pass the actual army roster to both paths.
- Minor — gameSession.ts:417,438-439,330:
  A successful target-first departure while paused and without an active map
  order does not immediately redraw its settler marker.

## Correction patch

Extracts SessionOrders as a cohesive module and reduces GameSession to 450 lines.
Preserves deterministic simulation and v11 save compatibility.
Restores focus after mounting the replacement controls.
Preserves existing incoming/outgoing tribute thresholds.
Adds regression coverage for negotiation boundaries, distant settlement,
legacy warnings, exhaustive event classification and order lifecycle.

No generation changes, new save version, or balance redesign.
Existing unrelated approximate file-length overruns are left untouched.

## Verification limitations

Static review and patch preparation through GitHub only. The local Graphify
report and executable checkout are unavailable; direct Git access failed.
The diff was constructed against fetched a840e69 source with three-line
context. Actual git apply --check, tests, lint, types and browser checks
remain unexecuted. No repository files were written or committed.

Do not approve until the patch applies and all mandatory checks pass.