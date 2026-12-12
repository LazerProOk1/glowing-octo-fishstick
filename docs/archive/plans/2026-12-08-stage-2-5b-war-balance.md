# Stage 2.5b — War balance and readability (after milestone-2 playtest)

Playtest (warlord, 2026-12-08): won 12/12 battles 10:1, destroyed 3 tribes in months, AI never attacked, tribute was free and counted as subjugation, land share showed 0 %, 14 empty months.

## A. Game (src/game)
1. AI armies: standing army 10 % of pop at peace, 25 % at war (recruit at once on war declaration, in up to 2 armies); AI marches on undefended player provinces (no player army within 3 steps) and defends its own; allies at war with the player send armies too.
2. Near tribes (the 2–3 within 4–6 steps) start with 3 provinces and ~220 people; at least one of them grows 20 % faster (bonus growth) so a real rival exists.
3. Strength includes warriors in armies (fixes «наша сила» dropping after recruiting).
4. Tribute: payer gives 10 % of its monthly food production, min 10 food, whole numbers; a demand is accepted only if ratio ≥ 1.5 and a seeded draw ≤ 60 %, else refusal with 50 % war; a tributary counts as «subdued» only after 24 months of payments.
5. victoryProgress: landShare always computed; the ≥ 15 own provinces floor applies only in gameOutcome; expose ownLand/totalLand for «N из M».
6. Battle reasons split by side: `{ ours: Reason[], theirs: Reason[] }` from the player's perspective; attrition is a reason for the side that suffered it; terrain reason names the actual biome (forest/jungle/hills/mountains) of the battle province.
7. New armies gather for 20 days (`gathering`, cannot move; can be attacked); disbanded warriors return to the province after 20 days (pending list), so recruiting/disbanding is not a teleport.
8. No attrition on own land; winter attrition only in foreign/free land.
9. Unique province names per world (re-roll with a salt on collision, deterministic).
10. After the player destroys a tribe or 6 months pass without meeting anyone while unmet tribes exist: event «Слухи о племени X» revealing one of its provinces (EXPLORED).
11. Tests; save v11; long bot still within budget; report the long-bot outcomes and a scripted player war (battles won/lost should no longer be 100 %).

## B. UI (src/ui)
1. Fix raw key `distantVillages` in the authority breakdown (use `bd.distantVillages`).
2. Army limit as text in the province card recruit row («Войск 3 из 3 — распустите отряд»); gathering state and returning warriors shown in the Войско panel; «Домой» reason only when actually on own land and not marching.
3. Battle report «Почему»: two columns «У нас» / «У них»; open automatically for the first battle and for every lost battle.
4. Victory block: «N из M провинций (x %)» and a note «нужно не меньше 15».
5. Entering march mode never moves the camera; panel button «К отряду» flies to the army.
6. Toasts sorted by date; tooltip over a visible tribe province never says «Неизведанная земля».

## C. Render (src/render)
1. Province labels must sit inside their own province (use the province's label point/pole of inaccessibility, clamp the offset under the town icon so it never crosses into a neighbour).
2. Captured provinces: town icons update immediately for the new owner (own towns and tribe towns).

## B+ (newcomer playtest additions)
7. Map hover tooltip and click must resolve the same province (settler/march modes picked a different province than the tooltip named): use one pick for both and highlight the hovered target.
8. Trade buttons: show «у них нет камня/дерева» as the first reason, before attitude, so players don't gift in vain.
9. «Туна стал деревней» → gender-neutral phrasing («Туна — теперь деревня») for all province-name sentences with past-tense verbs.
10. Several AI peace offers in one month → one modal listing them (accept/decline each).
11. Tribe palette: exclude colours close to the player's red-brown (#a5523f) — render (palette in src/render/tribeColours.ts).
