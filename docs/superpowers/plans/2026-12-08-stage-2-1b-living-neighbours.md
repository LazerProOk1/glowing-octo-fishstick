# Stage 2.1b — Living neighbours

Source: playtest round 4 (`docs/feedback/2026-12-07-agent-playtest.md`). Neighbours were far, invisible, passive; "show strength" was free; gifts/trade did not pay; secession unreachable. Branch `stage-2-1b-living-neighbours`.

## A. Game (src/game, tests/game; event text cases in src/ui/eventFeed.ts, logModel.ts, choiceModal.ts only as needed)
1. Spawn: 2–3 tribes (by map size) placed at graph distance 4–6 from the player start (still ≥ 4 from each other); the rest as before.
2. AI expansion: target score = capacity + bonus 30 if the target is within 8 steps of the player's capital (they press toward the player); still never owned land.
3. Contact reveal: on first contact all current provinces of that tribe become at least EXPLORED for the player; while met, newly settled tribe provinces adjacent to explored land become EXPLORED.
4. Attitude memory: `tribe.grudge` (≥ 0). "Show strength" adds grudge 15; monthly drift goes toward `−grudge` instead of 0; grudge decays 1 per 6 months. Gifts reduce grudge by 2.
5. Gifts/trade: one gift per tribe per 2 months; trade opens at attitude ≥ 10, cooldown 3 months; trade rates by tribe biome surplus: if the tribe's wood (stone) stock ≥ 2× ours → 60 food → 45 wood (stone), else 30. Trade error 'notFriendly' message must say «нужно отношение +10».
6. AI-initiated choices (src/game/neighbourEvents.ts; rolled monthly by the session with the same pending-choice slot, chance 1 in 8 when any met tribe borders or is within 6 steps; 12-month no-repeat per kind per tribe):
   - famineRequest (tribe food < 2 months of eating, in winter/spring): give 80 food → attitude +20, grudge −5; refuse → attitude −10.
   - borderDispute (a free province adjacent to both): «Уступить» → tribe settles it at once, attitude +15; «Заявить права» → the province is reserved for the player 12 months (tribe AI skips it), attitude −15, grudge +5.
   - defectors (tribe attitude ≤ −10 or tribe unrest): +8–15 people to the player's border province; attitude −5.
   - marriage (attitude ≥ 30, once per tribe): «Породниться» → −30 food, attitude +25, grudge 0, tribe becomes kin; «Отказать» → attitude −10.
   Each resolved choice pushes a journal event (diplomacy).
7. Secession pressure: extra upkeep 10 hundredths/month for each owned province at graph distance > 4 from the capital (shown in the authority breakdown as «Дальние деревни»).
8. Unique tribe names: no two tribes share the same multiset of letters or the same first 3 letters; regenerate deterministically.
9. Save v7. Tests for all.

## B. Render (src/render)
1. Palette without greens/teals close to forest/grass; stronger wash (~40 %), border darker; check on forest, steppe, desert.
2. Town icons for known tribe provinces (same sprites, baked in a muted ink of the tribe colour).
3. Province labels at far zoom: hide non-own labels below a zoom threshold and resolve own-label collisions (drop smaller provinces' labels) so names never merge.
4. Expose `MapView.flyToProvinces(ids)` (fit bounds).

## C. UI (src/ui, src/i18n/ruNeighboursUi.ts; not eventFeed/logModel/choiceModal)
1. Neighbours panel: attitude number next to the word, distance in steps from capital, sort (близкие / отношение / сила), «Показать» button (flyToProvinces), Esc closes panels.
2. First-contact and other choice modals never cover an open left panel (shift right of it).
3. Top bar: cells fit 4–5 digit numbers without touching the time bar (abbreviate ≥ 10 000 as «12,3 тыс.»).
4. Goal tracker: no truncation (wrap or tooltip with full name; widen to fit 3 goals).
5. Migration line: «ушло в «X»» / «пришло из «X»» with province name, «к соседям» never.
6. Journal/chronicle filter «Соседи».
