# Stage 3.1 — Eras and Technologies

Date: 2026-12-13
Repository: LazerProOk1/glowing-octo-fishstick
Branch: stage-2-6-playtest
Suggested document: docs/superpowers/specs/2026-12-13-stage-3-1-technologies-design.md
Status: proposed specification based on the author's answers; implementation pending.

## 1. Purpose

Introduce technological development as a permanent, meaningful layer of the living world.
Every tribe develops independently, chooses its priorities, benefits from practical experience,
and can learn from more advanced neighbours without automatically receiving their technologies.

Research must create strategic decisions rather than another resource-management chore.
A peaceful agricultural tribe, a trading society and a military power should develop differently.
Technology should influence the existing game from the first completed discovery.

The player should regularly face three questions:

- What does my tribe need most right now?
- What can my existing economy help me discover faster?
- Should I pioneer an invention or learn it more cheaply from my neighbours?

## 2. Sources and authority

The following files were fetched directly from the requested branch and read in full:

- docs/feedback/2026-12-13-milestone-3-answers.md
- docs/feedback/2026-12-13-milestone-3-questions.md
- docs/research/2026-12-13-milestone-3-eras.md
- docs/SPEC.md
- docs/PLAN.md
- src/game/buildings.ts
- src/game/finds.ts
- src/game/economy.ts
- src/game/ai.ts
- src/game/tribes.ts
- src/game/save.ts

Additional integration points were inspected in sessionStep.ts, gameSession.ts,
diplomacy.ts, relations.ts, secession.ts, battles.ts, armies.ts, armyAi.ts,
strength.ts, settlers.ts, scouts.ts, ways.ts, events.ts and world/types.ts.

The author's answers override the recommendations in the research document.
All numerical values below are initial balancing hypotheses, not measured results.
No repository files were modified, and no implementation or bot tests were executed.

## 3. Decisions derived from the author's answers

| Answer | Implementation |
|---|---|
| 1 | Directed technology tree with continuous practical acceleration |
| 2 | Three simultaneous directions with configurable effort and temporary bonuses |
| 3 | Relevant buildings accelerate discoveries; optional dedicated research building |
| 4 | Individual tribal eras determined by completed technologies |
| 5 | Meaningful gateway effects, new technologies and chronicle events |
| 6 | Real extractable resources planned for 3.2 |
| 7 | Knowledge diffusion reduces research cost by up to 40% |
| 8 | AI tribes use the same research rules from 3.1 |
| 9 | Exactly 26 technologies across Stone, Bronze and Iron ages |
| 10 | Discoveries take simulated months or years, not historical centuries |
| 11 | Technology tree plus comparison of contacted peoples |
| 12 | Simple working effects without new production chains or research currency |

### 3.1. Resolving scope conflicts

Answer 6 versus answer 12:
Copper, tin and iron will become actual extractable, stored and consumed resources in 3.2.
Stage 3.1 retains existing geographical finds and their current economic benefits.
Metal technologies represent mastery of techniques, not a fully simulated metal industry.
No technology requires ownership of a specific geographical find.

Answer 3 versus answer 12:
Implement one optional dedicated research building, with abstract scholarly capacity.
Do not implement individual scientist units, manual assignments or a separate population class.
Actual scientist employment and its economic consequences belong to 3.2 or later.
This is a proposed compromise; the optional building is the only new building type in 3.1.

Answer 7 versus the existing PLAN.md:
Move basic knowledge diffusion into 3.1, because research parity and comparison need it.
Stage 3.2 expands diffusion through deeper economics, metal extraction and balancing.

Answer 13:
Historical calendar compression is a separate specification.
Research uses economic months, never compressed historical years.

## 4. Scope

Included:

- 26 technologies with functional effects.
- Three research directions and three independent active slots.
- Shared research capacity and configurable effort allocation.
- Continuous practice bonuses and temporary directional bonuses.
- One optional research building.
- Individual tribal eras and chronicle events.
- AI research, basic AI construction adaptation and knowledge diffusion.
- Technology window, top-bar integration and comparative overview.
- Save migration, deterministic simulation and balance tests.

Excluded:

- Tin, iron and copper inventories, mines, smelting and manufacturing chains.
- Individual scientists, scientific currency, mandatory libraries.
- New military unit classes, equipment inventories and naval units.
- Trade routes, caravans, global institutions and technology map mode.
- Medieval, industrial, space and magical technology content.
- Calendar redesign, construction-window redesign and recruitment redesign.
- Changes to victory rules, territorial expansion or maximum army sizes.

These exclusions do not cancel the author's wishes; they preserve a manageable stage boundary.

## 5. Research model

### 5.1. Directions

| ID | Russian label | Purpose |
|---|---|---|
| economy | Хозяйство | Food, production, storage, transport |
| society | Общество | Administration, medicine, culture, knowledge |
| warfare | Военное дело | Weapons, metallurgy, military logistics |

Each tribe has one active technology per direction from the beginning of the game.
A technology belongs to exactly one direction.
All three directions share one monthly research capacity.
There are no separate science currencies or purchasable research points.

### 5.2. Research commands

- selectResearch(direction, technologyId): validates prerequisites and direction.
- pauseResearch(direction): clears the active slot without losing progress.
- setResearchEffort(economy, society, warfare): validates allocation.
- activateResearchFocus(direction): spends an available directional focus opportunity.

Commands are pure state transformations, available while the game is paused.
Changing research has no resource cost and retains all accumulated progress.
Completed technologies cannot be selected again.
There is no automatic player research queue in 3.1.
An empty direction displays a reminder but never interrupts gameplay by itself.

### 5.3. Effort allocation

Default: 40% economy, 35% society, 25% warfare.

Each allocation is an integer multiple of 5%; all three must sum to 100%.
Zero is allowed and means that direction receives no research.
A selected technology with zero effort retains progress but does not advance.

Provide quick presets:

| Preset | Economy | Society | Warfare |
|---|---:|---:|---:|
| Balanced | 40% | 35% | 25% |
| Economic | 70% | 15% | 15% |
| Social | 15% | 70% | 15% |
| Military | 15% | 15% | 70% |
| Equal | 35% | 35% | 30% |

The player can also choose any valid custom allocation, including 100/0/0.

Unused effort from empty directions is proportionally redistributed among active
directions whose configured weight is greater than zero.

Example: 40/35/25, no active warfare technology:
effective economy = 40/75, society = 35/75.

If no selected direction has positive weight, research stops.
Changing allocations while paused affects the next monthly research step.
Unused progress after a completion is discarded, not transferred or banked.
This makes monthly processing predictable and avoids completion-order advantages.

## 6. Research speed

### 6.1. Base monthly capacity

RP means internal research progress, not a stockpile visible as a resource.

P = settled civilian population from totalPop(eco).
H = number of operational research buildings, capped at 2.
S = min(H, floor(P / 75)).
L = number of completed technologies among S10 and B12, capped at 2.

baseRP = 6 + min(4, floor(P / 75)) + S + 0.5 × L

| Population | Operational schools | Literacy discoveries | Base RP/month |
|---:|---:|---:|---:|
| 30 | 0 | 0 | 6 |
| 90 | 0 | 0 | 7 |
| 160 | 0 | 0 | 8 |
| 160 | 1 | 0 | 9 |
| 160 | 2 | 0 | 10 |
| 300 | 2 | 2 | 13 |
| 3000 | 20 | 2 | 13 |

Population is deliberately capped as a source of research.
Conquering ten times as much land must not make research ten times faster.
Recruited soldiers are excluded because they are removed from provincial population.
No extra deduction for abstract scholars is made in 3.1.

### 6.2. Optional research building

ID: knowledge_house
Russian name: Дом знаний

A prehistoric institution for preserving oral knowledge, training artisans and teaching.
Its appearance and description may evolve with the tribe's era.

| Property | Value |
|---|---|
| Available | Stone Age, no technology prerequisite |
| Wood | 70 |
| Stone | 10 |
| Construction | 4 economic months |
| Maximum per province | 1 |
| Operational condition | Completed building, province population ≥ 60 |
| Benefit | Supports one abstract scholarly group |
| Group capacity | One per 75 settled people, maximum two per tribe |
| Research contribution | +1 RP/month per supported group |

Use existing construction slots and resource payments.
Under-construction buildings provide no research benefit.
All ordinary BuildingDef economic modifier fields are zero.

The first two operational houses can provide full scientific value.
Additional houses provide redundancy, not additional research speed.
The construction interface warns about the tribal cap before purchase.
The building uses a normal slot, creating a choice against farms, housing and granaries.

Do not turn shrines into generic science generators.
Shrines accelerate specific social technologies through their practical association.
No knowledge house is required to reach any era.
AI uses the same building cost, slots, population conditions and capacity cap.

### 6.3. Crisis penalties

Apply penalties to shared capacity before allocating it.

- Famine in the just-completed economic month: −25%.
- Unrest in the just-completed economic month: −20%.
- Both: −45%, not multiplicative.
- No surviving settled population: no research.
- War alone does not reduce research capacity.

famine = eco.famineStreak > 0
unrest = eco.unrest === true
crisisPercent = 100 - 25 × famine - 20 × unrest

A starving tribe retains the possibility of discovering better agriculture.
War indirectly affects research through recruitment, famine and instability.

### 6.4. Practical acceleration

Practical experience is a continuous speed multiplier, not a one-off free discovery.
This better matches the author's request that relevant buildings determine research speed.

Each technology defines a primary practical source, with one or more eligible sources.
Examples: completed farms, granaries, quarries, known finds or existing armies.
Use the exact per-technology rules in section 9.

practicePercent = min(30, sum of applicable practical bonuses)

Each individual source category has its own cap.
Do not count construction projects before completion.
Only owned provinces and the owner's actual knowledge are considered.
A captured farm may help its new owner; the same farm cannot help both owners.
Losing a relevant building or find removes its future speed bonus, not past progress.

No practical requirement is mandatory for eligibility.
Building and demolishing repeatedly cannot generate extra progress.
Practices are sampled once per economic month.

### 6.5. Temporary directional bonuses

A direction can receive a temporary +25% research-speed bonus.

Duration: six economic research steps.
Bonuses are specific to economy, society or warfare, not a single technology.
Changing the active technology does not cancel the bonus.
The duration continues to expire when the direction is idle or has zero effort.
Bonuses of the same direction never stack.

Sources:

| Milestone, once per tribe | Reward |
|---|---|
| Own two completed farms | Economic focus opportunity |
| Own two completed shrines | Social focus opportunity |
| Have at least 20 recruited, non-gathering warriors | Military focus opportunity |
| Enter the Bronze Age | One flexible focus opportunity |
| Enter the Iron Age | One flexible focus opportunity |

Opportunities expire after 12 economic months if unused.
At most one pending fixed opportunity per direction and one flexible opportunity.
When a new flexible opportunity replaces an unused one, expiry is refreshed.
A direction already under focus cannot consume another opportunity until expiry.
The player chooses when to activate a focus, using the technology window.

AI uses the same opportunities and activation command.
No random focus rewards or repeating milestones in 3.1.
Future events, decisions and national-style policies can use the same system.

### 6.6. Final formula

For technology t in direction d:

capacity = baseRP × crisisPercent / 100
allocatedRP[d] = capacity × effectiveWeight[d]
speedRP[t] = allocatedRP[d] × (100 + practicePercent[t] + focusPercent[d]) / 100

Maximum practical bonus: +30%.
Maximum temporary bonus: +25%.
Combined bonus: +55%, additive.

Use hundredths of RP as integers.
Distribute capacity by largest remainder; ties use fixed direction order.
Compute progress using integer multiplication and floor division.
No random research rolls or floating-point accumulation.

Example:
Population 160, one knowledge house, no literacy = 9 RP/month.
Economy effort 50%, two farms give +20%, active focus gives +25%.
Economic research speed = 9 × 0.5 × 1.45 = 6.525 RP/month.
Stored progress increase = 652 hundredths of RP.

A 100 RP technology takes 16 monthly steps at this rate without diffusion.
With a fully accumulated 40% diffusion discount, it takes 10 steps.
With simultaneous famine and unrest, speed falls to approximately 3.58 RP/month.

UI estimates use exactly the same integer calculation as the simulation.

## 7. Era progression

Era IDs:

- stone — Каменный век
- bronze — Бронзовый век
- iron — Железный век

Every original tribe starts in the Stone Age with an empty research tree.
Existing farms, fishing, construction and warfare remain available from the start.
Technology represents improvements to established practices, not their initial unlock.

### 7.1. Bronze Age

Requirements for B01:

- Complete at least five Stone Age technologies.
- S08 must be among them.
- No additional population, historical date or copper ownership requirement.

Completing B01 immediately enters the Bronze Age.

### 7.2. Iron Age

Requirements for I01:

- Complete at least five Bronze Age technologies, including B01.
- B10 must be among them.
- No iron deposit or historical date requirement.

Completing I01 immediately enters the Iron Age.

### 7.3. General rules

Gateway technologies may be selected before entering their target era.
All other technologies require the tribe to have entered their own era.
Earlier technologies remain available forever.
Completed discoveries and their effects are never reset by era advancement.
Era never decreases after famine, war or territorial losses.

Do not require all technologies from an era.
There must be several viable paths through each era.
No global era transition, free technology or generic era-wide percentage bonus.
Iron Age is the final implemented era; the simulation continues normally afterward.

Derive the current era from completed gateway technologies.
Do not store an independently mutable era field that could contradict research state.

## 8. Technology data conventions

Use stable ASCII IDs. Never use translated names as identifiers.

TechDef fields:

- id, era, direction, baseCost
- prerequisites: TechId[]
- optional eraGate: { previousEra, requiredCount, requiredTechnology }
- practiceRules: typed declarative conditions
- effects: typed modifier definitions
- nameKey, descriptionKey, historyKey
- treePosition: stable column and row

E = economy; S = society; W = warfare.
S01–S10 are Stone Age IDs, B01–B12 Bronze Age, I01–I04 Iron Age.

All costs below are base RP, not food, wood, stone or authority.
All listed practice bonuses remain subject to the global 30% cap.
Building counts include completed buildings only.
Known finds require actual ownership and knowledge.
Percentages are relative unless explicitly written as percentage points.

## 9. Complete technology tree

### 9.1. Stone Age — 10 technologies

| ID | Russian name | Dir | Requires | RP | Permanent effect | Practical acceleration |
|---|---|---|---|---:|---|---|
| S01 | Совершенные каменные орудия | W | — | 60 | +5% combat power; +10% wood/stone output in known flint provinces | +10% per quarry, max 20%; +10% known flint |
| S02 | Гончарный круг | E | — | 80 | +10% granary storage contribution | +15% per granary, max 30% |
| S03 | Хранение зерна | E | S02 | 80 | −1 percentage point food spoilage | +10% per granary, max 30% |
| S04 | Плуг | E | — | 100 | +15% food output in provinces using fields | +10% per farm, max 30% |
| S05 | Ирригация | E | S04 | 120 | +20% food output in river-border provinces using fields | +10% per farm in eligible river provinces, max 30% |
| S06 | Колёсный транспорт | E | — | 100 | −15% wood cost of sending settlers | +10% per sawmill, max 20%; +10% if ≥5 owned provinces |
| S07 | Парус | E | — | 100 | +15% food output in coastal fishing provinces | +10% per coastal fishing province, max 30% |
| S08 | Обработка меди | W | — | 120 | +15% wood/stone output in known copper provinces | +10% per quarry, max 20%; +10% known copper |
| S09 | Печати и учёт | S | — | 100 | +10% population-based authority income | +10% per shrine, max 30% |
| S10 | Письменность | S | S09 | 140 | +0.5 base RP/month | +10% per shrine or knowledge house, max 30% |

Stone Age direction distribution: E6 / S2 / W2.

S01 covers improved stone tools and weapons, giving the early military direction a purpose.
S08 represents the metallurgical craft that leads toward bronze weapons.
Neither requires a new building or resource inventory.

### 9.2. Bronze Age — 12 technologies

| ID | Russian name | Dir | Requires | RP | Permanent effect | Practical acceleration |
|---|---|---|---|---:|---|---|
| B01 | Бронзовое литьё | E | 5 Stone incl. S08 | 180 | Enter Bronze Age; +10% wood/stone output in all provinces | +10% per quarry, max 20%; +10% known copper |
| B02 | Меры и веса | S | B01, S09 | 140 | −5% wood cost of ordinary construction | +10% per granary, max 20%; +10% if ≥3 owned provinces |
| B03 | Шерстяное ткачество | E | B01 | 140 | −15% winter firewood consumption | +10% per herding province, max 30% |
| B04 | Школы писцов | S | B01, S10 | 180 | −10% regular territorial authority upkeep | +10% per shrine or knowledge house, max 30% |
| B05 | Коневодство | W | B01 | 180 | −10% food cost of sending settlers | +10% per steppe/plains herding province, max 30% |
| B06 | Колесницы | W | B05, S06 | 220 | +10% attacking combat power on plains/steppe | +10% per sawmill, max 20%; +10% if ≥20 ready warriors |
| B07 | Практическое врачевание | S | B01 | 180 | −15% ordinary disease probability | +10% per housing building, max 30% |
| B08 | Соление и добыча соли | E | B01, S03 | 140 | −1 percentage point spoilage while owning known salt | +10% per granary, max 20%; +10% known salt |
| B09 | Ремесло престижных изделий | S | B01 | 140 | +25% authority income from amber and obsidian finds | +10% per shrine, max 20%; +10% known amber or obsidian |
| B10 | Развитые металлургические печи | E | B01, S02 | 240 | −15% wood cost of constructing quarries | +10% per quarry, max 30% |
| B11 | Бронзовое вооружение | W | B01 | 200 | Weapon power bonus rises to 10% while owning known copper | +10% per quarry, max 20%; +10% known copper |
| B12 | Алфавитные знаки | S | B01, S10 | 200 | +0.5 base RP/month | +10% per knowledge house, max 20%; +10% if ≥3 actual contacts |

Bronze Age direction distribution: E4 / S5 / W3.

### 9.3. Iron Age — 4 technologies

| ID | Russian name | Dir | Requires | RP | Permanent effect | Practical acceleration |
|---|---|---|---|---:|---|---|
| I01 | Железоделание | W | 5 Bronze incl. B10 | 320 | Enter Iron Age; −10% wood cost of recruiting warriors | +10% per quarry, max 30% |
| I02 | Железные инструменты | E | I01 | 260 | +15% wood/stone output in all provinces | +10% per sawmill, max 20%; +10% if ≥1 quarry |
| I03 | Железное вооружение | W | I01 | 280 | Weapon power bonus rises to 15%, independent of finds | +10% per quarry, max 20%; +10% if ≥20 ready warriors |
| I04 | Развитое алфавитное письмо | S | I01, B12 | 260 | −10% authority cost of sending settlers | +10% per shrine or knowledge house, max 30% |

Iron Age direction distribution: E1 / S1 / W2.

Total: 26 technologies, E11 / S8 / W7.
Total undiscounted cost: 4,200 RP.

### 9.4. Deliberate changes from the preliminary research document

- S01 gains a small military effect so warfare is meaningful from the start.
- B01 has an unconditional production benefit: entering Bronze Age must matter even without copper.
- S06 and B05 affect existing settlement costs instead of movement duration.
- B02 affects construction costs instead of the currently player-oriented exchange system.
- S10 and B12 provide +0.5 RP each instead of +1, limiting scientific snowballing.
- B06 is reduced to +10% to preserve terrain relevance.
- I01 affects existing recruitment costs for both player and AI.
- Practical boosts are repeatably evaluated speed modifiers, not free progress grants.

Transport cost effects avoid changing saved in-progress movement, route validation,
scout-only advantages and multiple movement subsystems before the intended redesign.

Historical dates remain informational, using the existing research document.
Do not add historically precise dates to gameplay eligibility rules.

## 10. Effect integration and stacking

Introduce a shared modifier resolver. UI must never duplicate technology formulas.

### 10.1. Economy and construction

| Effect | Existing integration point |
|---|---|
| Food production | economy.ts: report(), provinceReport(), foodProjection(), stepEconomy() |
| Wood/stone production | economy.ts: report(), including quarry flat production |
| Granary capacity | economy.ts: builtFoodCap(), foodCap(), materialCap() |
| Spoilage | finds.ts: spoilagePercent() |
| Authority income | economy.ts: monthlyAuthority(), populationAuthority() |
| Territorial upkeep | economy.ts: monthlyAuthority(), authorityUpkeep() |
| Find prestige | finds.ts: findAuthority() |
| Winter consumption | economy.ts: winterFirewood(), stepEconomy() |
| Disease | economy.ts: diseaseChance(), stepEconomy() |
| Construction costs | buildings.ts: canBuild(), startBuilding() |
| Settlement costs | settlers.ts: canSendSettlers(), sendSettlers() |
| Recruitment cost | armies.ts and armyAi.ts |

Existing report() does not receive Economy or tribe-wide modifiers.
Extend it with an optional typed modifier context with neutral defaults.
All production reports and forecasts must use the same context.
Initial map-start evaluation in tribes.ts uses neutral modifiers.

Production bonuses apply to the existing percentage pools.
Preserve existing seasonality, unrest, retraining and settlement penalties.
A farm producing no food during winter remains at zero after agricultural bonuses.

Example: flint +20, S01 +10, B01 +10, I02 +15.
Final material production modifier from those sources: +55%, not ×1.2×1.1×1.1×1.15.
A sawmill's existing +40 is added through the normal building modifier.

Ensure quarry flat output receives technology material modifiers exactly once.
No-technology output must remain bit-for-bit equivalent to the original economy.
Cap the total technology-only production bonus at +40% per production category.

S02 affects granary capacity, including the existing shared material-storage mechanic.
S03 and B08 apply after the existing salt-based spoilage calculation.
Final spoilage floor: 1%; preserve the original 2% salt floor without technologies.
B04 affects ordinary territorial upkeep, not distantUpkeep().
All costs use common integer helpers and existing stock units.
Affordability checks and actual deductions must always agree.

River provinces are determined by World.edgesOf and adjacency riverLength > 0.
Do not introduce a non-existent province.river property.
Strait edges do not qualify as rivers or ordinary land borders.

### 10.2. Combat effects

Weapon bonus is the highest applicable tier, never the sum:

- S01: +5%.
- B11 with known owned copper: +10%.
- I03: +15%.

If copper is lost, B11 falls back to S01 or zero until copper returns.
I03 supersedes B11 without requiring ownership of a particular resource.
B06 adds +10% when attacking in provinces with biome plains or steppe.
Do not use the generic battleTerrain() plains fallback for desert or other biomes.

Total technology combat power modifier is capped at +25%.

Apply technology power to the existing daily battle damage calculation.
Do not create warriors, increase displayed headcount or alter retreat thresholds.
Both sides calculate damage from their pre-casualty state for that day.
Technology modifies outgoing damage, not the opponent's incoming multiplier twice.

Preserve current terrain, river, attrition and numerical superiority modifiers.
Use safe integer arithmetic, with explicit rounding and overflow tests.
When no technology applies, the previous damage formula must remain equivalent.

Recruitment cost helper: recruitWoodPerWarrior(eco).
I01 changes WOOD_PER_WARRIOR from 100 to 90 hundredths per warrior.
Use it in player validation, AI affordability and every actual AI deduction.

Adapt strengthHundredths() and military forecasts for generic weapon advantages.
Do not count conditional chariot advantage outside a qualifying attack.
Add battle-report explanation for a technology advantage without revealing secret plans.

### 10.3. Effect ownership

Technologies belong to the tribe, not to the buildings or provinces.
Captured provinces adopt the new owner's technology modifiers immediately.
Completed discoveries are retained after losing the capital.
Destroyed tribes cease research.
No automatic transfer of a conquered tribe's entire knowledge tree.

Seceded tribes inherit a deep copy of completed technologies and completion ticks.
They do not inherit active research, partial progress, diffusion discounts or focus bonuses.
Already satisfied focus milestones are marked consumed in the child.
Their era is derived from inherited discoveries.
Their scientific capacity is recalculated from their own population and buildings.

## 11. Knowledge diffusion

Research cost is reduced by exposure to technologies already known by other tribes.

| Channel | Monthly discount accumulation |
|---|---:|
| Actual contact, peaceful shared land border | +1 percentage point |
| Same, friendly relationship | +2 percentage points |
| Successful existing material exchange | +4 percentage points per transaction |
| War | No transmission between the warring pair |
| Truce with shared land border | +1 percentage point |
| Rumours, unexplored foreign tribe or no active channel | 0 |

Friendly player relationship: tribe.attitude ≥ 30.
AI–AI friendly relationship: existing alliance, where applicable.
No invented AI–AI attitude matrix in 3.1.

Use actual province ownership and shared World.adjacency edges with length > 0.
Do not treat adjacency through straits as an ordinary land border.

Player–AI contact requires tribe.met.
AI–AI direct shared borders establish mutual knowledge contact.
No omniscient access to all foreign technologies.

Multiple neighbours contribute independently.
Maximum accumulation: 4 percentage points per technology per economic month.
Maximum lifetime discount: 40% of original cost.
Diffusion never removes prerequisites or grants completed technologies.

effectiveCost = baseCost × (100 - diffusionPercent) / 100

Example: B01 costs 180 RP.
After 20 months of friendly border contact with a tribe knowing B01:
discount = 40%; effective cost = 108 RP.

At the same research speed, this is a 1.67× acceleration over pioneering.
Practice and temporary focus affect speed; diffusion affects cost.
They must not be added together as percentage discounts.

Diffusion may accumulate for locked, available and inactive technologies.
Previously acquired discounts never disappear because of war or lost contact.
If the reduced cost falls below saved progress, complete on the next positively funded
research step; do not silently unlock technologies in an inactive slot.

### 11.1. Trade and processing order

Current trade() in diplomacy.ts records successful exchange through lastTradeMonth.
Use this authoritative cooldown state, not the bounded event journal.
A successful trade in economic month M is processed at boundary M+1.
Both participants may learn from the exchange.
The existing trade cooldown prevents unlimited discount farming.

Use completed technology snapshots taken before the current research pass.
A technology completed this month cannot spread during the same monthly pass.
If the pair is at war at processing time, skip its exchange contribution.
Other peaceful neighbours remain valid sources during a war.

The current game lacks autonomous general-purpose AI–AI exchanges.
Do not add a separate trade economy merely for research.
AI–AI and player–AI passive diffusion use identical rates and caps.
Stage 3.3 can add new trade channels through the same diffusion resolver.

## 12. AI research

AI and player use identical prices, prerequisites, speed formulas, discounts and effects.
No scripted free discoveries or date-driven era upgrades.

Review AI research orders once per economic month.
Only select valid technologies matching their direction.

For each eligible technology calculate an integer priority:

score = 20 + need + applicability + gateValue + progressValue + diffusionValue

| Component | Initial value |
|---|---|
| Food technology, forecast ≤3 months | +60 |
| Food technology, forecast 4–6 months | +30 |
| Authority improvement during unrest | +55 |
| Authority improvement with negative monthly balance | +35 |
| Weapon technology during war | +60 |
| Weapon technology facing an immediate known threat | +35 |
| Applicable production or storage improvement | +20 |
| Disease prevention after recent population losses | +20 |
| Technology directly contributing to an era gate | +20 |
| Eligible era gateway | +45 |
| Literacy while peaceful and well fed | +15 |
| Practical acceleration | +practicePercent |
| Existing research progress | up to +30 |
| Diffusion discount | up to +20 |

Only award applicability when the technology benefits the actual tribal economy.
AI cannot use undiscovered finds or hidden foreign information.
Compare candidates using score adjusted for estimated remaining research work.
Use integer cross-multiplication instead of floating-point division for ranking.
Tie-breaking order: greater progress, lower base cost, stable technology ID.

Retain the current technology unless:
- It completed; or
- A severe new crisis warrants switching and another candidate scores ≥150% as high.

Never abandon research above 80% completion solely for a small efficiency gain.
Paused progress remains preserved exactly as for the player.

### 12.1. AI effort allocation

| Situation | Economy | Society | Warfare |
|---|---:|---:|---:|
| Severe famine | 75% | 15% | 10% |
| Active war | 30% | 10% | 60% |
| Authority crisis | 35% | 50% | 15% |
| Peace and food security | 40% | 35% | 25% |
| Era gateway available, no crisis | 20% each non-gateway; 60% gateway |

Famine takes precedence over war, war over authority crisis, then era advancement.
Apply redistribution if a direction has no available technology.
Activate temporary focus for useful active research rather than empty directions.

### 12.2. AI construction adaptation

Current ai.ts uses BUILD_ORDER = granary, farm, shrine.
Extend its deterministic decision logic rather than making a separate AI economy.

- Prioritise food security and authority during emergencies.
- Consider a quarry when stone is scarce and suitable land exists.
- Consider a knowledge house if forecast ≥9 months, authority is stable,
  population supports an additional scholarly group and construction is affordable.
- Never build additional research houses solely to exceed the scientific cap.
- Consider sawmills and relevant practice buildings after essential needs.

Preserve existing construction reservations, settler behaviour and ordinary AI decisions.
Existing AI-specific expansion and growth rules remain outside research parity.

## 13. Monthly simulation order

Use the existing economic month boundary in sessionStep.ts / stepDay().
Do not run research from UI rendering, elapsed wall time or historical year changes.

1. Existing economy updates for player and AI, using previously completed technologies.
2. Existing construction completion, settlement, secession and contact updates.
3. Existing monthly diplomatic and army updates, preserving their relative ordering.
4. Refresh legitimate known finds and research-relevant knowledge contacts.
5. Freeze all living owners' completed technologies, population and practical inputs.
6. Accumulate diffusion from frozen completed technologies.
7. Award newly reached focus milestones.
8. Advance research simultaneously for all living owners.
9. Commit completions and derived era changes in stable owner/technology ID order.
10. Emit chronicle events and update permissible foreign intelligence.
11. AI selects and allocates research for the following economic month.
12. Continue existing statistics, outcome checks and save scheduling.

New technology effects apply to subsequent simulation operations, not retroactively.
Construction completed this month may accelerate the research pass.
A newly selected AI research order starts advancing on the following boundary.
Initialize first AI research orders at game creation to avoid an artificial one-month delay.

For AI finds, explicitly discover finds in owned provinces.
Current AI research must not rely on the player's knownFinds or visibility array.
Do not reveal AI finds to the player through this operation.

Process a month's research exactly once, even during batched high-speed simulation.
Daily ticks, paused frames and calendar compression cannot duplicate monthly progress.

## 14. Events and chronicle

New typed GameEvent kinds:

- technologyCompleted: tick, technology
- eraAdvanced: tick, era, gatewayTechnology
- knownTribeEraAdvanced: tick, tribe, era
- researchFocusAvailable: tick, source

Example Russian text:

"Наш народ освоил плуг. Урожайность полей увеличилась на 15%."
"Начался бронзовый век. Мы освоили бронзовое литьё."
"Наши соседи вступили в железный век."
"Развитие земледелия дало возможность ускорить хозяйственные исследования."

Gateway discovery produces one combined player notification, not two overlapping popups.
Both completion and era transition remain represented in persistent research history.
Do not flood the journal with monthly research progress or diffusion changes.

The existing MAX_EVENTS = 50 remains unchanged.
Research history is reconstructed from persistent technology completion ticks.
Do not use journal events as the authoritative research state.

Pause behaviour: era notifications do not forcibly pause the game.
An optional auto-pause on research completion can be added if playtesting justifies it.
Do not interfere with the existing pending choice modal or contact queue.

## 15. User interface

Add a top-bar era label and a research-window entry near the current date.
Date and tribal era are separate concepts.

Window tabs: "Технологии" and "Народы".

### 15.1. Technology window layout

    ┌──────────────────────────────────────────────────────────────┐
    │ ТЕХНОЛОГИИ                  Каменный век          [Закрыть] │
    │ Технологии  [Народы]                    Темп: 8,00 / мес.   │
    ├──────────────────────────────────────────────────────────────┤
    │ ХОЗЯЙСТВО          ОБЩЕСТВО           ВОЕННОЕ ДЕЛО          │
    │ Плуг               Письменность       Обработка меди        │
    │ ███████░░░ 70%      ███░░░░░░░ 30%     ██░░░░░░░░ 20%      │
    │ 40% усилий         35% усилий         25% усилий            │
    │ 8 мес.             22 мес.            31 мес.               │
    │ [−] [+]            [−] [+]            [−] [+]               │
    ├─────────────────────────────────────┬────────────────────────┤
    │ Каменный век | Бронзовый | Железный  │ ПЛУГ                   │
    │                                     │                        │
    │ Хозяйство   [S02]──[S03]             │ Урожайность полей +15% │
    │             [S04]──[S05] ── ...     │ Стоимость: 100        │
    │             [S06]  [S07]             │ Изучено: 70           │
    │ Общество    [S09]──[S10] ── ...     │ Поля: +20% к скорости  │
    │                                     │ Знания соседей: −0%    │
    │ Война       [S01]  [S08] ── ...     │                        │
    │                                     │ [Приостановить]        │
    ├─────────────────────────────────────┴────────────────────────┤
    │ Бронзовый век: освоено 3 из 5; требуется обработка меди.    │
    └──────────────────────────────────────────────────────────────┘

The sketch is structural, not a final visual asset.
Three horizontal direction lanes; three era columns with internal dependency columns.
Show the entire tree, including future eras and unmet prerequisites.
Use horizontal scrolling for later eras and keep active research controls visible.
Selecting a card shows its exact current effect, requirements and research breakdown.
An independent button starts research; inspecting a technology does not replace a slot.

Card states: completed, active, available, locked, previously researched and paused.
Use icons, border treatment and text, not colour alone.
Display ordinary progress in percent and ETA in economic months.
Show historical completion date only when the calendar model can provide it correctly.

Effort controls must preserve a total of 100%.
Increasing one direction reduces the others proportionally, with stable rounding.
Provide presets and an explicit indication of effective redistributed effort.

### 15.2. Research details

Explain every contribution:

- Basic capacity and population contribution.
- Research buildings and supported scholarly groups.
- Literacy contribution.
- Famine and unrest penalties.
- Configured and effective direction effort.
- Relevant practical sources, current bonus and maximum.
- Temporary bonus duration.
- Base cost, diffusion discount and effective cost.
- Estimated remaining economic months.

Do not expose an accumulated RP wallet.
Show "темп исследований" and "ход исследования" rather than unexplained abbreviations.

### 15.3. Peoples comparison

The second tab contains the player and actually contacted tribes only.

    Народ          Эпоха           Известные открытия    Сведения
    Наш народ      Каменный век    6 из 26              Сейчас
    Велгоры        Бронзовый век   8 известно            2 мес. назад
    Радары         Каменный век    4 известно            5 мес. назад

Show known achievements and potential knowledge exchange sources.
Store last observed foreign era, completed technology IDs and observation month.
Refresh observations on actual first contact, peaceful border contact or exchange.
During war, previously obtained information remains visible but becomes stale.
Unknown tribes, exact foreign effort allocations and secret research are not revealed.

Add a compact research section to the existing tribe window.
Never label stale or incomplete intelligence as an exact current technological ranking.
No technology map mode or global leaderboard exposing undiscovered nations.

### 15.4. Visual and interaction requirements

Follow the current parchment-and-ink style, Ysabeau Office and Phosphor Duotone.
No glowing branches, gradients, emojis, neon highlights or miniature unreadable labels.
Window must work at common desktop resolutions, including 1280×720.
Escape closes the window through the existing window-management mechanism.
Refresh only when relevant data changes, not once per animation frame.
Destroy listeners and tooltip instances when the session is disposed.

## 16. Persistent state and save migration

Research belongs inside Economy, because both player and Tribe already own Economy.
Do not create a separate player-only research state or put mutable knowledge in World.

Proposed ResearchState:

    completed: Partial<Record<TechId, number>>       // completion tick
    progress: Partial<Record<TechId, number>>        // hundredths of RP
    active: Record<DirectionId, TechId | null>
    effort: Record<DirectionId, number>
    diffusion: Partial<Record<TechId, number>>       // integer percent, 0..40
    focusUntil: Partial<Record<DirectionId, number>> // exclusive economic month
    focusOpportunities: FocusOpportunity[]
    claimedMilestones: ResearchMilestoneId[]
    intelligence: ResearchIntel[]

Canonical direction order: economy, society, warfare.
Completion ticks are actual simulation ticks, not historical year numbers.
Remove completed technologies from active slots and partial-progress records.
The next era is derived from completed gateways.

Research intelligence records include owner ID and observation month.
Remove obsolete records when the corresponding foreign owner is destroyed.
Clear old identity-linked observations before a destroyed tribe ID can be reused.
Diffusion discounts are retained because learned knowledge belongs to the recipient.

### 16.1. Migration

Current SAVE_VERSION = 11. Increase to 12, unless another stage has already used it.

- Migrate supported versions 2–11 through all existing migrations first.
- Initialize research for the player and every restored tribe.
- Existing saves start with no completed research and retain all current abilities.
- No retroactive research grants based on the age of an old save.
- Old saves without tribes retain the existing restoration behaviour.
- Initialize research through newEconomy() for newly spawned tribes.
- Explicitly handle inherited completed technologies in stepSecession().

Research activation and focus commands must participate in normal save scheduling.
Do not rely only on monthly autosaves for changes made while paused.

### 16.2. Validation

Reject malformed new-version saves rather than silently accepting broken research:

- Unknown technology IDs, duplicate IDs and invalid directions.
- Invalid effort sum, negative values or non-multiples of five.
- Non-integer or unsafe progress, costs or timestamps.
- Diffusion outside 0..40.
- Active technologies violating prerequisites or direction.
- Completed technologies lacking required prerequisites.
- Era gateways without sufficient prerequisite-era discoveries.
- Invalid focus opportunities, duplicate milestones or impossible expiry values.
- Future completion ticks and invalid foreign owner references.

Allow inactive progress exceeding the newly discounted cost but never base cost.
A discount may make a partially researched technology ready for its next funded step.
Serialize canonical collections in deterministic order.
Separate persistent state from computed research forecasts and modifier caches.

## 17. Architecture and file-size constraints

Pure simulation in src/game; data in src/content; Russian text in src/i18n.
No DOM, renderer, wall-clock time, Math.random or forbidden transcendental functions.
Follow existing ESLint restrictions documented in src/game/README.md.

Proposed new modules:

| File | Responsibility |
|---|---|
| src/content/technologies/types.ts | Stable identifiers, declarative definitions |
| src/content/technologies/stone.ts | Ten Stone Age definitions |
| src/content/technologies/bronze.ts | Twelve Bronze Age definitions |
| src/content/technologies/iron.ts | Four Iron Age definitions |
| src/content/technologies/index.ts | Catalogue and dependency validation |
| src/game/researchTypes.ts | State, commands, defaults and era derivation |
| src/game/researchRules.ts | Eligibility, selection, effort and focus commands |
| src/game/researchPractice.ts | Deterministic practical-source aggregation |
| src/game/researchSpeed.ts | Capacity, allocation, progress and ETA |
| src/game/researchDiffusion.ts | Contact channels and capped discounts |
| src/game/researchFocus.ts | Milestones, opportunity lifecycle |
| src/game/researchEffects.ts | Shared typed modifier resolution |
| src/game/researchStep.ts | Simultaneous monthly world research pass |
| src/game/researchAi.ts | Candidate scores, priorities and allocations |
| src/game/researchIntel.ts | Foreign knowledge observations |
| src/game/researchSave.ts | Validation and migration |
| src/ui/researchWindow.ts | Window lifecycle and tab coordination |
| src/ui/researchTree.ts | Tree layout, dependencies and interaction |
| src/ui/researchDetails.ts | Active slots, effort controls and details |
| src/ui/researchComparison.ts | Known peoples overview |
| src/ui/researchModel.ts | Presentation model using pure game queries |

Extract cohesive modules where necessary.
Observed existing file sizes: armies.ts ≈457 lines, gameSession.ts ≈451,
battles.ts ≈446; save.ts and economy.ts also require careful splitting.
Do not make these files larger through inline research implementations.

Suggested extractions: economyProduction.ts, saveValidation.ts, saveMigration.ts,
armyRecruitment.ts, battleDamage.ts and sessionResearch.ts.
Target new modules below 300 lines where practical; hard limit 450 lines.
Avoid unrelated large-scale refactors and re-export moved public APIs when useful.

## 18. Balance targets and automated bot tests

Minimum independent route to Bronze Age costs approximately 600 RP before discounts.
Minimum independent route to Iron Age costs approximately 1,600 RP in total.
Actual duration depends on prerequisites, allocation, construction and crisis penalties.

Initial test targets for surviving, competently managed tribes:
- First meaningful discovery: 8–30 economic months.
- Bronze Age: 4–10 economic years.
- Iron Age: 10–22 economic years.
- Complete all 26 technologies: approximately 25–45 economic years.
- At equal conditions, full diffusion should accelerate research by approximately 1.67×.

These targets are hypotheses. The author wants longer full campaigns;
they do not prescribe the final duration of a complete six-era game.
At current speed 5, ten economic years take roughly 12 minutes without pauses.
At speed 30, the same simulation takes roughly two minutes.
Historical compression must not alter any of these research-work requirements.

Run pure unit tests plus long headless bot simulations using production commands.
Use at least five verified seeds: forest, steppe, coastal, find-rich and find-poor.
Record actual seed strings, starting conditions and reachable resource geography.
Do not claim these categories before inspecting the generated worlds.

Bot policies: balanced, agricultural, military, literacy-first and isolated.
Test both the actual victory rules and a harness-only continuation after victory.
Never weaken production victory rules merely to make the research benchmark pass.

Required assertions and reports:

- Exactly 26 technologies; acyclic dependencies; reachable gateways.
- Different valid routes reach Bronze and Iron without completing every prior node.
- Independent Iron Age progression without copper, salt, rivers or contacts.
- No mandatory knowledge house or literacy-first strategy.
- Practice bonuses react to construction completion, loss and capture.
- Zero-effort research, reassignment, pausing and overflow behave as specified.
- AI/player parity for every effect, research calculation and construction cost.
- Diffusion caps, trade cooldown, war interruption and no same-month chain propagation.
- Population 300 versus 3000 produces no uncapped research advantage.
- Research remains possible during combined famine and unrest.
- Save/load mid-research produces identical future state and discovery ticks.
- Secession, conquest, extinction and recycled owner IDs preserve valid knowledge.
- Identical seed and commands produce identical hashes over 100 economic years.
- High-speed tick batching produces identical simulation results to single-day steps.
- Record research timing, era distributions, food security, wars, survival and victory dates.
- Compare literacy-first versus practical-first survival and gateway timing.
- Record the percentage of ordinary campaigns ending before Bronze or Iron Age.

If fewer than half of competent surviving bots reach Iron before victory,
investigate research prices, AI priorities and the existing victory pacing.
Do not silently expand scope into victory-system redesign.

## 19. Implementation plan — 10 tasks

| Task | Files and work | Verification |
|---|---|---|
| T01 | technologies/*.ts, researchTypes.ts: catalogue, IDs, era gates, defaults | Exactly 26 nodes, no cycles, multiple valid gateway routes |
| T02 | researchRules.ts, researchSpeed.ts: commands, effort, progress, ETA | Integer arithmetic, switching, zero effort, completion tests |
| T03 | buildings.ts, researchPractice.ts, researchFocus.ts, ai.ts: knowledge house, practice and focus | Costs, slots, caps, completion, capture and opportunity lifecycle |
| T04 | researchEffects.ts, economy.ts, finds.ts, settlers.ts, economyProduction.ts: civilian effects | Neutral baseline, every effect, identical UI forecasts and deductions |
| T05 | armyRecruitment.ts, armies.ts, armyAi.ts, battles.ts, battleDamage.ts, strength.ts | Equal player/AI prices, combat caps, terrain and weapon-tier tests |
| T06 | researchDiffusion.ts, researchIntel.ts, diplomacy.ts, tribes.ts | Peace, war, trade, AI–AI contact, no hidden-information leakage |
| T07 | researchAi.ts, researchStep.ts, sessionStep.ts, secession.ts, events.ts | Simultaneous progress, AI decisions, inheritance and chronicle |
| T08 | researchSave.ts, save.ts, saveValidation.ts, saveMigration.ts | Versions 2–11 migration, malformed input, deterministic round-trip |
| T09 | researchWindow.ts, researchTree.ts, researchDetails.ts, researchComparison.ts, topBar.ts, tribeWindow.ts, i18n/ru.ts | Browser screenshots, controls, accurate tooltips, lifecycle cleanup |
| T10 | Research tests, existing simulation tests, tools/playtest, documentation | Five-seed matrix, 100-year determinism, lint/build, playtest and review |

Each task ends with focused tests and a reviewable commit during implementation.
Use the existing repository test conventions rather than introducing a new framework.
Resolve current >450-line files touched by this work through cohesive extractions.
Do not start 3.2 implementation inside these tasks.

## 20. Acceptance criteria

Stage 3.1 is ready for author acceptance only when:

- All 26 technologies have implemented, observable effects.
- All three directions can be used from the start and independently prioritised.
- Related buildings visibly accelerate the appropriate research.
- Research buildings are useful but optional.
- Temporary direction bonuses work and are clearly explained.
- Every living tribe can develop independently and enter different eras.
- Peaceful knowledge exchange provides a meaningful discount capped at 40%.
- AI does not receive hidden research advantages or secret information.
- Technology effects agree with production forecasts, costs and combat calculations.
- Research survives save/load, old saves migrate, and invalid saves are rejected.
- Existing regression tests, lint, type checks and production build pass.
- Touched source files stay within the 450-line limit.
- Determinism and balance reports are attached to the implementation review.
- Technology UI is inspected in a real browser, including at 1280×720.
- Simulation and rendering remain responsive, targeting the existing 60 FPS goal.
- Author completes a playable session and understands why research speed changes.

Code completion alone does not constitute author acceptance.

## 21. Risks and open design decisions

| Risk | Mitigation |
|---|---|
| Large tribes research too quickly | Hard population and scholarly capacity caps |
| Research becomes a mandatory literacy rush | Literacy contributes at most 1 RP/month |
| Optional building becomes economically mandatory | Limit its contribution to 2 RP/month |
| Three directions create micromanagement | Presets, persistent progress, automatic redistribution |
| Warfare dominates the early game | Weapon tiers replace one another; combat cap 25% |
| Small battles hide percentage differences through rounding | Test actual damage breakpoints and outcomes |
| Era advancement becomes a single forced path | Count-based gates and optional technologies |
| Copper-poor tribes cannot progress | No mandatory resource ownership |
| AI wastes research on irrelevant coastal or resource technologies | Applicability-aware priorities |
| Diffusion makes pioneering pointless | Discount requires time, contact and remaining research |
| Trade or repeated construction creates exploitable rewards | Cooldowns, continuous bonuses and one-time milestones |
| Technology effects are duplicated inconsistently in UI | Shared pure modifier and cost helpers |
| Historical calendar distorts research pacing | Economic month separation |
| Existing victory ends campaigns too early | Measure ordinary campaigns before changing victory rules |
| Stage 3.2 invalidates metal technology effects | Stable IDs, typed effects and replaceable resource-access checks |
| Research system expands into excessive infrastructure | One building, three slots, no scientific resource inventory |

Decisions requiring author validation: the optional knowledge house compromise,
the exact balance values, temporary bonus milestones, and the proposed substitutions
of transport and exchange effects with existing construction and settlement costs.

Actual extraction, employment of scientists and advanced diplomacy remain future work.
The specification is implementation-ready in structure, but numerical balance and
browser integration remain unverified until the implementation and test tasks are run.

## 22. Для автора

- У каждого народа будет своё развитие: один уже освоил бронзу, другой ещё живёт в каменном веке.
- Одновременно можно изучать хозяйство, общество и военное дело.
- Ты сам решаешь, куда направить больше усилий: например, 70% на войну, остальное на хозяйство и общество.
- Построил много полей — быстрее освоишь плуг и другие земледельческие открытия.
- Появится отдельный «Дом знаний», который поможет исследованиям, но строить его необязательно.
- За достижения можно будет временно ускорять выбранное направление на 25%.
- Чтобы войти в новую эпоху, не потребуется изучать всё подряд.
- В первой версии будет 26 технологий: от каменных орудий до железного вооружения.
- Каждое открытие даст реальную пользу: больше еды, дешевле строительство, сильнее войско и так далее.
- Соседи будут сами выбирать исследования и развиваться по тем же правилам.
- Дружить с развитым народом выгодно: его знания могут уменьшить стоимость открытия на 40%.
- В отдельном окне можно будет посмотреть дерево технологий и сравнить развитие известных народов.
- Настоящую добычу меди, олова и железа предлагаю добавить следующим подэтапом, а затем развить систему учёных.
- Скорость развития проверим на ботах и в обычной игре, чтобы эпохи не пролетали слишком быстро.