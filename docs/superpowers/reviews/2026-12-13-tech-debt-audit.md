# Technical Debt Audit — 2026-12-13

Path: `docs/superpowers/reviews/2026-12-13-tech-debt-audit.md`
Repository: `LazerProOk1/glowing-octo-fishstick`
Branch: `stage-2-6-playtest`
Reviewed HEAD: `a4da7f28e94c4658ed0afdbf6ca091977d33f1d9`

## 1. Executive summary

The most valuable debt to address before milestone 3 is save compatibility, simulation boundaries, identity management and repeated calculations.
The original ponytail audit is partly outdated: some proposed deletions would now remove useful infrastructure.
World generation and rendering have already received substantial optimisation.
Do not rewrite the renderer or move everything into a worker without profiling first.

Severity: High = correctness/data-loss risk or major architectural obstacle; Medium = maintainability/performance; Low = local cleanup.
Effort: S = local change; M = several modules and tests; L = architectural change.
Historical status: OPEN / FIXED / N/A (obsolete or intentionally accepted) / UNVERIFIED.

Scope: static GitHub source review, repository tree inspection and relevant test inspection.
No repository changes, test execution, browser profiling or GPU measurements were performed.
An attempted exhaustive source scan exceeded connector limits; targeted inspection continued.
Consequently, unused-export findings are candidates, not an exhaustive compiler-verified inventory.
Visual defects and historical benchmark results cannot be conclusively closed by static inspection.
Priorities and effort estimates are reviewer recommendations, not approved design decisions.

## 2. DeepSeek review — Task B reconciliation

| Item | Status | Current evidence and recommendation |
| --- | --- | --- |
| 1. World hash | OPEN — Medium/S | `sim/world/worldHash.ts`: `worldHash`, `paramsKey`, `fnv1a` remain; fingerprint and hash tests use them. Do not delete the hash: integrate it into save compatibility (D01). |
| 2. Derived-world wrapper | OPEN — Low/M | `render/derived.ts`: `buildDerived` merely calls `bakeWorld`; `updateDerivedRect` is editor groundwork. Production generation uses `bakeProvinces`/`bakeSurface`. Remove dormant editor machinery together or explicitly retain it. |
| 3. Rectangular biome baking | OPEN — Low/M | `render/biomeColors.ts`: `biomeBlurRadius` and `bakeBiomeColorsRect` support `updateDerivedRect`. Consolidate with item 2; retain full-map baking. |
| 4. Uncalled destroy methods | OPEN — Medium/M | `main.ts:start` has no coordinated teardown; `MapView.destroy`, `ProvinceTooltip.destroy`, `DebugPanel.destroy`, `Notice.destroy` exist. Original deletion proposal is wrong: wire cleanup rather than remove it (D07). |
| 5. Province-data dirty range | OPEN — Low/S | `MapView.setProvinceData`, `ProvinceData.set/takeDirty` remain; normal `applyMode` rewrites the texture. Remove unused incremental mode-fill API after reference verification, but retain `flushProvinceData`, which also advances fog, units and camera flight. |
| 6. Landmass counter | OPEN — Low/S | `sim/world/heightmap.ts:countLandmasses` remains; `heightmap.test.ts` exercises it. Candidate for moving to test utilities after checking references. |
| 7. Atlas slot duplication | FIXED | `render/assets.ts` derives the mapping from the ordered detail-slot definitions; previously closed by 2586e01. |
| 8. Region uploads | OPEN — Low/M | `MapView.updateRegion` still exists for `updateDerivedRect`. Treat items 2, 3 and 8 as one editor decision, not three separate refactors. |
| 9. Unused province flags | FIXED | `render/provinceData.ts:PROVINCE_FLAGS` contains only `FILL`. |
| 10. Province-ID encoding helpers | FIXED | Original helpers were removed; province encoding is handled by the baking path. |
| 11. Duplicate benchmark type | N/A | `ui/debugPanel.ts:BenchResult` intentionally defines a structural interface; `render/frameBench.ts:FrameStats` matches it. Importing renderer types into this panel would reverse the intended dependency. No worthwhile gain. |
| 12. Pack metadata | OPEN — Low/S | `content/biomes/types.ts:PackManifest`, base `manifest.ts`: `nameKey` and `version` remain; `registry.ts:resolveBiomes` consumes IDs, biomes and overrides. Keep version for D01; defer name removal until reference audit. |
| 13. Unused biome modifiers | FIXED | `BiomeDef` no longer contains the old `modifiers` field. |

## 3. Stage 1 decisions — original deferred items

| Historical item | Status / evidence / action |
| --- | --- |
| Task 3: blob placement range and overlap fallback | OPEN — Low/S. `sim/world/heightmap.ts:makeBlobs` retains the unusual range and accepts overlap on attempt 39. Document the deliberate fallback; no generation change without evidence. |
| Task 3: unexplained edge offset | OPEN — Low/S. `generateHeight` contains fixed edge-band/blob placement parameters. Explain the intended geographic effect. |
| Task 3: ridge elongation test and duplicated quantiles | OPEN — Low/S. `generateHeight` samples ridge noise anisotropically; `shape01` contains 0.85/0.97. Add a ridge-shape property test and check current quantile expectations before extracting constants. The historical 0.72 value is obsolete. |
| Task 4: exact biome threshold tests | FIXED. `tests/sim/world/biomes.test.ts` tests strict comparison boundaries and classifier compatibility. |
| Task 4: wind seam at latitude 0.33 | FIXED. `sim/world/climate.ts` computes both wind directions and blends them by latitude. |
| Task 4: biome Map rebuilt per call | N/A. Current `sim/world/biomes.ts:compileBiomes` uses compiled classification tables; reassess only with profiling. |
| Task 4: mixed line endings | UNVERIFIED. Requires checkout-level inspection; no reliable conclusion from normalised connector text. |
| Task 4: test-suite duration | UNVERIFIED. Historical 34 s figure is not a current measurement. |
| Task 4: rare swamp/glacier | N/A as technical debt. Biome distribution remains a balance/generation decision. |
| Task 5: riverMask test weakness | OPEN — Low/S. `tests/sim/world/rivers.test.ts` checks widths, lengths, first-point masks and outlets, but not every point-to-mask correspondence or downstream width monotonicity. Strengthen assertions. |
| Task 5: river helper leftovers | OPEN — Low/S. `sim/world/rivers.ts:fillDepressions` invokes the complete flow calculation. Keep test helper or extract flood calculation if useful. `MinHeap.lastKey` is live in `computeFlow`; do not delete it. |
| Task 5: all-land map without outlet | OPEN — Low/S. `computeFlow` starts from water cells. Add a synthetic all-land input test and define the unsupported-input contract. |
| Task 6: silent cleanup convergence cap | FIXED for fragment cleanup. `sim/world/provinceCleanup.ts:fixFragments` throws `province_cleanup_no_converge` after its bounded loop. |
| Task 6: empirical convergence bounds | OPEN — Medium/M. `fixFragments` retains a fixed 30-iteration limit. Add deterministic multi-seed fuzzing; do not simply increase the limit. |
| Task 6: unused MinHeap | N/A. `rivers.ts:computeFlow` uses it; province growth uses a bucket queue. |
| Task 6: noise allocation | OPEN — Low/M. `sim/world/provinces.ts:computeProvinces` builds multiple full-resolution noise fields. Profile peak worker memory before reusing scratch buffers. |
| Task 6: lakes represented as sea provinces | FIXED. `sim/world/types.ts:Province.water` distinguishes `sea`, `lake` and land; `lakes.ts` implements lake classification. |
| Task 6: filled lakes may inherit mountainous biomes | UNVERIFIED. Requires targeted shoreline/biome consistency reproduction. |
| Task 6: old sea-province count headroom | N/A. Sea density was redesigned; `provincesSuite.ts` now tests 150–350 sea provinces on medium seed 1. |
| Task 7: EDT only tested vertically | FIXED. `tests/sim/geom/edt.test.ts` includes horizontal, checkerboard and brute-force comparisons. |
| Task 7: different seed not tested | FIXED. `tests/sim/world/generateWorld.test.ts` explicitly tests different seeds. |
| Task 7: console noise | UNVERIFIED. No repository-wide logging audit completed. |
| Task 7: EDT timing smoke bound | OPEN — Low/S. `edt.test.ts` retains a 2000 ms wall-clock assertion. Separate stable correctness checks from machine-dependent performance checks. |
| Task 8: unpinned Pillow/numpy, deprecated image APIs | UNVERIFIED. Asset-generation tooling was outside the completed source inspection. |
| Task 8: high-frequency grass texture | UNVERIFIED. Visual acceptance required. |
| Task 10: signed-distance junction defects | N/A. Rendering now uses soft membership in `render/shaders/softProvince.ts`, not the original signed-distance border method. |
| Task 10: CPU hover and GPU highlight discrepancy | OPEN — Low/S. `render/softProvince.ts:pickProvince` and GLSL membership are separate implementations. Add parity cases at coastlines and multi-province junctions. |
| Task 10: shifted narrow spits/inlets | N/A. Deliberate smoothed-coast compromise; `bakeWorld.ts` maintains separate display-owner maps. |
| Task 10: surface texture memory | OPEN — Low/M. `bakeWorld.ts:packSurface` allocates RGBA16F data, eight bytes per cell. Measure actual memory pressure before changing format. |
| Task 6b: climate change bundled with provinces | N/A. Historical commit organisation cannot be improved through a current code refactor. |
| Task 6b: longestStraightBorder debug argument | OPEN — Low/S. `provincesSuite.ts` passes an optional positional argument and a land-only flag. Simplify test helper API when touching these tests. |
| Task 6b: misleading corridor comment | FIXED. `provinceCleanup.ts:assignCorridor` documents inward filling of wide rivers from the banks. |
| Task 6b: island splitting vs minority test | OPEN — Medium/M. `provinceTerrain.ts:splitImpure` selects the second-ranked biome; `provincesSuite.ts` checks splittable islands. Add three-biome fixtures and verify connectivity/minimum-size invariants. |
| Task 6b: sub-40 island remainder | OPEN as test gap — Low/S. `splitImpure` checks component and aggregate remainder size, not every remainder component at that decision point. Add a disconnected-remainder fixture. |
| Task 6b: generation timing margin/timeout | UNVERIFIED. Current execution time was not measured. |
| Task 6b: unused jitter scale | FIXED. `provinceNoise.ts:jitterBiomes` multiplies offsets by `scale`. |
| Task 10b: biome-colour alpha unused | OPEN — Low/M. `biomeColors.ts` writes coverage to A; `mapShader.ts` samples RGB. Retain intermediate convolution coverage; investigate whether output alpha storage is needed. |
| Task 10b: tiny island halo | UNVERIFIED. Browser screenshot required. |
| Task 10b: sea fine-warp scale unpinned | OPEN — Low/S. `provinces.ts:SEA_FINE_SCALE = 0.5`; fingerprints protect sampled outputs but not the intended ratio directly. Add only if tuning resumes. |
| Task 11: mixed-language errors | FIXED for coded errors. `ui/errorScreen.ts:errorDetail` translates coded messages; raw unexpected errors remain diagnostic text by design. |
| Task 11: nested-worker paths untested | OPEN — Medium/M. `worker/genWorker.ts` has worker creation, timeout, retry and local fallback paths; existing worker test inventory contains `genClient.test.ts`, not a dedicated genWorker suite. Add failure-path tests. |
| Task 11: transient generation memory | OPEN — Medium/M. `provinces.ts:grow` allocates a 32-byte-per-cell interleaved buffer plus other arrays. Measure peak memory on large worlds. |
| Task 11: encodeProvinceId allocation | FIXED. Old helper was removed. |
| Task 11: platform-dependent fingerprints | N/A as an accepted limitation. `worldHash.ts` hashes generated bytes; architecture explicitly limits cross-engine generation equality. D01 must prevent incompatible restoration. |
| Task 12: fantasy texture reuse | N/A for milestone 3; visual/content work, not a confirmed code defect. |
| Task 12: duplicated saturation helper | UNVERIFIED. Current test-helper duplication not conclusively checked. |
| Task 12: disabled biome URL decoding | FIXED. `worldUrl.ts:list/parseWorldUrl` use decoded URLSearchParams values. |
| Task 13A: rectangular blur duplication | N/A. `bakeBiomeColorsRect` calls shared `blurInterleaved`; remaining rectangular preparation belongs to dormant editor code. |
| Task 13A: empty pack list round-trip | N/A. `worldUrl.ts` deliberately normalises empty packs to defaults because empty content cannot generate a valid world. |
| Task 13A: terrain-level import paths | UNVERIFIED. No complete import-graph check. |
| Task 13A: river ray-check exemption | OPEN — Low/S. `adjacency.test.ts` still filters geometric crossing candidates. Add synthetic mostly-land-touching edge cases. |
| Final review: texture-release regression test | OPEN — Medium/M. `MapView.setWorld` and `FogLayer.setWorld` release old resources; repeated-world GPU allocation test remains valuable (D08). |

## 4. Stage 1.5 decisions — remaining deferred items

| Historical item | Status / evidence / action |
| --- | --- |
| CLAUDE comma and stale plan-specific GEN note | FIXED. Current `CLAUDE.md` states the general version-bump rule. |
| EDT checkerboard | FIXED. Explicit 2x2 test in `edt.test.ts`. |
| Mixed-language blur comments | FIXED. Reviewed `sim/geom/blur.ts` comments are English. |
| Component mask copying | OPEN — Low/S. `sim/geom/label.ts:labelComponents` calls `Int32Array.from(mask)`. Accept typed-array input in `labelByKey` without changing results. |
| Coast BFS seeded from every land cell | FIXED. `bakeWorld.ts:spreadAcrossCoast` seeds strip-adjacent cells; `coast.test.ts` compares against whole-side reference. |
| Duplicate coast blur on fallback | OPEN — Low/S. `bakeWorld.ts:bakeWorld` calls `bakeProvinces` and default `bakeSurface`, each computing coast height; `genWorker.ts:handle/bakeHere` similarly duplicates it on fallback. Compute once and pass through. |
| Coast field copying | OPEN — Low/S. `spreadAcrossCoast` starts with `provinceOf.slice()`. Copy is required by separate render ownership; avoid speculative removal. |
| Nearest-distance wording | N/A. `spreadAcrossCoast` implements an eight-neighbour propagation; document metric if this API is expanded. |
| Sea fill stops at band edge | N/A for current modes. `mapModes.ts` does not fill sea provinces; revisit with naval map modes. |
| Straits over lake water | OPEN — Low/M. `adjacency.ts:findStraits` classifies crossings solely by height. Add sea/lake distinction before naval traversal. |
| Capitalised biome tooltip | N/A. Previously accepted display choice. |
| Unused baked border EDT | FIXED. `bakeWorld.ts:WorldBake` and current texture layout no longer carry that border-distance texture. |
| Subcell slivers / 4+ junctions / CPU-GPU coast mismatch | N/A as documented visual approximations. `softProvince.ts` and GLSL restrict candidate sets; add parity tests if visible failures recur. |
| Soft-membership per-pixel cost | UNVERIFIED. Shader still evaluates local membership; current GPU cost needs measurement. |
| Duplicate coast-test generation | FIXED for the main shared fixture. `coast.test.ts` reuses generated world across multiple tests. |
| Small-world count headroom / rebuilding climate in tests | OPEN — Low/S. `provincesSuite.ts` rebuilds climate for its raw-side fixture. Consolidate fixtures; actual count margin needs new seed runs. |
| Sea-depth temporary arrays | OPEN — Low/M. `seaDepth.ts:smoothSeaDepth` allocates sum, wet, blurred arrays and output. Profile; consider shared interleaved blur. |
| WATER_GRAIN duplicated literal | FIXED. `mapShader.ts` injects the exported `seaDepth.ts:WATER_GRAIN`. |
| River geometry rebuilt on zoom bucket | OPEN — Medium/M. `RiverLayer.update/rebuild` re-tessellates all groups when bucket changes. Profile zoom hitches and consider viewport culling (D11). |
| River default no-coast path untested | OPEN — Low/S. `riverLayer.ts:mouthExtension` accepts undefined coast; current mouth test supplies coast data. Add synthetic fallback test or remove unsupported fallback. |
| RiverLayer oversized | N/A. Current file is 381 lines. |
| Benchmark non-WebGL fallback | FIXED. `gpuBench.ts:benchmarkFrames` returns nullable results; `debugPanel.ts:runBench` displays unavailable. |
| Benchmark warmup and repeated click | FIXED. Two warmup frames in `gpuBench.ts`; button disabled during `runBench`. |
| UI imports renderer benchmark type | FIXED. `BenchResult` is defined locally in `debugPanel.ts`. |
| Oversized map shader | FIXED. `mapShader.ts` is 421 lines; shader helpers have separate modules. |
| Wave rotation and zero-weight octave | FIXED. `seaWaves.ts` precomputes WAVE_COS/SIN; TS and GLSL skip faded octaves. |
| Sea depth partial-block UV | N/A for supported sizes. All `SIZE_PRESETS` dimensions divide evenly by SEA_DEPTH_STEP = 4. |
| Lakes contribute to sea depth | OPEN — Low/S. `smoothSeaDepth` accepts heights, not water kinds. Exclude lake cells if visible ocean-depth contamination is reproduced. |
| TS/GLSL depth-tone and ripple parity | OPEN — Low/M. `depthTone`/`waveShade` and GLSL formula bodies remain separate. Constants are shared, formulas are not. Add small shader-output parity tests when render tests support them. |

## 5. Stage 1.1 and PROGRESS reconciliation

| Item | Status / evidence / action |
| --- | --- |
| Bright lake rim under fog | UNVERIFIED. `mapShader.ts` mixes lake/shore colours and later applies `fogMix`; screenshot regression needed. |
| Gray river tail under fog | UNVERIFIED. `fogLayer.ts:RIVER_FOG_FRAGMENT` deliberately leaves guessed rivers translucent. Determine whether the remaining tail is unintended. |
| Fog at 4K/high DPR | FIXED architecturally; performance UNVERIFIED. `shaders/fog.ts:FOG_STEP = 2`, cached field in `FogLayer.flush`, DPR capped at 1.5 by `main.ts:renderResolution`. Rebenchmark. |
| Pixi warnings on world change | UNVERIFIED. `MapView.setWorld` rebinds resources before destroying old textures; runtime warning status requires repeated regeneration. |
| Tiny starting provinces | FIXED for preferred starts. `start.ts:pickStartGroup` requires 600 total cells in preferred tiers and room to grow; smaller fallback groups remain intentional. |
| Fallback start tiers 2–5 | OPEN as coverage gap — Low/S. `start.test.ts` now covers several fallback cases, including no startable biome and tiny islands. Add table-driven cases forcing every current tier. |
| Hardcoded glacier/desert start exclusion | OPEN — Low/S. `pickStartGroup:harsh` compares literal biome IDs despite data-driven `startable`. Introduce a content-defined start preference, preserving base behaviour. |
| Unused --positive / --warning | FIXED. Both variables are consumed in `ui/provincePanel.css`; warning also in `topbar.css`. |
| Generation took 15 s in hidden pane | UNVERIFIED. Historical throttled browser measurement is not a valid regression baseline. |
| Clock tolerance, single-speed cap, negative carry/dt | OPEN — Low/S. `clock.ts:advanceClock` has no negative-dt guard; `clock.test.ts` accepts ±1 tick and tests the cap only at speed 4. Clamp/validate dt and test all speeds. |
| Pixi minFPS implicit default | OPEN — Low/S. `main.ts:createApp` does not explicitly configure ticker limits. Decide and test the frame-stall policy together with clock tests. |
| MapView 455 lines | FIXED. Current file: 447 lines. |
| Simulation still on main thread | OPEN — Medium/L. `main.ts` ticks `GameSession`; `ui/sessionStep.ts` performs the simulation. Separate pure orchestration first (D05), then profile worker migration. |
| Ten-minute playtest completed only partially | UNVERIFIED. No new continuous runtime test performed. Add a repeatable soak scenario (D12). |
| Multiplayer version/hash/command sync | OPEN — Medium/L. `worldHash` exists but `GameSession` owns immediate commands and clock progression. Prepare replayable commands before implementing networking. |
| Map-editor incremental updates | OPEN — Low/L. `updateDerivedRect` does not rebuild coast, sea-depth or owner maps after relevant edits. Revisit only when editor requirements are approved. |

## 6. New findings from current source

| ID | Priority / effort | Evidence and proposed fix |
| --- | --- | --- |
| D01 | High/M | **Save/world compatibility.** `game/save.ts:GameSave` stores schema version and worldKey; `worldUrl.ts:buildWorldUrl` omits GEN_VERSION; `saveControl.ts:loadSave` compares only the key. A regenerated world can have different province identities. Persist generator/content versions and worldHash; reject incompatible saves visibly. World snapshots/migration can follow later. |
| D02 | High/M | **Incomplete save invariants.** `save.ts:validProvince/validEconomy` accept negative/fractional population and negative stocks; `saveControl.ts:saveVisibility` checks player province ranges, not land or uniqueness. `validTribesForWorld` validates tribal claims more strictly. Centralise validation, enforce game invariants and test corrupt snapshots. |
| D03 | High/S | **Stale restart action.** `main.ts:show` creates a ten-second resume notice whose callback captures world/key. `regenerate` resets the session but does not dismiss the notice. Clicking it after a seed change can restart old simulation state against the new map. Cancel notices on regeneration and guard callbacks by current request identity. |
| D04 | High/M | **Tribe identity reuse.** `game/secession.ts:nextTribeId` checks living tribes only; `occupation.ts` retains fallen tribes by ID. A new tribe may reuse a dead tribe's ID, making historical names/events and save references ambiguous. Persist a monotonic identity allocator or reserve fallen IDs; handle the existing 255-owner render limit explicitly. |
| D05 | Medium/M | **Simulation lives in UI.** `ui/sessionStep.ts:stepDay/stepDays` coordinate economy, AI, visibility, secession, diplomacy, battles and victory without needing DOM rendering. Move pure daily orchestration to `game`, keep clock interruption/presentation in UI. Add deterministic state-hash/replay and save-resume equivalence tests. |
| D06 | Medium/S | **Silent save failure and reset loss.** `saveStore.ts:writeSave` catches quota errors and returns void; `GameSession.reset` clears state without saving. Autosaves occur monthly, on some actions and page leave. Return save success, show a warning, and persist the current world before regeneration. Preserve explicit new-game semantics. |
| D07 | Medium/M | **Missing lifecycle ownership.** `main.ts:start` discards the disposer from `registerHotkeys`; `saveControl.ts:onPageLeave` registers permanent handlers; `sideMenu.ts:followBar` creates observers and a window listener without cleanup. Introduce a coordinated, idempotent application/session disposal path. Current single-session seed changes do not by themselves prove accumulating listeners. |
| D08 | Medium/S | **Incomplete renderer teardown.** `FogLayer` allocates `ownerWarSource` alongside `ownerSource`; `destroy` destroys only the latter. Release both, and test create/destroy and repeated `MapView.setWorld` cycles. |
| D09 | Medium/S | **Duplicate ownership implementation.** `game/owners.ts:ownersArray` and `game/armyPath.ts:ownersFromState` independently allocate/fill identical owner arrays. The former takes visibility only for its length. Consolidate into one pure function accepting province count; use it in UI and simulation. |
| D10 | Medium/S | **Repeated pathfinding.** `ui/armyControl.ts:armyMarchTarget` calls `marchError` and then `pathDays`; both call `game/armies.ts:playerRoute`. `marchArmy` computes it again. Return validation, route and travel days together; cache hover results by immutable state/target and revalidate commands. |
| D11 | Medium/M | **Render invalidation too coarse.** `sessionView.ts:syncWorldOverlays` treats every new tribes-array reference as changed territory. `tribeRender.ts:syncTribeView` then rebuilds owners, labels, towns and war flags. Compare separate ownership/visibility/diplomacy revisions. `ArmyRender.draw` also redraws moving armies while paused if carryMs remains positive. Cache topology and update only animation positions. |
| D12 | Medium/M | **No verified current performance baseline.** `GameSession.tick` runs simulation and UI on Pixi's main-thread ticker; `gpuBench.ts` measures synchronous rendered frames, not a populated running game. Add 4000-province scenario profiling at maximum speed, recording simulation, rendering, frame p95, regeneration memory and a ten-minute soak. |
| D13 | Medium/M | **Quadratic secession search.** `game/secession.ts:pickSecession` invokes `reachableWithout` for each eligible province. Large connected territories require repeated graph traversals. Profile a large empire; replace with articulation-point/component analysis while preserving deterministic tie-breaking if necessary. |
| D14 | Medium/M | **Repeated simulation allocations.** `ai.ts:stepTribes` rebuilds owner arrays and tribal visibility for active settlers; `visibility.ts:updateVisibility/sameVisibility` scan province arrays. Cache ownership and visibility by relevant revisions, not by time alone. Benchmark before modifying these correct deterministic algorithms. |
| D15 | Medium/M | **Oversized files.** Verified line counts: `ui/styles.css` 528; `i18n/ru.ts` 475; `game/economy.ts` 467; `game/save.ts` 461; `game/armies.ts` 456. Split cohesive modules: styles by component, translations by domain, economy reports/projections, save validation/migration, army commands vs daily stepping. Keep existing APIs and behaviour. |
| D16 | Low/S | **Files approaching the limit.** `ui/gameSession.ts` 450, `ui/provincePanel.ts` 448, `render/MapView.ts` 447, `game/battles.ts` 445. Do not perform artificial line compression. Extract the next complete responsibility when adding features. GameSession no longer exceeds the limit. |
| D17 | Low/S | **Uncancelled benchmark timeout.** `DebugPanel.runBench` schedules an anonymous 30 ms timeout; `destroy` clears only the FPS interval. Store/cancel the timeout and prevent callbacks after disposal. Include in D07. |
| D18 | Low/M | **Prediction duplication across UI consumers.** `ThreatMonitor.check` and `resourceBarModel/foodForecastModel` independently call `game/foodOutlook.ts:foodOutlook`, which performs a 12-month projection. Share a forecast cache keyed by economy/world/month/warriors; keep computation in game code. |
| D19 | Low/S | **Architecture documentation drift.** `docs/architecture.md` describes early single-player fog, absent game logic and planned saves, whereas armies, diplomacy and v11 saves exist. Update module boundaries, current save guarantees, actual main-thread ownership and planned migrations. |

## 7. Positive findings and rejected refactors

- `game/economy.ts` already exposes reusable production and consumption formulas; `game/breakdown.ts` and UI forecasts use these rather than maintaining a second complete economy.
- `game/armyPath.ts` already uses reusable stamped buffers for pathfinding. Do not replace it wholesale.
- `render/fogFade.ts` tracks active fading provinces rather than scanning every province on every animation frame.
- `render/fogLayer.ts:flush` uploads dirty ranges and rebuilds the fog field only when dirty and enabled.
- `render/mapModes.ts:colorProvinces` caches results per world using a WeakMap.
- `ui/richTooltip.ts` attaches/detaches global listeners explicitly; `ProvincePanel.dismissMenu` removes outside-click handlers.
- `EventFeed` limits active toasts and cancels their timers; `SessionOrders.reset` clears settlement rejection timers.
- Current seed changes reuse the existing GameSession. Do not claim a per-regeneration UI listener leak without a reproduction.
- Do not delete production cleanup methods, future pack versions or the world hash merely because their current caller count is small.
- Do not bump GEN_VERSION for pure refactors; retain generation fingerprints and deterministic outputs.

## 8. Top 8 — benefit versus implementation cost

| Rank | Work | Effort | Acceptance criterion |
| --- | --- | --- | --- |
| 1 | D03: cancel stale resume notices | S | Resume A, regenerate B, click old action: B remains active and A's save is untouched. |
| 2 | D01: save compatibility metadata | M | Changed generator/content/world hash cannot silently restore incompatible province IDs. Existing saves have an explicit compatibility policy. |
| 3 | D06: reliable save feedback and world-switch persistence | S | Quota failure is visible; switching worlds preserves the latest valid state. |
| 4 | D04: stable tribe identities | M | Destroy a tribe, create a successor, save/reload: historical identity remains distinct. |
| 5 | D02: stronger save validation | M | Duplicate IDs, sea ownership and invalid economy values are rejected safely. |
| 6 | D09 + D10: shared ownership and route calculation | S | One ownership implementation; one path search per preview calculation; unchanged legal routes and travel times. |
| 7 | D05: extract pure simulation orchestration | M | Game-level tick entry point, no DOM dependency; deterministic multi-year and save-resume tests. |
| 8 | D12: reproducible performance baseline | M | Running 4000-province benchmark and ten-minute soak establish evidence for later optimisations. |

## 9. Recommended execution order

Before milestone 3: complete ranks 1–7 and split save.ts as part of save-related work.
During milestone 3: split oversized modules when extending them; establish rank 8 early.
After measurement: prioritise render invalidation, repeated graph traversals and worker migration according to actual bottlenecks.
Before naval gameplay: distinguish lake crossings from sea straits.
Before multiplayer: canonical commands, complete version checks, state hashes and replay tests.
Before map editing: decide whether to retain or replace the dormant rectangular-update implementation.

For each implementation: npm test, npm run lint, npx tsc --noEmit, npm run build.
Preserve existing gameplay behaviour unless a separately approved design change requires otherwise.
Do not mark UNVERIFIED historical entries closed until the required code, test or browser evidence exists.