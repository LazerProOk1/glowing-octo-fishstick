
# Stage 2.7 — Construction, Military and Territory Management

## Для автора

- Этот этап делаем до эпох и технологий: сначала приводим в порядок основные механики игры.
- Появится отдельное окно «Строительство», похожее по принципу работы на Hearts of Iron.
- Выбираешь постройку и сразу видишь, где её можно построить и какую пользу она принесёт.
- На карте подсвечиваются подходящие земли, а в списке можно сравнить их между собой.
- Стройки можно ставить в очередь, менять их порядок и отменять.
- В окне «Войско» можно самостоятельно выбрать количество будущих воинов и место их сбора.
- Люди будут постепенно уходить с работы, собираться и обучаться, а не превращаться в армию мгновенно.
- В начале игры в поход можно отправить примерно четверть населения, если позволяет хозяйство.
- При нападении местные жители сами поднимают небольшое ополчение для защиты поселения.
- Появится предел управляемости земель: маленькое племя не сможет удерживать огромную империю.
- Далёкие и недавно захваченные земли требуют больше внимания, а при плохом управлении могут отколоться.
- Можно укреплять свою власть над захваченной землёй или отказаться от неё.
- Можно переселять людей между поселениями, в том числе из захваченных деревень.
- Переселение требует припасов и власти: часть людей откажется идти, часть может не дойти.
- Соседи живут по тем же правилам; с развитием технологий в следующих этапах возможности всех народов вырастут.

---

## 0. Document status

- Proposed path: docs/superpowers/specs/2026-12-13-stage-2-7-management-design.md
- Repository: LazerProOk1/glowing-octo-fishstick
- Branch: stage-2-6-playtest
- Prerequisite: stage 2.6 implementation and acceptance.
- Implementation order: 2.6 -> 2.7 -> 3.1 technologies and eras.
- Status: design proposal, not implementation.
- Existing balance values cited below are taken from the requested branch.
- All new numerical constants are initial tuning values, not measured balance results.

### 0.1. Sources of truth

Author requirements:
- docs/feedback/2026-12-13-milestone-3-answers.md
- In particular, the section "Пожелания автора".

Project constraints and playtest evidence:
- docs/SPEC.md
- docs/PROGRESS.md
- docs/feedback/2026-12-12-playtest-novice.md
- docs/feedback/2026-12-12-playtest-veteran.md

All requested files were retrieved and read directly through GitHub,
without repository text search.

Additional inspected files:
- src/game/distantUpkeep.ts
- src/game/strength.ts
- src/game/ai.ts
- src/game/battles.ts
- src/game/tribes.ts
- src/game/save.ts

No repository files were modified.
No tests, simulations or browser sessions were executed for this specification.
The document is a design baseline for implementation and subsequent playtesting.

## 1. Research: lessons from other strategy games

Community posts below are qualitative evidence, not representative surveys.
Prefer useful interaction patterns over copying entire game systems.

### 1.1. Hearts of Iron IV

Construction:
- Dedicated construction interface with building types, map placement and queue.
- Shared and building-specific limits determine where construction is possible.
- Construction capacity determines how many projects progress simultaneously.
- Queue priority is an important strategic decision.
- Province/state placement can be performed without opening individual land cards.

Recruitment:
- Separate Recruit & Deploy interface.
- Manpower, equipment, training progress and deployment location are distinct.
- New formations take time to become operational.
- Emergency deployment trades preparation for immediate military availability.

Positive community observations:
- Queue insertion modifiers reduce repetitive actions.
- Early deployment creates a meaningful emergency option.
- Separating recruitment from deployed armies makes preparation manageable.

Negative observations:
- Long queues obscure projects that will not finish for a long time.
- Missing equipment or deployment location can confuse beginners.
- Players report queue scrolling and drag-and-drop problems.

Sources:
- https://cuartelgeneralhoi4.com/en/guia-construccion
- https://cuartelgeneralhoi4.com/en/guia-reclutamiento-despliegue
- https://www.reddit.com/r/hoi4/comments/1bkbm3w
- https://www.reddit.com/r/hoi4/comments/1n9mois
- https://www.reddit.com/r/hoi4/comments/1bhj9fh
- https://steamcommunity.com/app/394360/discussions/0/360670708796430160/
- https://steamcommunity.com/app/394360/discussions/0/357287935561510393/

Adopt:
- Building selection -> map preview -> placement -> visible queue.
- Recruitment and training as separate stages.
- Clear deployment location and readiness.

Do not adopt:
- Equipment production lines, division templates, multiple training levels,
  national conscription laws or industrial construction points in stage 2.7.

### 1.2. Europa Universalis IV

Construction and recruitment:
- Production interface (macro builder) provides a common map-based entry point.
- Buildings are grouped by purpose.
- Eligible provinces are highlighted on the map.
- Province-specific benefits help compare candidate locations.
- Army templates can recruit regiments in several provinces and assemble them.
- Governing capacity, overextension and autonomy limit effective expansion.

Positive observations:
- Players recommend the macro builder to avoid province-by-province navigation.
- Sorting by expected benefit makes economic decisions easier.
- Automatic assembly of recruited regiments reduces military micromanagement.

Negative observations:
- Large-scale construction still requires excessive clicking.
- Estimated building benefits do not always capture indirect economic effects.
- Finding eligible recruitment locations can become cumbersome.
- Governing capacity and autonomy interactions can be difficult to understand.

Sources:
- https://forumcontent.paradoxplaza.com/public/79250/EuropaUniversalisIV_Manual.pdf#page=56
- https://www.reddit.com/r/eu4/comments/1czbvqz
- https://www.reddit.com/r/eu4/comments/dipt1d
- https://steamcommunity.com/app/236850/discussions/0/604153951183445566/
- https://www.reddit.com/r/eu4/comments/18ydiio
- https://www.reddit.com/r/eu4/comments/1vo5d64/autonomy_state_and_governing_capacity/

Adopt:
- Sortable province list with actual marginal building benefits.
- Soft administrative limits and visible consequences of exceeding them.
- One national recruitment overview.

Do not adopt:
- Coring currency, separate state categories, autonomy sliders or
  several overlapping expansion penalties.

Research limitation:
- The original EU4 manual text was accessible, but the PDF screenshot
  endpoint failed. Its visual layout was not independently verified
  against a rendered manual page or a running game.

### 1.3. Victoria 3

Construction:
- Construction lens, building lists, local workforce information and queues.
- Construction capacity is distributed between projects.
- Military recruitment interacts with the civilian population and barracks.
- Formations distinguish existing units from units under recruitment.

Positive observations:
- Workforce sorting helps find suitable recruitment locations.
- Players value queue prioritisation and fewer repeated commands.
- Recent interface updates added drag-and-drop, queue filters and bulk actions.

Negative observations:
- Army management can require too many clicks and nested panels.
- Queued military buildings are easily confused with recruited soldiers.
- Available infrastructure does not guarantee available workers.
- Relocating frequently used controls harms discoverability.

Sources:
- https://steamdb.info/patchnotes/12720446/
- https://steamdb.info/patchnotes/22990498/
- https://store.steampowered.com/news/app/529340/view/680768104678034493
- https://www.reddit.com/r/victoria3/comments/1jewcip
- https://www.reddit.com/r/victoria3/comments/1mzs081
- https://www.reddit.com/r/victoria3/comments/1tb4tm3/army_ui_design_is_one_step_forwards_2_steps/
- https://steamcommunity.com/app/529340/discussions/0/4408543731838047027/

Adopt:
- Show the economic consequences of removing workers before recruitment.
- Distinguish planned, gathering, training, ready and returning personnel.
- Keep essential information visible without expanding nested sections.

Do not adopt:
- Profession simulation, military wages, employment markets,
  private construction or individual barracks staffing.

### 1.4. Imperator: Rome

Construction:
- Macro builder with map placement and building-effect previews.
- Local building slots restrict development.
- Territory population and local conditions affect economic and military value.

Recruitment:
- Levies are linked to eligible population.
- Regional recruitment differs from professional legions.
- Raising levies temporarily removes population from normal economic activity.
- Disbanding levies has cooldown consequences.

Positive observations:
- The Marius military redesign integrates armies with population mechanics.
- Regional levies suit an ancient society better than universal standing armies.
- Players value a clear connection between population and military potential.

Negative observations:
- Players struggle to understand why newly conquered regions provide few troops.
- The military interface and levy map mode do not expose all actions consistently.
- Recruitment restrictions are difficult to discover without external guides.

Sources:
- https://www.gogdb.org/product/1198397489/releasenotes
- https://www.pcgamesn.com/imperator-rome/good-now-2-0-marius
- https://steamcommunity.com/sharedfiles/filedetails/?id=2407310863
- https://steamcommunity.com/app/859580/discussions/0/3110277460824620832/
- https://steamcommunity.com/app/859580/discussions/0/4356746484460742371/
- https://store.steampowered.com/news/posts/?appgroupname=Imperator%3A+Rome&appids=859580&enddate=1560937997

Adopt:
- Recently conquered populations cannot immediately supply offensive armies.
- Local defensive militia is distinct from expeditionary forces.
- Recruitment must have a real demographic cost.

Do not adopt:
- Individual population classes, integrated cultures, governors,
  legion organisation or military traditions yet.

### 1.5. Old World

Construction:
- City production queues and worker-built map improvements.
- Worker placement suggestions show advantageous locations.
- Different local production yields determine completion time.

Recruitment:
- Military production depends on the city's Training output.
- Military specialisation makes some cities better recruitment centres.
- Orders limit how many actions a growing empire can perform.

Positive observations:
- Players appreciate meaningful city specialisation.
- Limited orders add strategic opportunity costs.
- Different production strengths make city location matter.

Negative observations:
- Multiple production currencies make completion times harder to understand.
- Players request better navigation between cities with empty queues.
- Large empires create demand for construction automation.

Sources:
- https://wiki.hoodedhorse.com/Old_World/Cities
- https://wiki.hoodedhorse.com/Old_World/Hints
- https://www.reddit.com/r/OldWorldGame/comments/1q0orr4/what_determines_the_speed_of_production_in_a_city/
- https://www.reddit.com/r/OldWorldGame/comments/1c432vw
- https://www.reddit.com/r/OldWorldGame/comments/14pviqn
- https://www.reddit.com/r/OldWorldGame/comments/1i94x0t

Adopt:
- Larger settlements can support faster recruitment and more construction.
- Location-specific output previews.
- Limits that create decisions instead of repetitive maintenance.

Do not adopt:
- Separate growth, civics and training currencies.
- Per-action order budgets or manually controlled construction workers.

### 1.6. Combined design direction

Construction UX: HOI4 + EU4.
Military population model: Imperator + a simplified HOI4 training queue.
Economic previews: Victoria 3 + Old World.
Territorial management: EU4-inspired soft capacity, using existing authority.
Our scale remains individual people and small settlements, not industrial states.

## 2. Existing implementation and problems

- buildings.ts: six building types, upfront payment, 1 active project per province.
- Slots grow with province area and population thresholds of 60 and 150.
- Slot count is between 1 and 6; existing slots never shrink.
- economy.ts: construction progresses on monthly boundaries.
- Human and AI construction rules already differ in practice:
  ai.ts permits only one active construction across the entire tribe.
- armies.ts: recruitment sizes are fixed at 10/20/30; cost is 1 wood per warrior.
- Recruitment immediately removes the full population from a settlement.
- Existing GATHER_DAYS = 20 blocks movement, not gradual recruitment.
- Current player limit is three armies; strength.ts defines AI levy target as 25%.
- battles.ts does not consistently exclude gathering armies from combat.
- strength.ts estimates militia as 10% of population, but this is not a
  complete implemented local militia lifecycle.
- occupation.ts: ownership transfers after 20 occupation days; a captured
  settlement retains buildings and approximately 90% of its population.
- economy.ts already charges nonlinear authority upkeep above three provinces.
- distantUpkeep.ts adds only 0.10 authority/month beyond four land steps;
  its distance traversal can cross land outside the owner's territory.
- migration.ts automatically moves 2% of population from crowded settlements
  to suitable adjacent settlements.
- settlers.ts supports founding new settlements, not targeted resettlement.
- Disbanding warriors currently permits population relocation by military orders.
- owners.ts derives territorial ownership from Economy.provinces.
- provincePanel.ts owns construction popovers and fixed recruitment buttons.
- armyPanel.ts manages deployed armies and returning warriors.
- sidePanels.ts provides a single shared side-panel slot.

Playtests:
- Novice, seed 9341: 6/10; construction was difficult to discover.
- Recruiting 30 warriors contributed to a severe food crisis.
- Veteran, seed 9342: 7/10; successful battles did not prevent loss of villages.
- Both players found military population return insufficiently visible.
- Neither playtest reached victory; do not treat these runs as late-game evidence.
- Stage 2.6 addressed several interface issues according to PROGRESS.md.
  Preserve those fixes; do not blindly reimplement historical findings.

## 3. Shared management interface

Add permanent menu entries:
- Строительство — physical KeyB.
- Войско — physical KeyM; replace the existing army side-panel entry.
- Земли — physical KeyL; extend the existing province list entry.

Check the current keyboard registry before binding these proposed keys.
No collision with camera, map modes, text fields or browser modifiers.
Use KeyboardEvent.code so Russian keyboard layouts work.
Escape: cancel active map targeting first, then close the management window.
Space and existing time-speed controls retain their behaviour.

All three windows are non-modal:
- Top resource/date/speed bar remains visible and usable.
- Opening a management window does not automatically pause or resume time.
- Only one major management window or legacy side panel is open at once.
- Camera movement, map zoom and appropriate map interaction remain available.
- Closing restores the previously selected ordinary map mode.
- Opening a window from a province preselects that province.

Desktop layout:
- Main left panel: approximately 340-400 CSS px.
- Map occupies remaining central space.
- Contextual list/queue panel on the right: approximately 280-340 px.
- At narrow desktop widths, move the right panel into a persistent bottom tab.
- Never hide the map entirely for ordinary management tasks.

Visual rules:
- Existing parchment, warm ink, restrained ochre, Ysabeau Office.
- Existing Phosphor Duotone icon vocabulary and thin separators.
- Muted green: available; ochre: waiting/risk; muted red: blocked/danger.
- Text, symbols and borders duplicate colour meaning.
- No glow, gradients, decorative illustrations or new animation effects.
- Preserve scroll, focus, selected building and selected province on updates.
- All labels, error descriptions and formatted sentences originate in ru.ts.

## 4. Construction

### 4.1. Window layout

Left panel:
    Строительство                     [×]
    Работы: 1 / 2      В очереди: 3
    Хозяйство
      Пашня       Лесопилка      Каменоломня
    Поселение
      Жилища      Амбар
    Общество
      Святилище
    [Selected building]
    Effect, cost, duration and placement restrictions.
    [Выбрать провинцию на карте]

Central map:
- Highlight owned provinces eligible for the selected building.
- Label each with available slots and the primary marginal benefit.
- Hovering a list row highlights the corresponding province.
- Clicking an owned province selects it without opening the legacy card.

Right panel:
    Провинции / Очередь
    Название | Места | Польза | Срок
    [Sortable candidate rows]
    [Добавить в очередь]
    [Queue entries with position, progress, ETA and cancellation]

Default:
- No building is ordered merely by opening the window.
- Building-first and province-first workflows both work.
- Select a building, select a province, confirm placement.
- Repeated placement remains possible without closing the window.

### 4.2. Building catalogue

Retain existing costs and effects; no new buildings in 2.7.

Building  | Wood | Stone | Work days | Limit | Effect
farm      |   40 |     0 |        60 |     2 | +25% food production
sawmill   |   30 |     0 |        30 |     1 | +40% wood production
quarry    |   40 |     0 |        60 |     1 | +3 stone/month before penalties
housing   |   50 |     0 |        60 |     2 | +25% base population capacity
granary   |   50 |     0 |        90 |     1 | +200 food storage and protection
shrine    |   40 |    10 |        90 |     1 | +1 base authority/month

Preserve granary material-storage effects and shrine diminishing returns.
Quarries retain existing biome stone requirements.
Show housing's absolute capacity increase, not only its percentage.
No duplicate hardcoded building effects in UI.

Reserve optional future category metadata for military, science and industry.
Do not display empty categories or fictional locked buildings.

### 4.3. Eligibility and previews

Every candidate row displays:
- Province name, population and current/total/free slots.
- Built and reserved copies of the selected building.
- Actual additional benefit under current conditions.
- Wood/stone cost and estimated start/completion day.
- Blocker when placement is impossible.

Sort by benefit, free slots, population, completion time or name.
Default sort: eligible first, primary benefit descending, province ID tie-break.

Preview by comparing existing economy reports with a completed hypothetical slot.
Include current season, food production, flint, unrest and local control.
For farms, additionally show annualised benefit across all 12 months.
For shrines, compare total shrine income before and after the hypothetical build.
For granaries, distinguish additional storage from actual monthly food savings.

Map legend:
- Green outline: order can be placed.
- Ochre outline: valid location, currently unaffordable or waiting for a crew.
- Grey: full slots, type limit or terrain restriction.
- Foreign/unknown territory retains fog and ordinary ownership rules.

An unaffordable location is informative, not clickable for an unpaid order.

### 4.4. Queue and construction crews

Replace month-based construction progression with economic simulation days.
Production itself remains monthly. A completed building affects the next report.

New queue:
    BuildOrder {
      id, province, slot, building,
      totalDays, doneDays
    }

Order acceptance:
- Validate ownership, slot, building limit, terrain and available materials.
- Reserve a concrete slot.
- Deduct full wood/stone cost immediately.
- Add the order to the owner's queue.
- No unpaid orders and no negative resource balances.
- Maximum 50 outstanding projects per owner.
- Waiting and active orders both consume their reserved slots.

Crew capacity:
    crews = clamp(1, 4, floor(eligibleCivilianPopulation / 120))

A project requires one crew.
At most one active project per province.
Settlements with fewer than 15 civilians cannot progress construction.
Only controlled, non-contested provinces can progress.

Daily:
- Visit orders in queue order.
- Assign free crews to the first eligible orders in distinct provinces.
- Each assigned order gains one work day.
- Blocked projects do not prevent work elsewhere.
- Completion activates the building and removes its queue entry.

Population | Crews
150-239    | 1
240-359    | 2
360-479    | 3
480+       | 4

No separate construction worker population in 2.7.
The crew limit represents organisational capacity.
Future technologies may modify crew capacity or work rate.

### 4.5. Queue controls and cancellation

Controls:
- Move up/down, move to top/bottom.
- Drag-and-drop with keyboard/button alternatives.
- Cancel with explicit resource refund preview.
- Locate province on map.

Refund:
    unusedPercent = floor(100 * (totalDays - doneDays) / totalDays)
    refund = floor(originalCost * unusedPercent / 100)

Waiting project: 100% refund.
Partially completed project: refund unspent fraction.
Completed project: cannot cancel.
Refunds respect current storage limits; show any overflow before confirmation.

Reordering preserves progress.
Moving an active project down may temporarily pause it.
Capture, secession or abandonment cancels incomplete projects without refund.
Completed buildings transfer with the land.

Example:
- Start with 160 people and one crew.
- Granary costs 50 wood and takes 90 days.
- A farm queued afterwards starts after the granary.
- At 250 eligible civilians, two projects can run in different provinces.

## 5. Military

### 5.1. Window layout

Left panel:
    Войско                             [×]
    Готовы: 18
    Собираются: 7 / 15
    Обучаются: 0
    Возвращаются: 4
    Призыв: 37 / 50

    [Собрать отряд]
    Место сбора: [settlement selector]
    Численность: [−] [20] [+] [Макс.]
    Available people, cost, ETA and economic forecast.
    [Начать сбор]

Central map:
- Show eligible recruitment settlements and local recruitment limits.
- Show a small progress marker for active musters.
- Show deployed armies, movement paths and defensive militia locations.
- Recruitment mode and movement targeting must be mutually exclusive.

Right panel:
    Сбор и обучение / Отряды
    Отряд 1 — 12 из 20 собраны
    Осталось: примерно 18 дней
    [Отменить сбор]

    Отряд 2 — 18 воинов, готов
    [К отряду] [Оборонять] [Поход]
    [Домой] [Распустить]
    [Объединить] when eligible

Always show returning groups with destination, count and remaining days.
Keep existing threat-autopause preferences accessible.

### 5.2. National levy capacity

Define:
    civilians = sum of owned settlement population
    detached = living field warriors + gathered recruits
             + active militia + returning military personnel

    militaryPopulation = civilians + detached
    levyLimit = floor(militaryPopulation * 25 / 100)

    committed = field warriors + full requested muster sizes
              + returning personnel + active militia

    available = max(0, levyLimit - committed)

Gathered recruits are included in requested muster sizes only once.
Settlers and civilian resettlement groups are excluded from this levy base.
Offensive recruitment may not exceed available.
Defensive militia may exceed the offensive cap under its own local limit.
Existing forces are never deleted merely because the cap falls.

Per-settlement recruitment:
    localAvailable = min(
      floor(localPopulation * 35 / 100),
      max(0, localPopulation - 25)
    )

Subtract outstanding reservations when evaluating additional orders.
Require at least 70 local control, no hostile occupation and one active muster
per settlement.
Recruitment sizes are any integer from 5 through the current maximum.

Army slots:
    armyLimit = clamp(2, 6, 2 + floor(militaryPopulation / 200))

Count deployed armies plus unfinished muster orders.
Existing over-limit armies can continue operating but no new orders are allowed.
Remove player-only fixed three-army restriction.

Example:
- 160 people -> national levy limit 40.
- Capital of 90 people -> local limit 31.
- Village of 40 people -> local limit 14.
- Village of 30 people -> local limit 5.
- Total offensive commitment still cannot exceed 40.
- A 600-person tribe may commit up to 150 people.

### 5.3. Recruitment lifecycle

New record:
    MusterOrder {
      id, province, requested, gathered,
      gatherCarry, trainingDaysLeft, phase, paidWood
    }

Phase A — order:
- Reserve requested military places.
- Deduct 1 wood per requested warrior.
- Do not instantly remove people from settlement population.
- Do not create a combat-capable army yet.

Phase B — gathering:
    ratePer10Days = max(5, floor(currentLocalPopulation / 5))

Each economic day:
- Add ratePer10Days to integer gatherCarry.
- Move floor(gatherCarry / 10) civilians into the muster.
- Preserve carry remainder.
- Never remove more people than requested or available above the local reserve.
- Deduct moved people from province population exactly once.
- Gathered recruits eat but no longer produce civilian resources.

If population falls or ownership becomes unsafe, gathering stalls.
Show exact blocker and allow cancellation.
Never generate missing recruits or exceed current civilian availability.

Phase C — training:
- Begins once the requested number has gathered.
- Default training duration: 20 economic days.
- No offensive movement, occupation, raids or normal combat participation.
- No automatic experience farming or reinforcement system in 2.7.

Phase D — deployment:
- Create one ready Army in the recruitment settlement.
- Default task: defend.
- Deployment is automatic and appears in journal and map.
- Existing army movement, merging and disbanding remain available.

Example, starting capital population 90:
- Recruit 20: approximately 13 gathering days + 20 training days.
- Recruit 30: approximately 20 gathering days + 20 training days.
- Exact completion depends on daily population and interruptions.
- At x30, a 40-day process takes about 1.3 real seconds.
- Preserve optional autopause on readiness; default off.

### 5.4. Recruitment cancellation and local defence

Cancellation:
- Refund wood for people not yet gathered.
- Equipment already assigned to gathered recruits is not refunded.
- Gathered recruits return through the existing 20-day return mechanic.
- Ungathered reservations are released immediately.
- Returning people continue to count against the national levy commitment.

If the muster settlement is captured:
- Release all unfilled reservations.
- Move gathered survivors to a reachable owned settlement via return routing.
- If no route exists, account for them explicitly as displaced/lost personnel.
- Never silently delete a muster or place its people into two settlements.

Militia:
- Automatically forms when a hostile army enters an owned settlement.
- Requires at least 20 civilians.
- May form only once per settlement per 90 economic days.
- Formation is allowed only if no militia for that settlement already exists.

    militiaSize = min(20, floor(localPopulation * 10 / 100),
                      max(0, localPopulation - 15))

- Remove militia people from civilian population while deployed.
- Use normal battle engine with combat power multiplier 60%.
- Militia cannot march, occupy, merge or join offensive armies.
- Surviving militia returns to its source settlement after the threat ends.
- If defeated, apply normal combat casualties and remaining-person accounting.
- If the settlement falls, use the common displacement/return policy.
- Militia cannot be raised in newly conquered land below 70 control.

Example:
- 90 inhabitants provide 9 defenders at 60% effectiveness.
- 40 inhabitants provide 4 defenders.
- Militia delays small enemy forces but cannot reliably defeat a trained army.

Integrate militia as restricted Army records, not invisible combat bonuses.
Apply combat multipliers before existing daily casualty rounding.
Retest very small battles: current minimum rounded casualties may make
weak militia disproportionately effective.

### 5.5. Food and military accounting

Retain civilian monthly production model and one food/person/month consumption.
Include gathered recruits, deployed armies, militia and returning personnel
in non-civilian food demand exactly once.
Use the same detached-person accounting for player and tribes.

Recruitment preview:
- Civilian population before/after full gathering.
- Expected monthly food/wood/stone changes after full gathering.
- Food stock minimum over the next 12 months.
- Expected first shortage month.
- Time until the army becomes ready.

Projection may conservatively assume all recruits leave work immediately.
Clearly label this assumption; do not present projection as a guarantee.
Do not block dangerous recruitment solely because of projected food shortage.
Require explicit confirmation if the projection crosses zero food.

Disband:
- Default destination is original recruitment settlement, if still available.
- Return uses real travel days plus 20 days of demobilisation.
- Preserve recruitment-origin counts after merging and combat losses.
- Do not allow free population relocation by disbanding in arbitrary provinces.

## 6. Territorial management

### 6.1. Design principle

Conquest should be possible faster than consolidation.
Holding a region is a continuing economic and political responsibility.
Use one national capacity number and one local control value.
Do not introduce a second spendable political currency.

### 6.2. Lands window

Top:
    Земли                              [×]
    Управляемость: 9 / 7
    Власть: 32 / 110
    Содержание: −3.8 в месяц
    2 поселения под угрозой откола

Left:
    Province | Population | Control | Burden | Distance
    Filters: all / troubled / recently conquered / disconnected.

Map:
- Muted ownership colour for well-controlled land.
- Ochre tint for control 40-69.
- Red hatching for control below 40.
- Broken connection marker for disconnected territory.

Right, selected province:
- Population, buildings, monthly output.
- Control and predicted monthly change.
- Administrative cost breakdown.
- Capital connection and route distance.
- [Укрепить власть]
- [Переселить жителей]
- [Отказаться от земли]
- [Показать на карте]

### 6.3. Governing capacity

Store an explicit capital province ID; do not rely on array order.
Initial capital is the existing first settlement.

    loyalPopulation = civilians in provinces with control >= 70

    capacity = 5
             + min(10, floor(loyalPopulation / 60))
             + min(3, completedShrines)
             + governanceBonus

In 2.7, governanceBonus = 0 for every nation.
Completed shrine contribution applies only in provinces with control >= 70.

Population | Base capacity | With 3 shrines
150        | 7             | 10
300        | 10            | 13
600        | 15            | 18

Burden per province:
    burden = 1 + distancePenalty + integrationPenalty

    distancePenalty:
      0 for 0-3 owned land edges from capital
      1 for 4-6 edges
      2 for 7+ edges
      3 when disconnected

    integrationPenalty = control < 70 ? 1 : 0

    overload = max(0, totalBurden - capacity)

Distances use BFS over land owned by the same nation.
Do not count routes crossing neutral or enemy provinces as connected.

Assign capacity in stable priority order:
- Capital.
- Connected provinces, nearest first.
- At equal distance, higher control first.
- Lower province ID as final tie-break.
- Disconnected provinces last.

Each province receives up to its burden from remaining capacity.
Uncovered burden drives local control loss.

### 6.4. Authority and local control

Replace existing authorityUpkeep + distantUpkeep with one unified calculation.

    monthlyUpkeep = 0.30 * max(0, totalBurden - 3)
                  + 0.50 * overload

Use integer hundredths internally.
Retain existing authority income, shrine diminishing returns, feasts and cap.
Apply equivalent wartime exhaustion rules to all owners.

Initial control:
- Starting province: 100.
- Newly founded settlement: 75.
- Captured enemy settlement: 40.
- Newly independent settlement: 75.

Monthly control update:
    delta = +6
          - 8 * uncoveredBurden
          - 6 if disconnected
          - 5 if national unrest
          - 3 if national famine
          - 5 if hostile army occupies/contests the province

Clamp control to [0, 100].
Use a common pre-update monthly snapshot for all provinces.
Capital cannot secede, but still suffers economic penalties.

Effects:
Control     | Production multiplier | Offensive recruitment
70-100      | 100%                  | Allowed
40-69       | 80%                   | Blocked
20-39       | 60%                   | Blocked
0-19        | 40%                   | Blocked

Apply multipliers to food/wood/stone production and local authority benefits.
Do not reduce food consumption.
Do not multiply housing capacity or granary storage by control.
Keep existing national unrest penalties; explicitly test combined effects.

Strengthen control:
- Cost: 8 authority and 20 food.
- Effect: +15 control immediately.
- Cooldown: 90 economic days per province.
- Unavailable while contested, disconnected or already at 100.
- Show exact capped improvement before payment.
- Not a permanent solution to severe administrative overload.

### 6.5. Rebellion and independence

If control drops below 20:
- Emit one warning on threshold crossing.
- Optional autopause, enabled by default for player.
- Increment low-control month counter.

If control remains below 20 for three consecutive economic months:
- Province secedes unless it is the capital or actively contested.
- Reset the counter when control recovers to at least 20.
- Resolve secession using the existing kin-tribe creation pattern.
- Transfer actual remaining population and completed buildings.
- Cancel incomplete projects and reconcile all local references.
- New tribe starts with no free army, no free population and limited resources.
- Transfer a population-proportional share of food and materials from parent.
- Never create food or wood during independence.

Use one shared secession implementation.
Replace overlapping legacy territorial-secession triggers with this model.
Preserve existing unrelated famine, unrest and kinship events.

If no valid tribe ID remains, defer independence and show the province as
uncontrolled; do not delete population or overwrite another tribe.
Allocate IDs without reusing IDs still referenced in historical records.

### 6.6. Balance and eras

Example:
- Three connected starting lands: burden 3, capacity 7.
- Five nearby mature lands: burden 5, capacity approximately 7.
- Capturing four new provinces adds at least 8 burden.
- Total burden becomes at least 13, with substantial uncovered land.
- Conquered population does not immediately increase loyalPopulation.
- A player must consolidate, release territory or accept rebellion.

Future 3.1 integration:
- Bronze Age organisation: possible +4 governanceBonus.
- Iron Age organisation: possible +8 cumulative bonus.
- Later eras can increase administrative range and capacity.
- These are suggested integration targets, not technology decisions.
- No era state or placeholder technologies are implemented in 2.7.

Preserve a viable path to current victory:
- 600 loyal inhabitants and three shrines provide capacity 18.
- Fifteen compact mature provinces can fit if distance penalties are modest.
- Distant empires may require more administrative development.
- Test the existing 15-province victory condition before accepting balance.
- Do not silently lower victory requirements to compensate for poor tuning.

## 7. Resettlement and abandonment

### 7.1. Two distinct actions

Resettle:
- Transfer people from one owned settlement to another.
- Available for established and recently captured settlements.
- Does not automatically remove source ownership.

Abandon:
- Relinquish ownership.
- Empty land becomes unclaimed.
- Populated land becomes an independent settlement.
- Never erase inhabitants merely because the player gives up ownership.

Combined workflow:
- Order resettlement.
- Wait for actual departure and arrival.
- Review remaining population.
- Confirm abandonment separately.

No automatic abandonment triggered by a stale confirmation.

### 7.2. Resettlement dialog

    Переселение
    Откуда: Радтодан — 60 жителей
    Куда: Борлено — 70 / 130 жителей
    Запрошено: [60]
    Согласны идти: около 36
    Откажутся: около 24
    В пути: 45 дней
    Ожидаемые потери: 2 человека
    Ожидается прибытие: 34
    Стоимость: food / wood / authority
    [Отправить] [Отмена]

Show route on map, free housing capacity and projected food balance.
Preview the future state of both settlements.
Allow confirmation of overcrowding with explicit warning.
Default maximum selection leaves 15 inhabitants at source.
An explicit full evacuation option permits requesting everyone.

### 7.3. Costs, willingness and travel

Let:
    n = requested people
    d = planned route length in economic days
    c = source control

    willingnessPercent = clamp(35, 100, 30 + floor(c * 70 / 100))
    departures = floor(n * willingnessPercent / 100)

For c = 100: willingness 100%.
For c = 70: willingness 79%.
For c = 40: willingness 58%.

Reject orders with zero departures.

    foodCost = departures * (2 + ceil(d / 30))
    woodCost = ceil(departures / 2)
    authorityCost = 5 + ceil(n / 10)
                      + (c < 70 ? 5 : 0)

Food is prepaid travel provision, not an additional monthly food charge.
Charge costs for actual departures except authority, which reflects requested
relocation effort.
No extra currency or enslaved population class.

Use owned, uncontested land routes and existing settler travel-day rules.
No neutral shortcuts, hostile crossings, teleportation or instant arrival.
One active group per source and at most three active groups per owner.
Departures are deducted from source immediately after confirmed order.

Record:
    RelocationGroup {
      id, home, province, target, path,
      next, daysLeft, people, initialPeople,
      foodRemaining, attritionCarry, elapsedDays
    }

Daily journey attrition:
- Base 1 per thousand people per day.
- Additional 1 per thousand during winter.
- Additional 1 per thousand when supplies run out.
- Accumulate fractional casualties in integer attritionCarry.
- Remove whole losses only when carry reaches 1000.
- Report cumulative deaths and survivors.

    attritionCarry += people * dailyAttritionPerMille
    deaths = min(people, floor(attritionCarry / 1000))
    attritionCarry %= 1000

Consume reserved travel food deterministically at one food/person per 30 days,
using fixed-point carry; unused provisions are refunded on arrival.

Example:
- Request 60 inhabitants from a captured settlement at control 40.
- 34 depart, 26 remain.
- For a 45-day route: 136 food, 17 wood, 16 authority.
- Approximate non-winter travel loss: 1-2 people.
- Final survivors depend on journey conditions.
- This is intentionally expensive compared with ordinary settlement migration.

### 7.4. Journey interruption

If route becomes invalid:
- Recalculate the shortest legal owned route from current position.
- Retain people, elapsed time, losses and provisions.
- If destination is lost, select nearest safe owned settlement by travel time.
- If no safe route exists, stop and enter displaced state.
- Try again daily; after 30 days resolve into a legal local refuge
  or independent settlement where possible.
- Do not claim enemy land or silently teleport to the capital.
- If the group cannot legally survive, report explicit losses.

Cancellation after departure means returning along a legal route,
not instantly restoring the original population.
No refund of consumed food or spent authority.

### 7.5. Abandonment

Requirements:
- Cannot abandon the last owned province.
- Cannot abandon the capital voluntarily in 2.7.
- Cannot abandon a province with an active battle or hostile occupation.
- Resolve active musters, projects and groups referencing the province.
- Show consequences for connectivity and governance before confirmation.

Cost: 2 authority per abandonment.
No free building salvage.

Empty province:
- Remove ProvinceEco from owner.
- Ownership becomes zero.
- Completed buildings are lost; no unclaimed-building system in 2.7.

Populated province:
- Release as independent tribe using shared secession transaction.
- Preserve people and completed buildings.
- Initial relations with former owner are neutral for peaceful release.
- Apply a 24-month non-aggression period with former owner.
- Do not count voluntary release as a conquered or subordinated enemy.

A newly released settlement with low population may merge into an adjacent
compatible independent tribe through existing mechanisms, if available.
Otherwise it remains independent.

## 8. AI parity

Use exactly the same validation, command and simulation functions for all owners.
No separate AI recruitment discount, instant army generation or unlimited slots.
AI decisions may differ; rules and costs must not.

Construction:
- Evaluate candidate projects monthly.
- Queue at most two waiting projects beyond available crews.
- Prioritise food if projected shortage; housing if over 85% capacity.
- Build quarry where stone is scarce; shrine when governance is constrained.
- Granary priority depends on spoilage and projected storage pressure.
- Replace the existing fixed BUILD_ORDER-only policy.

Military:
- Evaluate wartime recruitment using shared remaining levy capacity.
- Prefer safe, populous recruitment settlements.
- Peacetime target: up to 8% of militaryPopulation if threatened.
- Wartime target: 20%; emergency target: 25%.
- Reduce planned size when food projection becomes unsafe.
- Keep at least one ready army defending the homeland when possible.
- Do not count gathering or training troops as ready offensive power.
- Use identical militia formation and return rules.

Territory:
- Remove the existing AI-only MAX_TRIBE_PROVINCES = 15 restriction.
- Peaceful settlement allowed when projected burden <= capacity + 1.
- Avoid planned conquest that produces more than 25% overload.
- Allow opportunistic temporary conquest during an active war.
- Consolidate troubled provinces when affordable.
- Release disconnected, low-value territory rather than repeatedly losing it.
- Never use hidden player information to evaluate expansion candidates.

Relocation:
- Consider relocation only if local control is poor, destination has space,
  the route is safe and the tribe retains a food reserve.
- Prefer peaceful consolidation over repeated evacuation/conquest cycles.
- Evaluate at most once per owner per three economic months.

Keep existing seeded AI personality/difficulty bonuses where applicable.
No new asymmetric rule exceptions.

## 9. Integration, persistence and invariants

### 9.1. Ownership transaction

Introduce one shared transfer/release transaction for:
- Military conquest.
- Secession.
- Voluntary abandonment.
- Existing settlement transfer events.

Update ownersArray from authoritative Economy.provinces after the transaction.
Do not introduce a second mutable ownership source.

Transaction must reconcile:
- Capital loss: choose highest-population remaining settlement, ID tie-break.
- Construction orders, musters, military returns and relocation destinations.
- Settlers, scouts, battles, pending choices, reservations and visibility.
- Diplomacy, eliminated tribes, journal references and victory state.
- No stale reference may silently delete or duplicate living people.

### 9.2. Daily ordering

Document and test one canonical simulation pipeline:
1. Reconcile ownership and orders invalidated by previous day.
2. Advance recruit gathering/training and civilian journeys.
3. Move existing armies.
4. Raise eligible defensive militia.
5. Resolve battles and occupation.
6. Apply ownership transactions and reconcile affected groups.
7. Advance valid construction.
8. Resolve due monthly economy, governance, relations and AI decisions.
9. Refresh goals/outcome and publish events.

Integrate into the actual existing session pipeline rather than creating
an independent clock.
Exact ordering changes to legacy economy/relations require regression tests.
All timers use economic simulation ticks, not future historical calendar dates.

### 9.3. Save version

Increment SAVE_VERSION from 11 to 12.

Economy additions:
- capitalId
- constructionQueue and nextConstructionId
- musterOrders and nextMusterId
- relocationGroups and nextRelocationId

ProvinceEco additions:
- control
- lowControlMonths
- lastControlActionTick
- lastMilitiaTick

Army additions:
- kind: regular | militia
- recruitmentOriginCounts
- militiaHome when applicable

ReturningWarriors additions:
- current location, legal route and remaining demobilisation duration.
- Preserve existing warriors and destination semantics.

Slot representation:
- Separate completed building slots from outstanding queue reservations.
- Keep queue as the only source of construction progress.
- Migrate old Slot.monthsLeft; remove dual mutable progress fields.

Migration from v11 and earlier supported versions:
- Capital = existing first province.
- Existing owned provinces start at control 100.
- Preserve completed buildings and slot counts.
- Convert unfinished buildings to prepaid queue orders,
  remaining work = monthsLeft * 30 days.
- Existing excess active projects become queued; no duplicate payment.
- Existing ready armies remain ready.
- Existing gathering armies preserve population and remaining gatherDays
  as legacy training; never recruit those people again.
- Legacy army origin defaults to its current owned settlement,
  otherwise deterministic nearest owned settlement.
- Existing returning warriors preserve counts and remaining days.
- Missing new queues initialise empty.
- Existing over-cap territories/armies load successfully.
- Validate migration before changing the stored save.
- Preserve backup of the original save.

Do not save UI hover state, queue preview, derived ownership arrays,
derived governance distance or cached report data.

### 9.4. Deterministic invariants

- Each person belongs to one population container at a time.
- Population change equals explicit births, deaths, external arrivals or
  transfers between owners; internal transfers conserve total population.
- Every reserved building slot corresponds to exactly one order.
- Every completed building occupies one slot.
- All costs are charged exactly once.
- Failed commands leave game state unchanged.
- IDs are stable and cannot collide with live orders or formations.
- Save validation rejects invalid counts, paths, owners and queue references.
- Never use Math.random(), Date.now(), DOM or wall-clock time in game logic.
- Use stable iteration order and integer arithmetic.
- Cache graph-derived values only until ownership/capital changes.
- Avoid full-world scans per owner per simulation day.

## 10. Code organisation and old UI removal

Proposed new pure modules:
- src/game/construction.ts          — queue commands and crew allocation
- src/game/constructionPreview.ts   — effects and completion estimates
- src/game/recruitment.ts           — muster lifecycle and cancellation
- src/game/manpower.ts              — shared levy/personnel accounting
- src/game/militia.ts               — local defence lifecycle
- src/game/governance.ts            — capacity, burden and control
- src/game/governanceActions.ts     — strengthen control and release commands
- src/game/territoryTransfer.ts     — atomic ownership transfer
- src/game/relocation.ts            — resettlement commands and travel
- src/game/saveManagement.ts        — v12 migration and validation
- src/game/armyValidation.ts        — extracted military validators

Proposed UI modules:
- src/ui/constructionWindow.ts
- src/ui/constructionModel.ts
- src/ui/constructionQueue.ts
- src/ui/militaryWindow.ts
- src/ui/recruitmentModel.ts
- src/ui/landsWindow.ts
- src/ui/landsModel.ts
- src/ui/relocationDialog.ts
- src/ui/managementMode.ts
- src/ui/managementMap.ts

Remove or replace:
- provincePanel.ts: old construction popover and slot-selection handlers.
- provincePanel.ts: fixed 10/20/30 recruitment controls.
- provincePanelModel.ts: duplicated old construction/recruitment action models.
- buildMenu.ts: obsolete popup renderer; retain reusable benefit helpers.
- armyPanel.ts: obsolete instructions to recruit through province cards.
- sidePanels.ts: duplicate management screens.
- ai.ts: player/AI construction inconsistency and hard territorial cap.
- armies.ts: fixed RecruitSize restriction and instant civilian removal.
- occupation.ts: mixed save-validation responsibilities.
- distantUpkeep.ts: superseded authority calculation.

Keep province cards as compact local summaries:
- Read-only building slots and construction status.
- [Строительство] shortcut with selected province.
- [Войско] shortcut to recruitment.
- [Управление землёй] shortcut.
- Existing economy, scouting and settlement controls remain.

Redirect the granary tutorial to the new construction window.
Preserve existing food warnings, battle reports and settlement guidance.

Maximum 450 lines per affected source file.
Extract cohesive responsibilities rather than arbitrary fragments.
Current ru.ts already exceeds this limit; keep all new UI strings in ru.ts.
Extract non-text helpers and consolidate redundant translation entries.
If readable ru.ts cannot remain within 450 lines, obtain an explicit decision
on splitting the localisation catalogue rather than hiding the violation.
This is a known constraint conflict, not permission to add strings elsewhere.

## 11. Implementation tasks and acceptance

T01 — Baseline and shared command contracts
Files: economy.ts, armies.ts, owners.ts, actual session simulation pipeline.
- Document all person containers and ownership mutation paths.
- Add conservation fixtures for current behaviour.
- Run existing checks before modifications.
Accept: baseline failures recorded; no UI-specific mutation path remains hidden.

T02 — Construction simulation
Files: buildings.ts, construction.ts, economy.ts, constructionPreview.ts.
- Queue, reservations, crews, payment, refunds, daily progression.
Accept: cost deducted once; 60-day farm completes exactly on day 60;
        two crews cannot work simultaneously in one province.

T03 — Construction window
Files: constructionWindow.ts, constructionModel.ts, constructionQueue.ts,
       managementMap.ts, provincePanel.ts, sidePanels.ts, ru.ts.
Accept: granary is discoverable in one menu click; map and list agree;
        queue reordering works while paused and running.

T04 — Personnel accounting and recruitment
Files: manpower.ts, recruitment.ts, armies.ts, economy.ts, strength.ts.
Accept: ordering 20 recruits removes zero civilians immediately;
        gathering removes exactly 20 over time; national cap is shared;
        gathering people do not count as deployed warriors.

T05 — Militia, battles and return routing
Files: militia.ts, battles.ts, occupation.ts, armyMerge.ts, raids.ts.
Accept: automatic defence works without free population;
        militia cannot march; gathering armies cannot fight or occupy;
        disbanding cannot provide free civilian relocation.

T06 — Military window and forecasts
Files: militaryWindow.ts, recruitmentModel.ts, armyPanel.ts, armyControl.ts,
       provincePanelModel.ts, existing food forecast UI.
Accept: requested/gathered/training/ready/returning states are visible;
        12-month forecast includes full recruitment consequences;
        army and diplomacy strength values remain consistent.

T07 — Governance simulation
Files: governance.ts, economy.ts, finds.ts, distantUpkeep.ts,
       existing unrest/secession modules.
Accept: compact three-province start is stable; overloaded distant conquest
        loses control; removing overload allows recovery.

T08 — Atomic territorial transfers
Files: territoryTransfer.ts, governanceActions.ts, occupation.ts, owners.ts,
       tribes.ts, settlers.ts, existing diplomacy/choice modules.
Accept: capture, release and secession preserve people/buildings correctly;
        capital loss and pending orders are reconciled.

T09 — Relocation simulation
Files: relocation.ts, migration.ts, settlers.ts, manpower.ts, economy.ts.
Accept: willingness, upfront costs, travel and losses are deterministic;
        destination capture reroutes rather than teleports inhabitants;
        insufficient resources cannot cause partial mutation.

T10 — Lands and relocation interface
Files: landsWindow.ts, landsModel.ts, relocationDialog.ts, managementMap.ts,
       provinceListPanel.ts, provincePanel.ts, ru.ts.
Accept: every administrative penalty has a visible explanation;
        risky relocation and abandonment require explicit confirmation.

T11 — AI integration
Files: ai.ts, actual AI military recruitment modules, raids.ts, strength.ts.
Accept: AI and player use identical commands, costs and caps;
        AI can recover after war and does not expand into repeated collapse.

T12 — Persistence and refactoring
Files: save.ts, saveManagement.ts, armyValidation.ts, events.ts,
       actual save/session adapters, ru.ts.
Accept: supported legacy saves load without duplicated people or costs;
        mid-muster, mid-journey and reordered queues survive save/load;
        all changed source files meet size constraints.

T13 — Regression tests, balance and acceptance
Files: existing unit test suites, tools/playtest/, docs/SPEC.md,
       docs/PLAN.md, docs/PROGRESS.md.
Accept: repository check command passes; deterministic replay matches;
        browser playtests complete and results are documented.

Each task must produce a reviewable commit with its own focused tests.
Do not defer all tests or documentation to the final task.

## 12. Final verification matrix

Automated:
- Building limits include reservations; cancellation cannot create materials.
- Same-day repeated recruitment cannot exceed the levy cap.
- Recruitment, militia, combat, merges and returning conserve personnel.
- Militia cooldown survives save/load and prevents repeated free defence.
- Capturing a settlement with active orders leaves no stale references.
- Governance paths never cross foreign land.
- Unrest and overload produce predictable local control changes.
- Secession does not duplicate population or resurrect eliminated tribes.
- Relocation handles winter, destination loss, cancellation and overcrowding.
- Releasing land cannot be used to manufacture victory/subordination credit.
- AI uses identical validation and command costs.
- Same seed and command sequence produce identical state at x1, x10 and x30.
- Save/load during every lifecycle phase preserves deterministic continuation.
- All existing stage 2.6 regression tests remain passing.

Browser:
- Test 1280x720, 1920x1080 and 2560x1440.
- Test Russian keyboard layout and keyboard-only interaction.
- Verify focus, scroll, queue actions and tooltip stability at x30.
- Check every management map mode and restoration of the previous mode.
- Reuse seeds 9341 and 9342 for novice/veteran comparisons.
- Repeat on additional seeds with different geography and neighbouring tribes.
- Play at least one complete campaign to victory or defeat.

Balance targets:
- Three-province start does not require continuous control management.
- Recruiting 20-30 warriors remains possible but economically meaningful.
- Defensive militia delays rather than makes small tribes invulnerable.
- Rapid conquest of four to six additional lands at low population
  creates a visible consolidation crisis.
- Mature compact territories can remain stable without repetitive payments.
- Peaceful development remains competitive with aggressive expansion.
- Existing victory is still achievable before milestone 3.

Main risks:
- Excessive military restrictions may make early defence impossible.
- Combined control, unrest and famine penalties may create death spirals.
- Small-number casualty rounding may make militia battles unbalanced.
- Governance may accidentally make current territorial victory unattainable.
- Ownership transitions and save migration are the highest engineering risks.
- New windows may overload small displays or introduce competing map modes.

Mitigation:
- Tune shared constants, not player/AI exceptions.
- Compare food forecasts with realised outcomes.
- Preserve clear warnings and recovery options.
- Require explicit population-accounting tests for all transfer paths.
- Review actual browser screenshots, not only code.

## 13. Definition of done and decisions requiring verification

Stage 2.7 is accepted only when the author can:
- Build and manage several projects without opening individual province menus.
- Recruit a chosen number of warriors and watch them gather and train.
- Observe local defence when settlements are attacked.
- Understand why a large early conquest cannot be held indefinitely.
- Relocate inhabitants and abandon a settlement without unexplained losses.
- Observe neighbouring tribes obeying the same rules.

Decisions proposed by this specification, not explicitly chosen by the author:
- Paid construction reservations and tribe-wide construction crews.
- 25% offensive levy cap, automatic militia and 20-day training.
- Soft governance capacity, control thresholds and deterministic secession.
- Populated abandoned land becoming independent rather than empty.
- Removal of free population relocation through military disbanding.
- Save version 12 and daily construction timers.

These decisions are recommended initial implementation defaults.
Numerical balance must be verified before author acceptance.
Additional integration call sites and existing secession logic must be
inspected during T01/T07; their precise module boundaries are not assumed here.

Do not begin technologies, historical calendar redesign, naval forces,
professional armies, administrative technologies or new resources
until stage 2.7 is playable, reviewed and accepted.
