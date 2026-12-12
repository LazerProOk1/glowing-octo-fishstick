# Stage 2.2 — Relations (peace, war, pacts, tribute)

Spec §8 2.2 + author's overnight brief (2026-12-08: "all of milestone 2, with useful things so it isn't boring"). Armies arrive in 2.3; until then war is fought by **raids**. Branch `stage-2-2-relations`. Units: hundredths.

## A. Game (src/game/relations.ts, strength.ts, raids.ts, + tribes/diplomacy/save)
1. **Strength.** `warriors(eco) = floor(totalPop × 15 / 100)` (able fighters, no separate unit yet); `strength(eco) = warriors × (100 + 5 × min(provinces, 10)) / 100`. Danger word vs player: ratio ≥ 1.5 «намного сильнее», ≥ 1.1 «сильнее», > 0.9 «равны», > 0.6 «слабее», else «намного слабее».
2. **Relation state** per tribe toward the player: `relation: 'peace' | 'war' | 'truce'` (+ `truceUntil`), optional `pactUntil` (non-aggression), optional `tribute: { payer: 'player' | 'tribe', food: number /* per month */, until: number }`. AI↔AI: `tribe.wars: number[]` (ids at war), `tribe.allies: number[]`.
3. **Attitude memory.** `tribe.memory: { reason: MemoryReason, value: number, month: number }[]` (last 12). Every attitude change from gifts, trade, contact choice, show strength, border friction (aggregated monthly), neighbour events, war, peace, tribute, pact is recorded with its reason. UI shows it; attitude math unchanged.
4. **Declare war** (player): costs 10 authority; not during pact or truce; attitude → min(attitude, −60), grudge +20; every other met tribe attitude −5 («зачинщик войны»). AI declares war on the player when attitude ≤ −50, shared border, no pact/truce, and strength ≥ 1.2 × player's; also when allied tribe is at war with the player (joins).
5. **Raids (monthly during war, both directions)** for each pair of bordering provinces at war (max 3 raids per side per month): chance% = clamp(30 × attacker strength / defender strength, 5, 60) by seeded draw; success: defender province loses min(5 %, 10) people (killed/taken: half join attacker's nearest province) and 8 % of defender tribe food (attacker gains half). Events per successful raid against or by the player (grouped monthly).
6. **Peace.** After 6 months of war either side may offer: white peace (truce 24 months), or tribute peace: the weaker (by strength ratio ≤ 0.8) pays 5 % of its monthly food production (min 10 food) per month for 36 months; AI accepts player's offer if: white peace when war ≥ 12 months or AI weaker; tribute-to-player when AI strength ≤ 0.7 × player; AI offers player peace by the same rules (as a choice). War exhaustion: each month at war −0.5 authority for the player.
7. **Pact.** `proposePact`: attitude ≥ 20, costs 15 authority, lasts 120 months; AI never declares war during it; breaking it isn't possible in 2.2.
8. **Demand tribute** (in peace): player strength ≥ 1.5 × tribe → tribe pays 3 % food production monthly for 24 months, attitude −25 (memory «дань»); if tribe strength > 0.7 × player it refuses → attitude −15, 50 % chance it declares war.
9. **AI↔AI.** Monthly per bordering AI pair: war if attitude-proxy (seeded hostility) and strength ratio ≥ 1.3; raids between them (same rules); peace after 12–36 months. Alliances: when the player's strength is the largest among met tribes and ≥ 1.3× the next, tribes with attitude < 0 toward the player ally (allies list) and join each other's wars against the player.
10. **Journal events:** warDeclared (by whom), raid (grouped), peaceMade (type), pactSigned, tributeStarts/Ends, allianceFormed, tribeWar (AI↔AI, only met tribes). Choices: AI peace offer, AI tribute demand (when AI ≥ 1.5× player and attitude < 0: pay or war).
11. **Save v8.** Tests: strength, declare/peace/pact/tribute rules, raids determinism and bounds, AI war decisions, alliances, memory recording, 30-year bot with AI↔AI wars (no tribe goes negative; at least one war happens on seeds 1–2).

## B. UI (src/ui, src/i18n/ruRelations.ts)
1. **Tribe window** (opens from the Соседи panel row or a tribe province card): header with colour, name, kin; size (provinces, people), strength + danger word vs us; relation state (мир / война N мес. / перемирие до … / договор о ненападении до …), tribute line; attitude with number and the memory list («−15 вы показали силу · 3 мес. назад»); actions with chips and reasons: дары, обмен, договор о ненападении, потребовать дань, объявить войну / предложить мир (белый мир / с данью).
2. Соседи panel rows: relation badge (война in warning colour), danger word; sort by danger.
3. Top bar: when at war, a small «Война: <tribe>» pill next to the time bar with war months; click opens the tribe window.
4. Raid toasts only for raids on the player (grouped); journal filter «Соседи» covers all.

## C. Render
- Land of tribes at war with the player: border drawn in a warning red-brown and a subtle diagonal hatch over the wash; truce/pact unchanged. Raid flash: a brief pulse on a province raided this month (optional if cheap).
