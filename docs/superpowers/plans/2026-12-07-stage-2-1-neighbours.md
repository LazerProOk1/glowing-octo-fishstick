# Stage 2.1 — Neighbours appear

Spec §8 milestone 2.1 + author decisions 2026-12-07: before war, neighbours can be **met, gifted and traded with**; **daughter tribes** split off during long unrest. Branch `stage-2-1-neighbours`. Units as before (hundredths).

## Game model (src/game)
- `Tribe { id: number /* ≥2; 1 is the player */, name: string, colour: number /* palette index */, eco: Economy, kin: boolean, parent: number | null, attitude: number /* −100..100 toward the player */, met: boolean, lastGiftMonth: number }`.
- `World state` additions in the session: `tribes: Tribe[]`. Ownership derived: `ownerOf(provinceId) → 0 | 1 | tribeId`, kept in an `Int16Array` rebuilt on change (`src/game/owners.ts`).
- **Spawn** (`src/game/tribes.ts`, deterministic from seed): count = clamp(round(landProvinces / 250), 8, 20). Each tribe starts on 2 adjacent land provinces (pop 60 + 30), on landmasses ≥ MIN_LANDMASS, graph distance ≥ 6 from the player's start and ≥ 5 from other tribes. Names: tribe name generator (`tribeName(seed, i)` — e.g. «Велгоры», «Сувеки», plural ethnonym style), palette colour i.
- **AI step** (`src/game/ai.ts`), monthly per tribe after `stepEconomy(tribe.eco)`: keep default ways; build granary → farm → shrine when affordable (one at a time); hold a feast when allowed and authority < 40 % of cap; send settlers when a province has ≥ 40 people, authority ≥ 15 and no unrest: target = free (unowned by anyone) adjacent land province with the highest capacity; AI settlers arrive after `settlerDays` like the player's (reuse settlers.ts group logic, keyed by tribe). AI never targets owned land.
- AI tribes do not roll choices and have no goals/events feed (skip in stepEconomy via a flag or by ignoring their `events`).
- Player settling: `settleTargetError` returns `'taken'` for land owned by any tribe.
- **Contact**: a tribe becomes `met` when any of its provinces is VISIBLE to the player. On first contact: journal event `metTribe` + a first-contact choice (3 options: «Поднести дары» −40 food, attitude +25; «Держаться настороже» attitude 0, +2 authority; «Показать силу» needs ≥ 5 provinces, attitude −20, +6 authority).
- **Attitude**: starts 0 (kin: +30, or −20 if split in grudge — 50/50 by seed). Monthly: −1 per shared border province pair up to −3/mo, drift toward 0 by 1 when no border; clamp −100..100. Words: ≤ −50 враждебны, ≤ −10 насторожены, < 30 спокойны, ≥ 30 дружны.
- **Gifts** (`src/game/diplomacy.ts`): `giveGift(state, tribeId, kind: 'food' | 'wood')`: food 50 → attitude +10, authority +1; wood 30 → attitude +6. Cooldown 3 months per tribe. Errors noFood/noWood/tooSoon/notMet.
- **Trade**: `trade(state, tribeId, give, get)`: allowed at attitude ≥ 20, once per 6 months per tribe: 60 food ↔ 30 stone or 30 wood (from the tribe's stock; they must have it). Attitude +3.
- **Daughter tribes** (`src/game/secession.ts`): if player unrest lasts 6 months → warning event «Дальние деревни ропщут». At 12 consecutive months → the owned province with the largest graph distance from the capital (first province) and pop ≥ 30 secedes, together with owned provinces reachable only through it; becomes a new Tribe (kin, attitude +30 or −20, colour next free, name «Родичи из <province>»). Unrest counter resets. Never the capital; never if the player would keep < 2 provinces.
- Save: SAVE_VERSION 5 with tribes; older saves load with tribes spawned fresh from the seed.
- Tests: spawn determinism and spacing; AI grows (bot 30 years: every tribe alive, 3–15 provinces each, no overlap with player or each other); contact/attitude/gifts/trade/secession units; century test with tribes stays under its time budget.

## Render (src/render)
- Province state channel A = owner index (0 none, 1 player, 2+ tribe id ≤ 255). `ProvinceState.setOwner(id, owner)` (keep `setOwn` working for the player: owner 1).
- `MapView.setOwnerColours(colours: number[] /* index → 0xRRGGBB */)` uploaded as a small uniform array or 1D texture.
- Shader: foreign-owned land gets a light wash of its colour (HoI4 political style, muted paper palette) and a crisp 1px-ish border where owner changes; player keeps its ink border. Fog rules unchanged (unknown land shows nothing).
- Tribe names on the map (`tribeLabelLayer.ts`): one large letter-spaced label per met tribe, centred on its territory, rotated along the territory's principal axis (PCA of province centroids), size by extent, fades out when zoomed in past the province-label threshold. Same font/ink style as province labels.
- Palette: 20 muted distinct colours in `src/render/tribeColours.ts` (no neon; work on the parchment).

## UI (src/ui)
- New left-menu panel «Соседи» (hotkey С): met tribes: colour swatch, name, kin badge, attitude word + bar, provinces, people (approx «~300»), actions «Дар еды», «Дар дерева», «Обмен» with cost chips and reasons.
- Map hover on a tribe's province: name, tribe, attitude word.
- Selecting a tribe's province: card shows tribe info and the same actions.
- Journal: metTribe, tribeSettled (only for met tribes, grouped monthly), seceded, gift/trade results; toasts only for contact and secession.
- All text in `src/i18n/ruNeighbours.ts`.

## Order
1. Game model + spawn + AI + ownership + save (worker-hard) ‖ Render owners/colours/labels (Opus, against a dev hook).
2. Contact, attitude, gifts, trade, secession (game) → UI panel + wiring.
3. Bot checks, headless visual check, agent playtest, merge.
