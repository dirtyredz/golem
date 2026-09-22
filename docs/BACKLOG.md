# BACKLOG — open questions and deferred work

Priorities: **P0** blocks the next phase · **P1** should land in the phase named · **P2** someday.
As of 2026-09-18 nothing is built; this is the trough of decisions the proposal did not settle.

## Structural review — P0s (BLOCKING, 2026-09-22 baseline)

The repo's first baseline structural review (4 Claude lenses fanned out by subtree + a Codex
cross-model sign-off) ran 2026-09-22. **Verdict: FAIL.** These three P0s are the reason. The owner
has scoped them as a separate architectural job — **deliberately not fixed in this pass.**

- **[P0] `src/skills/loader.ts:46`** — planner-authored skill source is imported as native ESM,
  executing top-level code BEFORE shape validation, with unrestricted access to Node, the
  filesystem, network globals, body modules and label data. **Why:** skill authoring becomes an
  indirect external-knowledge and privileged-import channel, defeating the project's defining
  clean-room boundary. **Direction:** execute authored skills in a capability-secure isolate or
  worker behind an adapter RPC facade instead of importing them into the agent process.
- **[P0] `src/skills/signature.ts:47`** — skills receive the FULL `GameAdapter`, including
  `setNavigationCosts`, `close`, subscriptions and `act(..., { preempt: true })`. **Why:** an
  authored skill can clear lethal navigation costs, cancel reflex actions, or close the body,
  bypassing the intended layer and invariant boundaries. **Direction:** define a narrow
  skill-facing interface exposing only capabilities, observation, inspection and non-preemptive
  guarded actions.
- **[P0] `src/mc/events.ts:84` and `src/mc/mineflayer-adapter.ts:145`** — the string audit is
  FAIL-OPEN: it logs a detected raw string and still emits the event / returns the snapshot
  unchanged. **Why:** the first unexpected game string reaches memory and the planner before the
  warning can protect benchmark validity. **Direction:** make every adapter exit fail closed by
  rejecting or dropping leaky events and observations, and apply the same guard to `inspect` and
  action results.

**Context for the next reader (so the two review claims below don't look contradictory):** the
Claude abstraction lens rated the core runtime SOUND, having verified that no Minecraft vocabulary
reaches planner/skills/reflex/memory/learning/optimizer and that the privileged-import ban is
enforced via `.oxlintrc.json`. Codex disagreed, and was right: those import-level checks are true
but insufficient — the boundary is held at **import time** and broken at **runtime** (an authored
skill imports cleanly against the static check, then at runtime holds the real adapter and runs
unsandboxed code with it). Both findings are correct simultaneously; static import hygiene is real
and necessary, it just doesn't close the runtime capability leak these three P0s describe.

## Structural review — P1/P2 findings (2026-09-22 baseline)

From the same baseline review as the P0s above.

- **[P1, Codex] `.oxlintrc.json:35`** — the restricted-import rule blocks Minecraft packages but
  NOT relative imports into `src/mc/`, so `../mc/perception.js` passes enforcement advertised as
  preventing access to the body. **Direction:** add restricted patterns for local `src/mc` paths,
  and cover generated-skill validation separately.
- **[P1]** `src/dashboard/sample/{clock,labels,log,sources,stat-samples}.ts` +
  `src/dashboard/groundtruth/stub-groundtruth.ts` (6 files) — verified by grep (confirmed by
  Codex) that `createSampleSources` and `createStubGroundTruth` have ZERO importers anywhere: not
  `main.ts`, not the client, not `test/`. The only real path never touches them even as a no-data
  fallback, so the "retained as a compiling fallback" framing in STRUCTURE.md/README/BACKLOG
  overstates what they do. **Direction:** pick one — delete the cluster, relocate it under `test/`
  or a `fixtures/` home, or wire a real sample-mode fallback in `main.ts` that actually calls it —
  so placement matches truth.
- **[P2]** `src/mc/actions/dispatcher.ts:264-335` — `ActionDispatcher` owns the P0 locomotion
  primitives (`navigate`, `move`, `look`, `respawn`) in addition to dispatch/serialization/
  preemption/effects-observation, while siblings `combat.ts` and `manipulate.ts` each own their
  action kind. **Direction:** extract `locomotion.ts` when a third action kind lands.
- **[P2]** `src/mc/events.ts:1-294` — confirms existing tracked debt (see STRUCTURE.md `##
  Structural debt`): `EventBridge` carries vitals coalescing, damage attribution, entity/block/
  inventory bridging and the string audit in one 294-line class. Both a Claude lens and Codex
  confirmed it is real and has not shrunk. **Direction:** the next event family goes in a sibling
  file the bridge composes, not the switch.
- **[P2]** `src/dashboard/server/outcome-log-source.ts:20-30` — `isLogRecord` re-implements the
  envelope type guard already defined as `isEnvelope` in `src/memory/outcome-log.ts:50-60` (same
  five field checks). The envelope schema is actively evolving (ADR-024/026/027), so a field added
  to one guard and not the other drifts silently with no test catching it. **Direction:** hoist
  into `src/memory/outcome-log-types.ts`, already the shared zero-dep contract per ADR-026, and
  have both call it.
- **[P2]** `src/dashboard/client/src/panels/DecisionsPanel.tsx:58-64` and `LogsPanel.tsx:36-42` —
  identical toggle-membership-in-a-Set logic character-for-character, though both panels already
  share `FilterChips`/`SearchBox`/`useRecordMatcher`. **Direction:** a small `useToggleSet<T>()`
  hook in `client/src/controls/`.

**Verified-sound (do not re-raise next baseline):** topology is SOUND — every `src/` directory
matches its STRUCTURE.md Layout bullet file-for-file, the root carries only config/docs, and no
generic bucket (`lib/`/`utils/`/`common/`/`misc/`) exists anywhere. `src/probe/` being code-free
and `src/adapter/` sitting at 13 flat files are both explicitly declared and justified in
STRUCTURE.md, not drift.

## Open questions

- **[P0, partly settled by ADR-016] What does "on-screen information" include?** The contract now
  fixes the shape: unlocked recipe-book entries → `teaching.pattern` (item grid → result, opaque);
  tooltips → `inspect` attrs; advancement toasts → `teaching.milestone` (refs only; text only under
  `teaching.text`, off on the rig); death-message cause → `cause_N`. **P0 settled the first cut**
  (`src/mc/perception.ts`): self/entity attrs = on_fire, crouching, sprinting, on_ground (+ in_water,
  in_lava, sneaking on self); block attrs = every block-state property (booleans/numbers as values,
  enums as `prop=value` flags); item attrs = durability; `cause_N` from `damage_event`, now keyed on
  the damage type's readable NAME (`lava`/`fall`/`mob_attack`, resolved from the login registry in
  `src/mc/damage-types.ts`) for the privileged reverse view — the agent still only sees `cause_N`.
  Default volume 16×8×16 half-extents, ≤32 entities, ≤512 blocks. **Still open [P1]:** whether entity
  health/posture cues beyond the flags byte are "visible".
- **[P0, decided: ADR-019] Which Minecraft version is the rig?** 1.21.4, fallback 1.21.1. **Still
  to confirm live [P0]:** pathfinder walks, auto-respawn, and the viewer render on 1.21.4 — the
  code is written, no server has been connected to yet.
- **[P6] Which invariants are truly game-agnostic?** Built in P1 as fixed code
  (`src/reflex/invariants/`): **`lethal-contact`** is safe anywhere a game has voxels the body can
  occupy (it only says "never enter a tagged type"). **`underfoot`** assumes gravity and diggable
  ground — in a game with neither it is harmless but pointless, and its footprint constant
  (`FOOTPRINT = 0.3`, a 0.6-wide body) is a body-size assumption the EvilEye harness must confirm
  or the guard must read from capabilities. Also EvilEye-dependent: contact attribution in the
  body (feet/head voxel) and "reach = 4.5" in `manipulate.ts` are Minecraft's numbers, on the body
  side where they belong.
- **[P4 — DONE, ADR-030] Fitness function shape.** Settled: `optimizer/fitness.ts` scores
  `(progress × novelty) ÷ effort × survivalGate`; standing still scores zero (progress×novelty≈0
  despite long survival) — tested. Weights live in one `FITNESS_WEIGHTS` object for retuning. The
  candidate knobs from the live runs (`engageHoldMs`, `fleeDistance`/`fleeHoldMs`) are exactly what
  the hill-climb walks via `REFLEX_PARAM_SCHEMA` steps. Open follow-ups below.
- **[P4] Optimizer follow-ups (deferred, not blocking).** (a) **Evolutionary search** — only if the
  bandit+hill-climb plateaus or the dimension count grows; the README/ADR-030 name it as the escape
  hatch. (b) **Emit a `throughput` record per epoch** (progress-per-effort + its terms) so the
  dashboard Stats panel shows it — currently the metric is computed on demand (`optimizer/fitness.ts`,
  `memory/rates.ts`) but no `throughput` outcome-log kind is written (a cross-package schema change,
  kept out of the P4 pass — see the dashboard-forward note below). (c) **Tune the optimizer cadence**
  (`OPTIMIZER_STEP_MS`, `minTrialDecisions`, `banditMinPulls`) against a real 24-hour run.
- **[P4] Vector retrieval — DEFERRED (keyword is adequate).** Keyword top-K (`memory/retrieval.ts`)
  matches opaque ids and words cleanly and P4 added no evidence it is too weak; adding an embedding
  dependency now would be speculative. Revisit only if retrieval quality is shown to block a phase.
- **[P4] Wire a live reflection-compaction job.** The mechanism is built (`memory/compaction.ts` +
  `OutcomeLog.prune`), but nothing calls it on a live run yet. Add a slow periodic pass (behind the
  ratchet's/optimizer's active seq windows) that runs `compactInto`, ideally with a planner-backed
  distiller for richer lessons (the seam takes an injected `Distiller`; the default is non-LLM).
- **[P4] Set the real per-hour spend cap.** `PLANNER_HOURLY_BUDGET_USD` ships at 0 (off). After the
  first billed run measures per-call cost (note: caching is a no-op on Haiku 4.5 below its 4096-token
  floor, ADR-028), the owner sets a real ceiling.
- **[P2] Adapter wire protocol.** The contract types are already plain JSON (ADR-016), so only
  the framing is open: JSON over WebSocket, request ids for `act`/`observe`, event fan-out. Define
  it early enough that `src/mc/` can be tested through it too, so the two implementations cannot
  drift.
- **[P2] `entity_left` on kill.** The contract reports `removed` vs `out_of_range` only. Decide
  whether a kill the agent caused deserves its own observed effect (a human sees the death
  animation) or whether `removed` right after `attack` is enough signal. P1 data point: a melee
  `attack` that kills resolves `done` with `entity_left` in its effects; one that times out with
  the target alive resolves `failed / timeout`, so the outcome is already distinguishable.
- **[P2] A lethal tag on a liquid the agent must sometimes cross.** The evidence rule makes any
  block that hurt-then-killed impassable. For a liquid that drowns (hurt while submerged, then a
  drowning death) that is a correct lesson with a costly consequence: every river becomes a wall.
  Seen in a P1 test run (an RCON-induced mess, memory deleted), not yet in honest play. Options
  when it shows up for real: let `lethal-contact` decay into a high penalty when the agent later
  crosses the type unharmed (evidence both ways), or let the planner (P2) propose a downgrade as a
  lesson. Do NOT special-case liquids in the body — that is an instinct.
- **[P2] Block-contact attribution has blind spots.** The body attributes a non-entity hit to the
  voxel it occupies (solid first, else feet). Hazards that hurt from BESIDE or BELOW (a cactus, a
  magma block underfoot, a fall) stay `unattributed` and unlearned. `damage_event` also carries an
  optional `sourcePosition` (explosions) that is not used yet. Decide whether "the block I am
  standing on" is a second, weaker attribution (risk: fall damage tags the ground) or whether these
  are simply lessons the planner distils (P2/P4).
- **[P2] Does relabeling leak through structure?** Numeric IDs are permuted, but counts, drop
  tables, and spawn patterns are still Minecraft's. Decide whether that is acceptable (a human also
  sees the structure) or whether the probe should report a "prior-leak" estimate.
- **[P5] Ground-truth source for calibration.** `minecraft-data` gives drops and recipes; entity
  behaviour (explodes, ranged, flees) needs a hand-written table.

## Dashboard emissions (P7 needs these — the agent modules must produce them)

The dashboard (ROADMAP P7, `docs/ARCHITECTURE.md` §8) is a pure **reader** of what the agent
already emits. Each item below is a datum a panel needs that the owning module does not yet specify;
the emission is the owning module's job, not the dashboard's. All records share the episodic
outcome-log envelope (`seq`, `tick`, `wallClock`, `kind`, `payload`).

- **[P2] Outcome-log record schema — done.** Fixed in `src/memory/outcome-log.ts` (ADR-024): the
  common envelope (`seq`, `tick`, `wallClock`) plus the discriminated `kind` union (`decision`,
  `skill_run`, `lesson`, `revert`, `discovery`, plus mirrored `died` / `respawned`). `revert` now
  emits (P3, below); `throughput` is not emitted yet (P4 below). This is the dashboard's contract.
- **[P2] Planner `decision` record with per-call token/cost accounting — done.**
  `src/planner/planner.ts` emits the `decision` record (trigger, model, goal, rationale, skill
  selected/authored); `src/planner/pricing.ts` computes `tokens` {input, output, cached} →
  `costUsd`. **Caveat:** the org's API key isn't workspace-scoped, so real calls 400 before
  generation — no tokens billed yet, so real per-call numbers are still unobserved.
- **[P2] Skill-run record — done.** Emitted by the agent loop (`src/planner/loop.ts`) on the
  executor's behalf (skill id, args, outcome, `FailureReason`, retries, `durationMs`).
- **[P2] Lesson record — done.** `src/memory/lessons.ts` emits `lesson` (id, distilled opaque text,
  source event window, confidence, supersedes), mirrored to the outcome log.
- **[P3] Revert record — done.** `src/learning/ratchet.ts` emits the `revert` kind
  (`src/memory/outcome-log-types.ts`) with a machine-readable shape (subject skill/param_set, from→to
  opaque version, trigger, fitness before/after) for the Decisions and Logs panels; the dashboard
  model reconciled to it by re-export (ADR-026/027).
- **[P4] Full fitness function — DONE (ADR-030).** `src/optimizer/fitness.ts` is the weighted
  progress/novelty/effort fitness, reusing `src/learning/fitness.ts` for the survival half. **Open:**
  the ratchet's revert-on-regression still reads the _minimal_ deaths-based signal (the safety net),
  while the optimizer's rich fitness drives the search direction — a deliberate split (ADR-030). If a
  future run shows the deaths-only revert is too coarse, feed the rich score into
  `regression.ts` too.
- **[P5] Structured discovery output.** `src/probe/` emits the QA **report** as prose; the Stats
  panel needs a machine-readable `discovery` record too (category, discovered/total, first-discovery
  tick, deaths-to-discover) so discovery-rate can be plotted, not just read.
- **[P4] Throughput / progress-per-effort metric — computed, not yet emitted.** ADR-015's utility is
  now a concrete pure function (`src/optimizer/fitness.ts`: progress = skills-done + lessons + goals;
  effort = wall + tokens + actions), and decisions/deaths-per-hour are read off the log
  (`src/memory/rates.ts`). **Open:** emit a `throughput` outcome-log record per epoch so the Stats
  panel plots it — a new record kind is a cross-package schema change (dashboard reconciles by
  re-export, ADR-026), kept out of the P4 pass; add it alongside the dashboard panel wiring.
- **[P7] Live sample lane — cost half done, vitals still open.** The dashboard (a file reader) now
  derives the cumulative-`costUsd` half of `stat_sample` from `decision` records
  (`src/dashboard/server/cost-sample-source.ts`, ADR-026). The **current vitals + resource counts**
  half is not in the log and cannot be read from a file, so it needs George (the composition root) to
  emit periodic `stat_sample` records off the live adapter snapshot + running cost counter; decide the
  cadence there. Until then the Vitals panel shows a clean "waiting for the live lane" state.

## Deferred work

- **[P1, wanted early — MVP built] Easy on/off control for George (the runner/lifecycle).**
  `src/runner/`: `npm run dev` / `npm start` / `npm run stop` / `npm run tray`
  (`scripts/george-tray.ps1`, hidden, start/stop/restart/quit from the tray icon). Stop is a message
  on the loopback control endpoint that runs the `ShutdownRegistry` — the seam the outcome log
  (P2) and the last-good ratchet (P3) register their flush into; it now flushes the label table,
  memory, the outcome log, and the ratchet, and closes the adapter. Tray verified on Windows (launches hidden, starts George as a managed
  child, George connects, graceful stop). Left: a start/stop button in the dashboard (P7); a tray
  icon file (`scripts/george.ico`, falls back to the stock icon).
  ("George" = the agent's name; Golem = the project.)
- **[P1/P7, post-merge] Tray also starts + opens the dashboard.** Owner wants `npm run tray` to
  launch the dashboard alongside George: spawn it as a SECOND managed child
  (`npm --prefix src/dashboard start`), add an "Open dashboard" menu item, auto-open the browser to
  `DASHBOARD_PORT`, tear it down on Stop/Quit; read `DASHBOARD_HOST` / `DASHBOARD_PORT` /
  `VIEWER_PORT` / `DASHBOARD_VIEWPORT_URL` from `.env` (as the tray already reads `VIEWER_PORT`). The
  dashboard session guarantees a clean prod `start` + one-time `ci`+`build`, and makes `start` fail
  loudly if the client isn't built so the tray can surface it. BLOCKED until `feat/p0-george-runner`
  and `feat/dashboard-observability` are both merged to `main` (the dashboard only lives on the other
  branch). Split: the runner/tray owns process orchestration, the dashboard session owns internals.
- **[P2] Body gaps still open after P1.** `hud.container` / `hud.combine` are always `null` and
  `combine` / `equip` / `drop` / `transfer` / `collect` / `close` resolve `unsupported` (no
  inventory UI yet); `teaching` is always empty (structured teaching);
  `capabilities.observation.light` is false (`bot.blockAt(pos).light` exists — wire it);
  `navigate` to an entity targets its position at call time (no follow); a non-preempt action
  arriving while one runs **queues** rather than failing; `entity_left.reason` is `removed` only
  when `entityDead` fired first. Ranged `attack` is verified only against a stationary target at
  6 voxels (GOTCHAS).
- **[P2] The P0 walk does not resume after a reflex preempt.** When a flee / avoid cancels its
  `navigate`, `p0-walk.ts` waits for the next `respawned` / `connected`. Harmless (the reflex
  layer keeps George moving when it matters) and the walk is deleted when the planner lands, so
  not worth fixing in place.
- **[P2] Reflex scan cadence vs. event volume.** The threat scan pulls a blocks-free snapshot
  every `scanIntervalMs` (250 ms). Cheap today; if `maxEntities` grows or the EvilEye harness is
  over a socket, decide whether the scan should ride on `entity_appeared/left` deltas instead.
- **[P1] Label table swap on world change.** A reconnect into a different world opens that world's
  table (`mineflayer-adapter.ts`), but ids minted into the old table by in-flight events during the
  swap are not re-minted; treat a world change as a session restart until P3 makes it matter.
- **[P2] EvilEye in-engine harness** — lives in `projects/EvilEye`, not here; implements the adapter
  contract. Gating dependency for ROADMAP P6.
- **[P2] Vector retrieval** — keyword top-K shipped (`src/memory/retrieval.ts`); add embeddings only
  if retrieval quality blocks P4.
- **[P2] Skill executor isolation** — the executor (`src/skills/executor.ts`) enforces a hard
  timeout and a capability-limited ctx, not true VM/worker isolation; a skill calls the live
  in-process adapter. True isolation is deferred; the reflex layer (P1) is the real safety boundary
  in the meantime.
- **[P2] Local / open-weight planner** — would make the cost table near zero; evaluate once the
  prompt budget is fixed.
- **[P2] Model-weight fine-tuning / RL on outcome data** — research track only; ADR-004 chose
  external memory instead.
- **[P2] Bedrock Edition support** — rejected for the rig (ADR-002); revisit only if a Bedrock-only
  need appears.
- **[P2] Multi-agent** — several golems on one server (cooperation, or independent probes with
  different label permutations for calibration variance). Needs the ratchet to be per-agent.
- **[P2] Style Stop-hook extension** — the global `style-stop.js` runs prettier/oxlint for JS/TS
  only. Not relevant while golem is pure TS; becomes relevant if the EvilEye harness (C++) is
  developed from this repo instead of `projects/EvilEye`.
- **[P2] Viewer auth** — prismarine-viewer has none; fine on localhost, needs a proxy if ever
  exposed. The dashboard (P7) inherits the same "local only, no auth" posture (ADR-018).
- **[P2] Over-the-shoulder viewer follow** — stock prismarine-viewer 1.33.0's third-person web
  client frames the bot only once and does not auto-follow (see docs/GOTCHAS.md); only first-person
  (`VIEWER_FIRST_PERSON=1`) keeps the camera on George continuously. A true following, over-the-
  shoulder third-person camera needs a patched/custom viewer client served from `src/watch/`.
- **[P7] Dashboard framework choice** — **decided: ADR-018.** React 19 + Vite + zustand SPA over a
  thin read-only express 5 reader (JSON snapshot + SSE), same origin, localhost on the machine
  George runs on, no auth. First cut built in `src/dashboard/` on stub data. Follow-ups it leaves:
  - **[P7] Wire real sources — DONE (ADR-026).** `src/dashboard/server/main.ts` now injects the
    real sources: `outcome-log-source.ts` tails `data/runtime/<worldId>/outcome-log.jsonl` behind the
    `LogSource` interface, `cost-sample-source.ts` derives the `StatSampleSource` cost lane from
    `decision` records, and `real-groundtruth.ts` reads the persisted label table's reverse view
    (`openLabelTable().view`) for the dual view. The world dir is auto-discovered (newest under
    `data/runtime/`) or pinned via `DASHBOARD_WORLD_ID`. The stub `sample/` remains only as a
    compiling fallback. The ratchet's `revert` records now flow through the outcome log the reader
    already tails (P3); the probe's structured output is still unbuilt.
  - **[P7] Reconcile `src/dashboard/model/` with `src/memory/`'s real record schema — DONE
    (ADR-026).** The schema was split into `src/memory/outcome-log-types.ts` (pure types) and
    `model/payloads.ts` now **re-exports** the real `DecisionPayload` / `SkillRunPayload` /
    `LessonPayload` / `DiscoveryPayload` / `DiedPayload` / `RespawnedPayload` (no re-declaration, so
    no drift). The old `ASSUMPTION`s resolved against the real types: `decision` gained `hard` and a
    `bootstrap` trigger and its `skill` is nullable; `skill_run.args` is `unknown`; `discovery` uses
    `firstTick`/`deathsToDiscover` as non-null numbers. `revert` was reconciled the same way once
    `src/learning/` emitted it (P3, ADR-027); only `throughput` stays dashboard-forward until
    `src/optimizer/` (P4) emits it.
  - **[P7] `stat_sample` cadence + tap point — partly settled.** The file-reader has no live adapter
    snapshot, so the real `StatSampleSource` emits a cost sample per `decision` (cumulative
    `costUsd`) with empty `stats`/`resources`; the Vitals panel shows "waiting for the live lane".
    A true live vitals/inventory lane still needs **George to emit `stat_sample` records** into the
    log (the owning-module emission below); once it does, the reader tails them like any record.
  - **[P2] Public deployment — undecided, not designed.** George runs on the owner's PC and the
    owner does not want an inbound tunnel open, so if a public dashboard is ever wanted it would
    be a **push-to-hosted** model (George pushes its emissions to a hosted store that a hosted
    dashboard reads), not inbound to the PC. The read-only hygiene in the reader keeps that door
    open; nothing else presumes it.
  - **[P7] Viewport embed hardening.** The Viewport panel probes the viewer URL with an opaque
    fetch and shows a placeholder until it answers; when `watch/` ships, confirm the iframe works
    across the two localhost ports (prismarine-viewer's socket.io) and that
    `DASHBOARD_VIEWPORT_URL` covers a non-default viewer port.
  - **[P2] Client dev ergonomics.** `npm run dashboard:dev` (Vite) proxies `/api` to a running
    `npm run dashboard`; a single "run both" script and a `dashboard:build` step in the build
    pipeline are still manual.

## Known issues

- **P0 live-verified in two ~40 s runs against the local 1.21.4 server** (2026-09-18): connect,
  spawn, label table persisted and reloaded, `navigate done`, `died` (attributed) → auto
  `respawned` → walked again, viewer HTTP 200, `npm run stop` ran every hook. **Still unverified:**
  respawn after a console `/kill`, reconnect after a kick, the viewer actually rendering in a
  browser (only the HTTP page was probed), and the tray on the desktop.
- **Initial connect now retries with backoff instead of failing fast** (2026-09-18): a server that
  isn't reachable at startup no longer exits George 1 (which had leaned on the tray's 15 s relaunch);
  he retries indefinitely on the same 5 s→60 s backoff as a mid-run drop and connects once the
  server comes up. Live-verified against the local server: pointed at a closed port (`MC_PORT=25599`)
  George logged repeated `attempt 1/2/3…` with 5 s→10 s→20 s backoff and no process exit; `npm run
stop` mid-retry stopped him gracefully in ~1.8 s (ran every hook, self-exited, no hard-kill); the
  normal port (25565) still connects and spawns on attempt 1. This also fixed a pre-existing
  `stop.ts` bug where the stop client never drained the control socket, so on Windows every graceful
  stop silently timed out on the 20 s grace and fell through to `taskkill` (see `docs/GOTCHAS.md`).
- **Entity events are unbounded by volume.** `entity_appeared` / `entity_left` fire for every entity
  the server tracks (its view distance), while `block_changed` is bounded to the max observation
  volume. Decide in P1 whether reflex wants the same bound on entities (needs a per-tick in/out
  scan) or keeps the wider "heard it coming" range.
- **Spawn is hostile at night.** George died twice within 15 s of respawning during the P0 smoke
  run. With the P1 reflex layer (2026-09-18) he kited a zombie for 90 s with zero deaths and, once
  engage outranked avoid, killed one. The full night-survival acceptance run is still to be done.
- **P1 live runs (2026-09-18, three ~2–5 min sessions + a second-bot probe):** flee fired on RCON
  `damage 9` and on lava contact; lava → `harmful-contact` ×3 → death → `lethal-contact` →
  `navigation costs applied: 1 block types` on the pathfinder, memory persisted and reloaded;
  zombie → `threat` → avoid / engage / kill; mortality anchor reported after the second death
  (confidence 0.67); no crash across four deaths and respawns; zero `STRING LEAK` lines; graceful
  stop ran every hook including the memory flush. The P0 `damage_event` off-by-one was found and
  fixed in the process (GOTCHAS). The test-run `memory.json` was deleted afterwards.
- `test/` uses `node:test` via `npm test` (added in P0, ahead of the ROADMAP P1 "test runner"
  note); no coverage of `src/mc/` beyond `world-id` because everything else needs a live bot.
- **Dashboard real-data wiring live-verified (2026-09-18, ADR-026):** a short George run against the
  local 1.21.4 server (workspace-scoped key, real Haiku calls) wrote
  `data/runtime/25bf77081890afec/outcome-log.jsonl` (8 `decision` + 7 `skill_run` records, real
  goals/skills/token cost) and a 62-entry `labels.json`. The dashboard auto-discovered that world and
  served it: `GET /api/log` returned the 15 real records, `GET /api/groundtruth` the 62-entry legend
  (`stat_4527 = health`), the SSE stream replayed records + the derived cost `stat_sample` lane
  (cumulative `costUsd`), the client shell served, and non-GET returned 405. **Not yet exercised
  live:** the Vitals panel with real vitals (needs the George `stat_sample` emission above), the
  Decisions/Logs `revert` panel with real reverts (the emitter is now built in P3 but no live run has
  produced a revert yet), and the Stats `discovery`/`throughput` panels (probe/optimizer emitters
  unbuilt — they render empty). No unit tests in the dashboard package yet (no test runner there).
