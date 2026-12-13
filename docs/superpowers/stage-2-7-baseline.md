# Stage 2.7 — T01 baseline

Base: 7cc5411a00eda05791e526445d76595d98f09e27 (stage-2-6-playtest).
The accepted specification is currently local to the author.

## Command and state boundaries

- `ProvinceEco.pop` counts resident civilians only. `totalPop` is not a census.
- `Army.warriors` counts detached people (including gathering armies).
- `Economy.returningWarriors` contains detached demobilising people.
- Each `Settlers` record represents SETTLER_POP people, outside local pop.
- Scouts cost one person on hire. Their lifecycle is separate from army and
  settler records; review it before introducing a general population ledger.
- Current commands return new state or an error string. UI adapters must
  commit successful results only; previews must not mutate stocks or people.
- `GameSession.build` delegates to `startBuilding`; AI also uses that command.
- Ownership is derived from player/tribe Economy.provinces, not visibility.
  Mutations occur on founding, border dispute choices, occupation and
  secession. Audit each transfer before adding new territorial commands.
- `stepDay` in src/ui/sessionStep.ts is shared by the browser and game tests.
  It runs monthly economy, settlers/scouts, neighbours, secession,
  diplomacy/choices, army day, army AI, then stats/outcome. `stepDays`
  and `stepSessionClock` call this same pipeline; do not add a second clock.
- Economy stock values are hundredths; population, day ticks and slot
  indices are integers. Building prices in BuildingDef are whole units.

## Existing limitations (not fixed by T01)

- Disbanding can relocate warriors; returning groups may disappear if their
  destination is lost. Settlement failure can lose people if home is lost.
- Capture, raids, disease and starvation explicitly change headcounts.
  Secession has legacy minimum resource grants. Do not assert global
  conservation across those operations until their policies are revised.
- T01 fixtures establish conservation only for successful ordinary military
  recruitment/return and settler departure/founding on an uninterrupted route.
- Construction currently uses monthly slot counters; AI serialises building
  across its whole territory while the player can build in multiple provinces.
- T02 will introduce daily work while retaining the legacy province card's
  slot display; T03 will replace that UI.

## Verification

The connector can read/write GitHub files but cannot execute npm or graphify.
The source is not cloned locally and network access to GitHub from the shell
is unavailable. Baseline npm test, lint and tsc were not run here. The
combined-status endpoint returned no statuses for the exact base commit;
this is not evidence of passing checks. Run all three checks on checkout.
