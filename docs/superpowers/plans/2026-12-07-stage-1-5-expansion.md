# Sub-stage 1.5 "Expansion" — plan

Decided by Claude while the author is away (2026-12-07), after a brainstorm with Gemini, GPT, Grok and
Opus (summary for the author: `docs/feedback/2026-12-07-brainstorm-summary.md`). All four agreed:
no coins or taxes in 3000 BC → **Authority** ("Власть вождя") instead of money; settlers walk like
scouts; new land only next to own land; a new village starts weak.

Out of scope here (proposed to the author separately): population rescale, food sources by season,
spoilage, prestige goods, goals chronicle, choice events. 1.5 keeps today's economy numbers.

## Rules
- **Authority** `eco.authority`, hundredths. Start 1000 (10). Each month: `+ totalPop` (1.00 per 100
  people) `− 50 × max(0, provinces − 3)` (0.50 per province beyond the third); clamp to
  `0..AUTHORITY_CAP = 10000`. Shown in the resource bar with "+N/мес." delta.
- **Settlers** are sent from an own province: cost `SETTLER_POP = 20` people (home keeps ≥ 30),
  `SETTLER_FOOD = 6000`, `SETTLER_WOOD = 3000`, `SETTLER_AUTHORITY = 1000`. At most one group on
  the road. Errors: `'notOwn' | 'noPeople' | 'noFood' | 'noWood' | 'noAuthority' | 'busy'`.
- **Target**: a land province, not owned, not UNKNOWN, biome capacity > 0, adjacent (`neighbors`) to an
  own province, reachable by land. Errors: `'notLand' | 'owned' | 'unknown' | 'barren' | 'notAdjacent' | 'unreachable'`.
- **Walk**: same land paths as scouts (`findPath`), each step costs `2 × travelDays` (families walk slowly).
- **Arrival**: if the target is still valid, it becomes an own province with `pop 20`, empty slots,
  `settling: 6` months (output ×50 % while > 0, counted down monthly); event `settled {province}`.
  Otherwise the group goes back into home's pop (event `settleFailed {province}`).
- Visibility: own provinces come from `eco.provinces`, so the new village and its neighbours become
  VISIBLE automatically.

## Task C — game logic
Files: new `src/game/settlers.ts` (+ a shared walking helper if it removes duplication with scouts.ts —
optional, keep scouts behaviour identical), `src/game/economy.ts` (authority, settling ×50 %, export
`AUTHORITY_CAP`, `ProvinceEco.settling?: number`), `src/game/events.ts`, `src/ui/eventFeed.ts` +
`src/i18n/ru.ts` (event texts only), tests in `tests/game/`.

```ts
export const SETTLER_POP = 20, SETTLER_FOOD = 6000, SETTLER_WOOD = 3000, SETTLER_AUTHORITY = 1000;
export interface Settlers { home: number; province: number; next: number | null; progress: number; path: number[]; target: number }
export type SettleError = 'notOwn' | 'noPeople' | 'noFood' | 'noWood' | 'noAuthority' | 'busy'
  | 'notLand' | 'owned' | 'unknown' | 'barren' | 'notAdjacent' | 'unreachable';
export function settleTargetError(eco: Economy, world: World, vis: Uint8Array, target: number): SettleError | null;
export function canSendSettlers(eco: Economy, group: Settlers | null, home: number): SettleError | null;
export function sendSettlers(eco: Economy, world: World, vis: Uint8Array, group: Settlers | null, home: number, target: number, tick: number):
  { eco: Economy; group: Settlers } | SettleError; // deducts the cost, plans the path
export function stepSettlers(eco: Economy, world: World, vis: Uint8Array, group: Settlers | null, tick: number):
  { eco: Economy; group: Settlers | null }; // one game day; on arrival founds or fails (events pushed into eco)
export function settlerDays(world: World, province: number): number; // 2 × travelDays
export function settlersDaysLeft(world: World, group: Settlers): number;
```
Tests: authority income/upkeep/clamp, every error, a walk of 2 steps, founding (pop, slots, settling,
event, ×50 % output then normal after 6 months), failure path, determinism.
Acceptance: `npx tsc --noEmit && npm run lint && npx vitest run tests/game tests/ui tests/content`.

## Task D — render + UI
1. Settler token in the scout layer: same disc, glyph `tent` (Phosphor tent duotone → `assets/icons/settlers.svg`),
   path dashed like scouts; the target province gets a small hollow ring.
2. Province panel of an own province: button "Отправить переселенцев" with the cost line
   "20 чел. · 60 еды · 30 дерева · 10 власти"; disabled with the reason as tooltip. Pressing it enters
   settle-ordering mode: hint plate under the top bar "Выберите свободную землю рядом со своей · Esc — отмена";
   hovering a valid target shows the preview path and days; invalid targets show the reason in the
   province tooltip; click on a valid target sends; Esc / right click cancel.
3. Resource bar: Authority cell (icon `authority` = Phosphor campfire duotone), value without cap,
   tooltip explaining income and upkeep.
4. Province list: a "Области · N" button at the end of the resource bar opens a compact card under it:
   rows name · biome · people/cap · food per month · status icons (building, settling, hungry). Click a
   row: camera flies there and the province panel opens. Esc closes.
5. Map: when a province is founded, `setOwnProvinces` with the new list (ink border + ribbon follow).
6. Files ≤ 450 lines; all text in ru.ts; same restrained style as existing panels.
Acceptance: `npx tsc --noEmit && npm run lint && npm test && npm run build`; Claude checks in the browser.
