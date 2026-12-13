# Milestone 3 — Historical Calendar and Campaign Pacing

Repository: LazerProOk1/glowing-octo-fishstick
Branch: stage-2-6-playtest
Date: 2026-12-13
Status: Proposed design, ready for implementation planning
Scope: Milestone 3.1 foundation and subsequent historical eras

## Для автора

- Начинаем, как сейчас, 1 марта 3000 года до нашей эры.
- В игре будет два времени: историческое и хозяйственное.
- Хозяйственный год остаётся прежним: 365 дней, четыре сезона, урожай и зима.
- В древности за один такой год могут пройти десятки исторических лет.
- Чем ближе современность, тем медленнее движется историческая дата.
- В космическую эпоху история будет идти по месяцам, а не десятилетиями.
- Если большинство народов опережает историю, календарь ускоряется и догоняет их.
- Один отсталый народ не сможет специально задерживать развитие всего мира.
- Предлагаю три режима: короткий, стандартный и эпический.
- Стандартный — ориентировочно 11 часов на третьей скорости без пауз.
- Эпический — около 22 часов; на пятой скорости всё значительно быстрее.
- Вместо мелькания годов покажем десятилетия, исторические рубежи и летопись.
- Даты не запрещают открытия: можно создать промышленность раньше нашей истории.
- В поздней игре можно выбрать календарь, в котором год действительно равен году.
- Рекомендую стандартный режим по умолчанию, а окончательные цифры выбрать после игры.


## 1. Source material and design decisions

The following files were read in full from stage-2-6-playtest:

- docs/feedback/2026-12-13-milestone-3-answers.md
- docs/research/2026-12-13-time-pacing.md
- docs/SPEC.md
- src/game/calendar.ts
- src/game/clock.ts
- src/game/seasons.ts
- src/ui/topBar.ts
- src/game/save.ts (additional inspection for migration requirements)

The author's latest answers supersede the earlier research recommendations.

In particular, reject the original 165-cycle campaign as the default,
the recommendation to keep historical time entirely independent of world
development, and the proposed five historical years per late-game cycle.

Retain the research's separation of historical and economic time, continuous
civilization development, independent technological eras, and early victories.

No repository files were modified. Numerical parameters below are proposed
balance values, not results from an implemented simulation or playtest.


## 2. Fundamental architecture: two calendars, one simulation

There is only ONE simulation clock.

### 2.1. Economic time

The existing Clock.tick remains the authoritative simulation time.

One tick = one economic day.
One economic cycle = 365 days.
One economic year = twelve existing calendar months.

Economic time controls:

- Food production, consumption and spoilage.
- Agriculture, livestock, population growth and famine.
- Construction, training and technological research.
- Movement, battles, scouting and settlement.
- Diplomacy, tribute, truces and cooldowns.
- Seasonal effects and visual snow coverage.

Nothing in these systems is multiplied by historical compression.

A compressed century does not cause a hundred winters, demographic
updates, tribute payments, construction completions or AI decisions.

### 2.2. Historical time

A second counter represents the approximate historical date of the world.

It starts at the same date as the economic calendar, but advances by
a configurable number of historical days per economic day.

Historical time controls presentation only:

- Historical dates in the top bar.
- Historical milestones.
- Chronicle timestamps.
- Historical campaign summaries.

It never controls technological eligibility, resource production,
military strength, random events or victory conditions.

All civilizations share one historical date, but have independent eras.

Example: 900 BC; the player is in the Iron Age, one neighbour remains
in the Bronze Age, another has entered the Middle Ages.

This is valid alternative history, not an error to be corrected.


## 3. Campaign pacing profiles

Three independent controls must not be confused:

1. Game speed: economic days processed per real second.
2. Campaign length: intended amount of meaningful development.
3. Historical compression: historical years represented by each cycle.

Game speed remains unchanged and is adjustable during play.

Campaign length is selected when creating a world and stored in its save.

### 3.1. Nominal historical compression

All historical boundaries below refer to 1 March.
They are balancing anchors, not mandatory technological transitions.

| Historical interval | Reference era | Short | Standard | Epic |
|---------------------|---------------|------:|---------:|-----:|
| 3000–2500 BC        | Stone         |    50 |       25 | 12.5 |
| 2500–1200 BC        | Bronze        |    50 |       25 | 12.5 |
| 1200 BC – 500 AD    | Iron          |    50 |       25 | 12.5 |
| 500–1750 AD         | Medieval      |    25 |     12.5 | 6.25 |
| 1750–2000 AD        | Industrial    |     5 |      2.5 | 1.25 |
| 2000 AD onward      | Space         |     1 |      0.5 | 0.25 |

Values are historical years per 365 economic days.

The final row corresponds to 12, 6 or 3 historical months per cycle.
Values below one are intentional: late history receives greater detail.

These are nominal rates. Actual rates are smoothly interpolated near
boundaries and may temporarily increase when world development is ahead.

### 3.2. Reference campaign duration

Existing speeds from clock.ts:

| Speed | Days/second | One economic cycle |
|------:|------------:|-------------------:|
| 1     |           1 |          365.00 s  |
| 2     |           2 |          182.50 s  |
| 3     |           5 |           73.00 s  |
| 4     |          10 |           36.50 s  |
| 5     |          30 |           12.17 s  |

Reference horizon: 1 March 2100 AD.

| Reference era | Short cycles | Standard cycles | Epic cycles |
|---------------|-------------:|----------------:|------------:|
| Stone         |           10 |              20 |          40 |
| Bronze        |           26 |              52 |         104 |
| Iron          |        33.98 |           67.96 |      135.92 |
| Medieval      |           50 |             100 |         200 |
| Industrial    |           50 |             100 |         200 |
| Space         |          100 |             200 |         400 |
| Total         |       269.98 |          539.96 |     1079.92 |

There is no year zero: 3000 BC to 2100 AD is 5099 years.

| Profile  | Speed 3    | Speed 5   |
|----------|-----------:|----------:|
| Short    |     5.47 h |    0.91 h |
| Standard |    10.95 h |    1.82 h |
| Epic     |    21.90 h |    3.65 h |
| Existing uncompressed calendar | 103.40 h | 17.23 h |

Formula: hours = cycles * 365 / daysPerSecond / 3600.

These are theoretical active-running durations to the reference date,
without world acceleration, pauses, performance losses or early victories.
They are not promises about the duration of a completed campaign.

For example, a Standard campaign with 70% of simulated days processed
at speed 3 and 30% at speed 5 takes approximately 8.21 running hours.
Two hours of pauses would bring total elapsed play time to 10.21 hours.

The calendar must never end the game merely because it reaches 2100.

### 3.3. Campaign length must affect actual progression

Changing calendar labels alone does not make a campaign longer.

Proposed initial research-cost multipliers relative to Short:

- Short: x1.
- Standard: x2.
- Epic: x4.

Apply to base technology costs once; do not also divide research output.
Preserve practice bonuses, research priorities and neighbour discounts.

Initial research balance targets, measured in economic cycles:

| Player milestone | Short | Standard | Epic |
|------------------|------:|---------:|-----:|
| First useful technology | 0.5 | 1 | 2 |
| Enter Bronze Age        | 8–12 | 16–24 | 32–48 |
| Enter Iron Age          | 30–40 | 60–80 | 120–160 |

These targets extend section 5.4 of the existing time-pacing research.

They are calibration targets, not minimum waiting periods. An efficient
civilization may advance considerably earlier.

Do not globally multiply construction times, food costs or army movement
by the campaign length multiplier. Players should have time to USE their
technologies, rather than spend more time watching construction queues.

If Epic becomes repetitive, rebalance individual technologies and era
content instead of introducing additional mandatory waiting.


## 4. Smooth historical compression

Abruptly switching from 25 historical years per cycle to 2.5 would make
the calendar visibly inconsistent. Use a smooth date-dependent curve.

Define transition half-widths:

| Historical boundary | Transition starts | Transition ends |
|---------------------|-------------------|-----------------|
| 2500 BC             | 2550 BC           | 2450 BC         |
| 1200 BC             | 1250 BC           | 1150 BC         |
| 500 AD              | 450 AD            | 550 AD          |
| 1750 AD             | 1725 AD           | 1775 AD         |
| 2000 AD             | 1990 AD           | 2010 AD         |

Some initial transitions have identical rates on both sides.
Keep them in the data table for future balance adjustments.

Interpolate the reciprocal of the compression rate, not the rate itself.

    pLeft  = 1 / leftRate
    pRight = 1 / rightRate
    x      = clamp((historicalDate - start) / (end - start), 0, 1)
    w      = x * x * (3 - 2 * x)
    pace   = lerp(pLeft, pRight, w)
    rate   = 1 / pace

Here pace means economic cycles per historical year.

This produces a continuous slowdown and approximately preserves the
reference duration budget across symmetric transition windows.

Example, Standard profile around industrialization:

| Historical date | Historical years/cycle |
|-----------------|-----------------------:|
| 1725 AD         |                  12.50 |
| 1737.5 AD       |                   7.69 |
| 1750 AD         |                   4.17 |
| 1762.5 AD       |                   2.86 |
| 1775 AD         |                   2.50 |


## 5. Adaptive world acceleration

### 5.1. Why neither the player nor the leader should control history

Using the player's era encourages deliberately delaying research.

Using the leading nation's era allows one unusually successful AI
civilization to determine the calendar for everyone.

Using population-weighted averages allows the largest empire to
dominate historical time through conquest and demographic growth.

A simple mean also hides important distinctions between one extremely
advanced nation and several independently advanced nations.

Recommended solution: a persistent, equal-weight world consensus.

### 5.2. World development consensus

Assign era ranks:

Stone = 0, Bronze = 1, Iron = 2,
Medieval = 3, Industrial = 4, Space = 5.

At world creation, establish a fixed cohort of founding civilizations.
Include the player and every original AI civilization, even undiscovered ones.

Each founder receives one persistent historical vote.

Maintain the highest legitimately achieved era for each founding lineage.
New splinter states inherit their parent's lineage and do not add votes.
If an original civilization disappears, retain its achieved-era record.

For N original lineages:

    quorum = max(2, ceil(2 * N / 3))

The consensus era is the highest era reached by at least quorum lineages.

For worlds generated with exactly one civilization, use its own achieved era.

Examples with six founders, quorum = four:

| Achieved era ranks | Consensus |
|--------------------|-----------|
| 0, 0, 0, 0, 0, 2   | Stone     |
| 0, 0, 1, 1, 1, 1   | Bronze    |
| 0, 1, 1, 2, 2, 2   | Bronze    |
| 0, 1, 2, 2, 2, 3   | Iron      |
| 2, 2, 2, 2, 2, 2   | Iron      |

This measures broad historical development rather than the strongest empire.

Update the achieved-era records immediately when technologies unlock an era.
Recalculate the consensus at economic month boundaries.

### 5.3. Detect whether history is lagging behind development

Reference dates for era entry:

| Era | Expected historical date | Full-boost lead |
|-----|--------------------------|----------------:|
| Bronze     | 2500 BC | 500 years |
| Iron       | 1200 BC | 500 years |
| Medieval   | 500 AD  | 300 years |
| Industrial | 1750 AD | 100 years |
| Space      | 2000 AD |  50 years |

Let G be the consensus era and H the current historical date.

    lead = max(0, expectedDate[G] - H)
    x = clamp(lead / fullBoostLead[G], 0, 1)
    targetBoost = 1 + 2 * smoothstep(x)

For Stone Age, targetBoost = 1.

The resulting multiplier is between x1 and x3.

    effectiveRate = nominalRate * currentBoost

The direction is deliberately counterintuitive:

When the world develops EARLIER than its reference date, the historical
calendar moves FASTER, allowing the date to catch up with development.

Do not directly substitute the compression rate of the achieved era.
That would slow history precisely when the author wants it accelerated.

### 5.4. Worked example

The Standard campaign is currently in 2700 BC.

Four of six founding civilizations have entered the Bronze Age.

Expected Bronze date: 2500 BC.
Historical lead: 200 years.
Full-boost lead: 500 years.

    x = 200 / 500 = 0.4
    smoothstep(0.4) = 0.352
    targetBoost = 1.704
    nominalRate = 25
    target effectiveRate = 42.6 historical years/cycle

The economy continues to process exactly 365 days per cycle.

As the historical date approaches 2500 BC, the boost gradually disappears.

If the entire world reaches the Iron Age extremely early, acceleration
may approach x3. Historical time still advances continuously.

### 5.5. Rate smoothing and anti-abuse rules

Move the current boost toward its target every economic day.
Maximum boost change: approximately 1.0 per economic cycle.

Reaching x3 from x1 therefore takes approximately two cycles.

Additional safeguards:

- Consensus never decreases because of political collapse.
- Destroying an undeveloped civilization cannot remove its vote.
- Creating dozens of splinter tribes cannot manufacture additional votes.
- Population, territory and player-controlled research priorities do not
  directly affect the calendar multiplier.
- Historical acceleration never grants resources or free research.
- Historical time never moves backwards.
- There is no negative acceleration for worlds that develop slowly.
- A calendar milestone never provides a claimable material reward.

Deliberately delaying research therefore provides no economic advantage.

Trade-off: if most original civilizations were exterminated before
advancing, surviving nations may be unable to activate later boosts.
This is intentional protection against conquest-based manipulation.
The nominal historical calendar continues normally regardless.

A world founded with only two civilizations requires agreement from both.
This small-world exception is acceptable because the calendar grants
no mechanical advantage.

If all civilizations reach an era normally, the consensus condition
is necessarily satisfied.


## 6. Late-game calendar and player control

Default late-game presentation uses historical months.

At Space Age nominal rates:

| Profile | Historical month at speed 3 | At speed 5 |
|---------|-----------------------------:|-----------:|
| Short   |                       6.08 s |     1.01 s |
| Standard|                      12.17 s |     2.03 s |
| Epic    |                      24.33 s |     4.06 s |

Calculated using the average historical month length of 365/12 days.

This provides a slower, more detailed historical presentation resembling
the experience requested by the author.

The five existing game speeds remain available throughout every era.

Optional new-world setting:

    Поздний календарь:
    [ По режиму партии ] [ Год за год ]

The second option replaces the final nominal compression rate with 1.0.
Use the same smooth transition between 1990 and 2010.

From 2010 onward, one historical day equals one economic day.

This changes calendar presentation, not technological research costs.
It does not synchronize historical seasons with economic seasons.

Approximate no-boost reference durations with this option:

- Short: 5.47 h / 0.91 h at speeds 3 / 5.
- Standard: 8.92 h / 1.49 h.
- Epic: 15.82 h / 2.64 h.

The date can always continue past 2100. No automatic end of history.


## 7. Top bar and visual experience

The author specifically dislikes watching meaningless circles of
25 historical years pass repeatedly.

The interface must emphasize achievements, not numerical motion.

### 7.1. Ancient and classical presentation

    [Ⅱ] [season icon] Весна · 12 мая     [ 2450-е гг. до н. э. ]  ▂▃▄▅▆ ×5
                         ──────────
                      Бронзовый век

The month and day belong exclusively to the economic calendar.
The historical decade belongs exclusively to the world calendar.
The era label represents the player's actual technological era.

Use decade-based historical labels while historical compression exceeds
ten years per cycle. Avoid animated individual year digits.

For slow ancient and medieval rates, show the historical year.

The existing seasonal progress indicator becomes a thin, explicitly
labelled economic-cycle bar with four seasonal marks.

No spinning annual ring, celebratory annual animation or ticking sound.

### 7.2. Industrial presentation

    [▶] Лето · 18 июля       1837 г.       ▂▃▄▅▆ ×10
                          Индустриальная эпоха

### 7.3. Late presentation

    [Ⅱ] Зима · 23 января     Март 2026 г.    ▂▃▄▅▆ ×5
                           Космическая эпоха

Different historical and economic months are valid.
Do not place them together without labels or explanatory tooltips.

Use monthly historical labels from 2000 onward.
An optional detailed tooltip shows the exact historical day.

### 7.4. Calendar tooltip

    Хозяйственный календарь
    18 июля · Лето · 42-й хозяйственный цикл

    Исторический календарь
    2457 год до н. э.
    Один круг сезонов ≈ 38 исторических лет

    История ускорена: развитие мира опережает календарь.
    Режим партии: стандартный.

Use approximate wording for historical compression.

Do not reveal unknown civilizations, their individual research,
or their exact contributions to world acceleration.

The acceleration itself inevitably reveals a small amount of aggregate
world information. This is an accepted presentation trade-off.

### 7.5. Historical milestones and chronicle

Crossing a century creates a quiet historical marker.
Crossing a millennium or the BC/AD boundary creates a larger marker.

Examples:

    XXV век до н. э.
    Основаны первые города.

    Началась наша эра.
    Наш народ пережил множество войн и основал 24 поселения.

    XIX век
    Промышленность меняет облик нашего государства.

Use actual recorded achievements. Never invent historical events.

Aggregate multiple milestone crossings within one simulation update.
Do not display a modal window for every century.
Do not add an empty chronicle entry for every year.

Record important technological transitions separately:

    2370-е гг. до н. э. — Бронзовый век
    Наши мастера освоили бронзовое литьё.

Century summaries may include real changes in population, settlements,
wars, inventions and known neighbours.

A summary requires meaningful information; otherwise use a small
timeline separator rather than filler text.

Historical leaps are a presentation effect, never skipped simulation.


## 8. Implementation architecture

### 8.1. Existing code constraints

calendar.ts:
- dateOfTick(tick) uses a fixed 365-day year.
- Tick zero is 1 March 3000 BC.
- MONTH_DAYS defines non-leap month lengths.
- winterness(tick) controls visual snow independently of technology.

clock.ts:
- SPEEDS = [1, 2, 5, 10, 30].
- Speed is a zero-based index.
- newClock() starts paused at speed index 2.
- advanceClock() batches ticks and caps long-frame catch-up.

seasons.ts:
- seasonOfMonth() defines the existing four calendar seasons.

topBar.ts:
- topBarState() currently derives both displayed dates from Clock.tick.
- yearProgress currently measures progress through the January-based year.
- update() caches tick, speed and paused state.
- warPillsModel() measures war duration using economic months.

Keep these simulation behaviours intact.

### 8.2. Proposed modules

src/game/calendar.ts
    Keep dateOfTick(), MONTH_DAYS and winterness() compatible.
    Optionally expose economicDateOfTick() as a clearer alias.
    Reuse existing date conversion for historical elapsed days.

src/game/history.ts
    Pure historical state initialization and advancement.
    Historical-date conversion, precision and milestone calculations.

src/game/historyPacing.ts
    Profile definitions, transition curves and boost calculations.

src/game/worldDevelopment.ts
    Founding-lineage records, era ranks and consensus calculations.

src/game/save.ts
    Serialize, migrate and validate historical state.

src/ui/topBar.ts
    Accept historical state and player era as additional inputs.

src/i18n/ru.ts
    Add Russian calendar labels, tooltips and milestone text.

Keep simulation logic out of src/ui and DOM logic out of src/game.
Split responsibilities before modules exceed approximately 450 lines.


## 9. Deterministic numerical representation

Use fixed-point integer arithmetic.

    Q = 10_000

historyDayQ represents elapsed historical days multiplied by Q.

At tick zero:

    historyDayQ = 0
    boostQ = Q

Represent the reciprocal nominal compression as:

    paceQ = round(Q / nominalYearsPerCycle)

For example, Standard ancient compression is 25:

    paceQ = 400

With no boost:

    deltaQ = floor(Q * Q / 400) = 250_000

That advances historical time by exactly 25 days per economic tick.

For the adaptive multiplier:

    deltaQ = floor(Q * boostQ / paceQ)
    nextHistoryDayQ = historyDayQ + deltaQ

For integer smoothstep:

    wQ = floor(xQ * xQ * (3 * Q - 2 * xQ) / (Q * Q))

Clamp xQ to [0, Q] before interpolation.

For smoothing the boost:

    maxBoostStepQ = ceil(Q / 365) = 28
    boostQ = moveTowards(boostQ, targetBoostQ, maxBoostStepQ)

Historical dates:

    historicalDate = dateOfTick(floor(historyDayQ / Q))

This reuses the established BC/AD conversion, including no year zero.

Convert reference dates into the same elapsed-day coordinate before
calculating leads or interpolation. Do not subtract signed BC/AD labels.

Validate all intermediate values and saved counters as safe integers.
Clamp interpolation distances before fixed-point multiplication.

Fixed-point quantization introduces small rounding differences from
the continuous reference-duration calculations. Test and measure them.

No Date, Date.now, performance.now, Math.random, frame-dependent
interpolation, mutable global counters or locale-dependent parsing
inside historical simulation functions.


## 10. Tick integration and historical event timestamps

Advance history exactly once for each committed economic tick.

Recommended daily sequence:

1. Read the previously established world consensus.
2. Advance historical time for this economic day.
3. Execute existing daily and monthly simulation work in its current order.
4. Record event timestamps using the new historical counter.
5. Update achieved-era records for any newly completed research.
6. Recalculate consensus at economic month boundaries.
7. Make the new consensus available for subsequent days.

Do not change existing economy/AI ordering merely to add the calendar.

advanceClock() can return several ticks in one frame.

Advance history inside the actual per-day simulation loop, never once
per rendered frame and never using the final batch tick for every day.

If gameplay pauses halfway through a batch, history must stop at the
last committed simulation day as well.

Commands performed while paused use the current historical timestamp.

A historical date cannot be reconstructed from tick and the current
compression rate: past acceleration may have been different.

Keep a separate timestamp index for retained dated events:

    historicalEventDates: Record<economicTick, historyDayQ>

Events sharing a tick share one historical timestamp.
Keep existing GameEvent.tick fields authoritative for ordering and rules.

Populate the index when events enter their authoritative logs, not
when the UI happens to display them. Handle backdated event creation
explicitly during the integration audit.

Prune timestamp records only after no retained event references them.
Never fabricate historical dates for missing historical timestamps.

Chronicle markers are emitted by deterministic boundary crossing:

    oldHistoryDayQ < milestoneDayQ <= newHistoryDayQ

The same milestone must not fire twice after save/load.


## 11. Save format and migration

The inspected save.ts currently declares SAVE_VERSION = 11.

Reserve the next available version for the historical calendar and
coordinate it with the technological research save migration.

Proposed historical state:

    HistoryState {
      rulesVersion: number;
      profile: 'short' | 'standard' | 'epic';
      lateCalendar: 'profile' | 'oneToOne';
      historyDayQ: number;
      boostQ: number;
      consensusEra: EraRank;
      lastProcessedTick: number;
      founderRecords: FounderHistoryRecord[];
      eventDates: Record<number, number>;
      legacyThroughTick?: number;
    }

    FounderHistoryRecord {
      founderKey: number;
      highestEra: EraRank;
    }

Persist each civilization's founding-lineage key separately.

Do not rely solely on reusable tribe IDs or the current parent field.
Extinction must not destroy historical lineage identity.

Keep clock.tick and clock.speed unchanged in GameSave.

Validate:
- Known profile and rules version.
- Safe, nonnegative historical counters.
- Boost range [Q, 3 * Q].
- Valid and unique founder keys.
- Valid era ranks.
- Consistency of consensus with saved founder records.
- Valid lineage references.
- lastProcessedTick equal to the committed economic tick.
- Event timestamps not exceeding current history time.

Legacy saves (versions 2–11):

    historyDayQ = oldClock.tick * Q
    boostQ = Q
    profile = 'standard'
    legacyThroughTick = oldClock.tick

This preserves the historical date displayed immediately before migration.

Legacy events use the old dateOfTick(event.tick) conversion.
New events receive explicit historical timestamps.

Initialize the historical cohort once the restored or regenerated
civilizations are available, including pre-tribe saves.

If extinct legacy lineages cannot be reconstructed reliably, use the
restored founding cohort as the migration baseline. Do not invent records.

Show a one-time notice explaining the new historical calendar.

Do not silently recalculate an old world's history under new pacing rules.
Future balance changes require versioned rules or explicit migrations.


## 12. Test plan and acceptance criteria

Calendar:
- Tick zero and the existing start date remain unchanged.
- 365 economic ticks still represent one complete seasonal cycle.
- December/January and BC/AD transitions contain no invalid dates.
- Historical time is strictly monotonic.
- Every nominal compression table value is reproduced within tolerance.
- Transition curves are continuous and monotonic without world boosts.
- Reference-date duration differs from the analytical budget by under 1%.

Adaptive pacing:
- One advanced nation cannot accelerate a normal multi-nation world.
- A qualifying two-thirds consensus activates acceleration.
- All normally surviving founders advancing early activates acceleration.
- Destroying backward nations cannot manufacture consensus.
- Splinter states cannot create extra votes.
- One lagging nation does not block a qualifying consensus.
- Boost never exceeds x3 and returns smoothly toward x1.
- Historical lag does not restrict technology availability.

Determinism:
- Identical tick sequences produce identical historical state.
- Single-day advancement equals batched advancement.
- Changing render frequency cannot change historical results.
- Pause and hidden-tab catch-up behaviour remain compatible.
- Save/load during acceleration reproduces the same subsequent history.
- Different pacing labels cannot change economy results when research
  and all other simulation inputs are held constant.

UI and chronicle:
- Top bar distinguishes historical and economic dates.
- Ancient date text does not animate every individual year.
- Late monthly dates are legible at all five speeds.
- War duration remains measured in economic months.
- Century markers do not duplicate after loading.
- Historical summaries use actual visible achievements.
- Keyboard controls and pause-button accessibility remain unchanged.

Migration:
- Existing supported save fixtures still load.
- Historical dates of pre-migration events remain unchanged.
- Invalid profiles, counters and lineage data are rejected safely.

Audit every dateOfTick(), formatYear(), month counter and dated-event
consumer before merging. Existing uses outside the inspected files were
not exhaustively audited for this design document.


## 13. Implementation sequence

3.1A — Historical foundation:
- Dual calendars, pacing profiles, pure functions, tests and save migration.
- Preserve economic behaviour and existing victory conditions.

3.1B — Integration with research:
- Era ranks for player and AI.
- Founding lineages, consensus and adaptive acceleration.
- Research-cost profiles coordinated with the technology specification.

3.1C — Presentation:
- Revised top bar, historical precision, tooltips and chronicle markers.
- Browser verification at all speeds and supported screen sizes.

3.1D — Balance:
- Playtest Short, Standard and Epic on at least five different world seeds.
- Record technology milestones, calendar dates and real playing time.
- Use a dedicated test scenario that does not terminate at early conquest.

Later milestones:
- Add actual Medieval, Industrial and Space content.
- Rebalance corresponding research budgets.
- Introduce the full rocket-victory campaign.
- Allow continuation after victory without forcing it.

The full six-era campaign cannot yet be validated by Milestone 3.1,
which the author explicitly limited to 26 technologies across three eras.


## 14. Main risks and final recommendation

R1. Historical dates may appear absurd in an alternative-history world.
Mitigation: explain their abstract nature; never enforce historical locks.

R2. Epic campaigns may become repetitive rather than deeper.
Mitigation: increase meaningful era content, not universal waiting times.

R3. Late-game browser performance may invalidate theoretical durations.
Mitigation: benchmark actual ticks per second on large populated worlds.

R4. Historical compression may be accidentally applied to the economy.
Mitigation: retain Clock.tick as the sole authoritative simulation time.

R5. Calendar animation may distract from meaningful decisions.
Mitigation: coarse ancient labels, quiet milestones and event-based history.

R6. Adaptive acceleration may leak aggregate information through fog of war.
Mitigation: display only general world development, not hidden nation data.

R7. Long campaigns may end before late technologies become relevant.
Mitigation: separate early conquest victory from the future full campaign.

R8. Research-cost multipliers may interact nonlinearly with economic growth.
Mitigation: tune measured progression rather than assume proportionality.

Recommended default: Standard campaign, speed 3, adaptive compression,
monthly late-game presentation and independent civilization eras.

Keep the historical calendar atmospheric, the economic calendar predictable,
and technological development driven by meaningful player decisions.

The player should remember founding cities, surviving famines, discovering
metallurgy and building a civilization — not watching thousands of years
change in the top bar.