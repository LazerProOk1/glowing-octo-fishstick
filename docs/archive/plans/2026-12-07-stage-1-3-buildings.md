# Sub-stage 1.3 "Buildings and seasons" — plan

Branch `stage-1-3-buildings`. Spec §8 item 1.3. Designed by Claude without the author (2026-12-07, author asleep, "decide yourself"); every number is a constant/data entry so the author can retune it.

## Rulings
- Ruling: seasons are calendar based (winter Dec–Feb, spring Mar–May, summer Jun–Aug, autumn Sep–Nov), same for the whole world — latitude-dependent seasons are a later polish. Cost if wrong: one function.
- Ruling: building defs live in `src/game/buildings.ts` as a data table (not in content packs yet) — moving them to packs is mechanical once a second pack needs them.
- Ruling: construction time in months, cost paid upfront, one construction at a time per province, no queue.
- Ruling: disease is deterministic: chance from a seeded RNG keyed by (world seed, month index, province id).
- Ruling: events are produced by the economy step (data), texts are formed in the UI from `ru.ts`.

## Numbers
- Food yield multiplier by season (percent): winter 40, spring 100, summer 120, autumn 130.
- Worker split keeps the 1.2 rule (food workers = ceil(pop·110 / food yield at 100%)) — a summer/autumn surplus carries the tribe over winter; the stock and its cap are the buffer.
- Buildings (slots per province = min(4, 1 + floor(cellCount/150)), one building per slot):
  | id | name | cost wood/stone | months | effect (per building, additive %) | max per province |
  | farm | Ферма | 40/0 | 2 | +25% food yield | 2 |
  | sawmill | Лесопилка | 30/0 | 1 | +40% wood yield | 1 |
  | quarry | Каменоломня | 40/0 | 2 | +50% stone yield | 1 |
  | housing | Жильё | 50/0 | 2 | +25% capacity | 2 |
  | granary | Амбар | 40/20 | 3 | +20000 food cap (hundredths) | 1 |
- Disease: monthly chance per province = 1% + 8% if pop > 90% of cap + 3% in winter; outbreak kills ceil(8% pop).
- Events (kept last 50): winterStarts, springStarts, famine (first month of a shortage streak), disease, built, townGrew (tier up: 150 / 400 people).
