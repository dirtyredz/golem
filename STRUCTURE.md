# STRUCTURE — golem code-shape map

Status: **P0–P4 built** (`adapter/` types + label table + navigation costs, `mc/` body with
the P1 actions, `reflex/` rules + invariants + layer, `memory/` tags + mortality + episodic outcome
log + lessons + retrieval + compaction + rate metrics, `skills/` loader/executor/signatures/repair,
`planner/` client/prompt/routing/loop + caching helper + spend budget, `watch/` viewport, `runner/`
lifecycle, `dashboard/` built + wired to real data, `learning/` the P3 ratchet, `optimizer/` the P4
fitness + bandit + hill-climb feeding the ratchet); `probe/` is still a README stub. This file is the
intended shape; `docs/ARCHITECTURE.md` explains how the pieces work together and why.

Last full review: 2026-09-22 — baseline structural review ran (4 Claude lenses fanned out by
subtree + a Codex cross-model sign-off). **Verdict: FAIL**, three P0s. This stamp records that the
review happened, not that the repo passed it — see `dk list` (Docket items in `docs/items/`) for the full findings.

## What golem is, in one line

A clean-room naive-player agent: an LLM that is called rarely, sees a game only through an opaque,
label-stripped observation/action contract, and learns the game from scratch. Minecraft is the
calibration rig (known ground truth); the target is the owner's unreleased UE 5.8 game EvilEye,
where the same agent runs as a "where is the game lacking?" QA probe.

## The modules

Calls go **down** the stack (planner → skills → reflex → adapter → game); feedback (events,
outcomes, failures) flows **up**. Everything above the adapter is game-agnostic by construction.

| Layer            | Folder                                                | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                            | Speed / cost                   |
| ---------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1. Planner       | `src/planner/`                                        | Decide goals, author/repair skills, reflect on failures. Assembles a bounded-context prompt each call. The **only** module with an LLM client; it has no web, filesystem, or decompile tools — only skill authoring. **Built (P2, ADR-022/023).**                                                                                                                                                                         | Rare, event-driven, LLM tokens |
| 2. Skill library | `src/skills/` (runtime) and `data/skills/` (authored) | Reusable JS code the planner writes **against the adapter API**; executed under a sandbox+timeout, not reasoned about. Loader / signature index / executor / Voyager repair loop. **Built (P2).**                                                                                                                                                                                                                         | Seconds, free                  |
| 3. Reflex        | `src/reflex/`                                         | Deterministic survival & combat rules over adapter events and a periodic threat scan — flee reacts to damage, not a known health bar (mortality is learned, ADR-017); rules return intents, the layer arbitrates by priority and dispatches with `preempt`; driven by one typed param schema and two immutable hard invariants enforced as a guard over the adapter + the pushed cost table. **Built (P1, ADR-020/021).** | Milliseconds, free             |
| 4. Optimizer     | `src/optimizer/`                                      | Tunes reflex params against a progress-per-effort fitness (UCB1 bandit over presets → hill-climb); PROPOSES candidates into the P3 ratchet's slot, never accepts/reverts. No LLM. **Built (P4, ADR-030).**                                                                                                                                                                                                                | Background, free               |
| Adapter          | `src/adapter/`                                        | The game-agnostic contract (`GameAdapter`): bounded pull snapshot + push events over opaque ids, the action vocabulary (`navigate`, `break`, `place`, `interact`, `attack`, `combine`, …), the pushed navigation cost table, capability declaration, and the relabeling table. **See `docs/ADAPTER.md`.**                                                                                                                 | —                              |
| Minecraft body   | `src/mc/`                                             | The Mineflayer implementation of the adapter: connection/reconnect/respawn, the relabeled snapshot, the actions (locomotion, combat, manipulation) with the learned-hazard cost table on the pathfinder, the event bridge, the string audit. The only place Minecraft vocabulary exists. **Built (P0 + P1); one file per responsibility, see `src/mc/README.md`.**                                                        | —                              |

Cross-cutting support modules:

| Folder           | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/memory/`    | External memory: learned hazard/threat tags with evidence + the mortality learner, persisted per world (**built, P1**); the append-only episodic outcome log (the dashboard's contract, ADR-024), semantic lessons, and top-K keyword retrieval (**built, P2**). Never loaded wholesale into a prompt.                                                                                                                                                                                                                     |
| `src/learning/`  | The ratchet (**built, P3, ADR-027**): last-good vs. candidate versions of mutable params/skills, a minimal deaths-based epoch fitness (full fitness is P4), revert-on-regression, the death-spiral guard and a no-progress detector both raising the `rethink` planner trigger, persisted per world. Lives outside the avatar; survives death; owns the `died`/`respawned` log records and emits `revert`.                                                                                                                 |
| `src/probe/`     | What the project produces: discovery-rate scoring of learned lessons against Minecraft ground truth (calibration), and the learnability / game-feel QA report (dead-ends, missing feedback, difficulty spikes, exploits, "couldn't progress").                                                                                                                                                                                                                                                                             |
| `src/watch/`     | prismarine-viewer viewport so a human can peek at the bot. Lazy-loaded and failure-isolated; never blocks or crashes the agent loop. Viewport only — the dashboard frames it. **Built (P0).**                                                                                                                                                                                                                                                                                                                              |
| `src/runner/`    | George's process lifecycle: the `ShutdownRegistry` (the flush seam memory/learning register into), the loopback control endpoint + pid file behind `npm run stop`, signal handling. (The P0 stand-in walk was deleted at P2, replaced by the planner's agent loop.) Game-agnostic; never imports `mc/`. **Built.**                                                                                                                                                                                                         |
| `scripts/`       | Operator scripts outside the Node process: `george-tray.ps1`, the Windows tray on/off toggle (`npm run tray`).                                                                                                                                                                                                                                                                                                                                                                                                             |
| `src/dashboard/` | The human window: a read-only web surface (viewport + stats + decisions + logs) over the agent's existing emissions. Reads `memory/`, `learning/`, `probe/`, embeds `watch/`, and holds the ground-truth view. Pure reader — nothing depends on it. **Built and wired to real data (ADR-018/026): React + Vite + zustand client over a thin express reader that tails George's on-disk outcome log and reads the persisted label table's reverse view; the stub `sample/` data is retained only as a compiling fallback.** |
| `src/index.ts`   | Composition root: env → runner → body (`groundTruth` + body hook only to watch) → memory (per world) → the invariant guard over `agent` → the reflex layer → the episodic outcome log + the planner's agent loop (when `ANTHROPIC_API_KEY` is set; else reflex-only). Everything above the body gets the GUARDED adapter. Wiring only.                                                                                                                                                                                     |

## Dependency direction

```
index.ts
  ├─ planner ──▶ memory (retrieve), skills (author/run), adapter (snapshot types only)
  ├─ skills ──▶ adapter (actions + observations), reflex (primitives: flee/engage)
  ├─ reflex ──▶ adapter (events + actions + navigation costs), memory (tags, mortality, hazard learning)
  ├─ optimizer ──▶ reflex (params only), memory (fitness inputs), learning (fitness reuse + PROPOSES into the ratchet's candidate slot)
  ├─ learning ──▶ memory (outcome log I/O + types), reflex (params: candidate/last-good swap), adapter (event + barrel types only)

  ├─ probe ──▶ memory (lessons), adapter (label table — un-relabel privileged, with watch + dashboard)
  ├─ watch ──▶ mc (the body hook, read-only), adapter (ground-truth view)
  ├─ dashboard ──▶ memory + learning + probe (read outputs), watch (embed viewport), adapter (ground-truth view)
  ├─ runner ──▶ adapter (barrel types only) — never mc
  ├─ index.ts ──▶ planner (the agent loop), skills (load/write), memory (outcome log), learning (the ratchet; brokers rethink + skill-restore callbacks between it and the loop) — wiring
  └─ adapter ◀── mc (implements the contract; holds the label-table minter)
```

Rules that keep the shape honest:

- `mc/` is the only importer of `mineflayer`, `mineflayer-pathfinder`, `mineflayer-pvp`,
  `minecrafthawkeye`. Nothing above the adapter may import them or mention a Minecraft name.
- `adapter/` owns the relabeling table. Only `probe/` (offline scoring), `watch/` (the human's
  view), and `dashboard/` (the human window that frames the view) may resolve an opaque ID back to a
  real name; the planner, skills, reflex, and memory never can. Structurally: the agent layers import
  `src/adapter/index.js` (the barrel) only; the privileged `adapter/groundtruth.ts` and
  `adapter/labels.ts` are excluded from it and an `.oxlintrc.json` override makes importing them from
  the agent layers a lint error. `dashboard/` is a privileged consumer, not an agent layer, so it is
  outside that override (add it there only if it ever gains an agent-facing sub-module).
- `planner/` is the only importer of the LLM SDK, and it constructs the client with **no tools**
  beyond skill-authoring. No web search, no fetch, no filesystem, no shell. This is a code-level
  invariant, not a prompt instruction.
- `reflex/invariants/` is fixed, tested code the planner may **propose** changes to (as a diff in
  the outcome log for a human to review); no runtime path lets it be overwritten live. It is
  enforced as a frozen decorator over the adapter (`guard.ts`) — the composition root hands the
  guarded adapter to everything above the body — plus the `NavigationCosts` pushed into the body.
- Numeric params live in one typed schema in `reflex/params.ts`; `optimizer/` and `learning/`
  mutate values through `ReflexParamStore.set` / `applyParamPatch` only (unknown keys are errors,
  values clamp to the schema).
- `memory/` tags are earned from the agent's own events (`hazard-learning.ts`) and never written
  from a name; the body resolves opaque→real for the cost table only, inside `mc/`.
- Any hand-coded game-specific "instinct" in `mc/` (a hazard the agent is spared from learning)
  goes on a documented list in `src/mc/README.md`. Default: empty. Each entry weakens the benchmark.

## External dependencies

| Package                              | Used by             | Why                                                                                                                                                |
| ------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mineflayer`                         | `mc/`               | Headless Java Edition client; structured world state, no screenshots.                                                                              |
| `mineflayer-pathfinder`              | `mc/`               | A\* navigation behind `adapter.goto`; its movement cost table is where learned hazard blocks are made impassable.                                  |
| `mineflayer-pvp`                     | `mc/`               | Melee engage loop behind `adapter.attack`.                                                                                                         |
| `minecrafthawkeye`                   | `mc/`               | Ranged aiming behind `adapter.aim`.                                                                                                                |
| `prismarine-viewer`                  | `watch/`            | Browser view of the bot's world.                                                                                                                   |
| `canvas`                             | `watch/`            | Native 2D canvas `prismarine-viewer` hard-requires but only lists as a devDependency; prebuilt binary on Windows x64 / Node 22 (ADR-019, GOTCHAS). |
| `express` (5)                        | `dashboard/server/` | The read-only reader: JSON snapshot + SSE + static client. A direct dependency; the copy `prismarine-viewer` nests is its own.                     |
| `react` 19, `zustand`                | `dashboard/client/` | The four-panel SPA and its one store (ADR-018).                                                                                                    |
| `vite`, `@vitejs/plugin-react` (dev) | `dashboard/client/` | Client build (`npm run dashboard:build`) and dev server. TypeScript stays on golem's pinned 5.x.                                                   |
| Anthropic SDK (P2)                   | `planner/`          | The only token spender; prompt caching on system prompt + skill signatures.                                                                        |

## Layout

- `src/planner/` — LLM planner (the only Anthropic-SDK importer), one file per responsibility: `client` (the clean skill-authoring tool set + SDK client), `pricing` (per-call token→cost), `prompt` (the PURE bounded-context assembly; `cachedSystemBlocks` builds the stable prefix), `caching` (the cache-breakpoint translation shared by `decide`/`repairSkill`, ADR-028), `budget` (the per-hour spend hard-stop, ADR-029), `triggers` (novelty + hard-moment), `planner` (`decide` / `repairSkill`), `loop` (the event-driven agent control loop that replaced the P0 walk; enforces the budget). No external-knowledge tools by construction (ADR-022)
- `src/skills/` — skill library runtime, one file per responsibility: `signature` (the skill contract + `SignatureIndex`), `loader` (load/write `data/skills/*.mjs`), `executor` (sandbox + hard timeout), `retry` (the Voyager author/repair loop)
- `src/reflex/` — deterministic reflex layer: `params` (the one typed schema + store), `rule` (intent / rule types + priorities), `flee-point` (shared geometry), `reflex-layer` (subscribe, scan, learn, push costs, arbitrate, dispatch). Sub-homes, one responsibility each:
  - `src/reflex/rules/` — one reactive rule per file (`flee-under-damage`, `flee-low-vital`, `avoid-radius`, `engage-retreat`); each returns an intent, never acts
  - `src/reflex/invariants/` — the hard invariants as fixed code: `lethal-contact` (tags → `NavigationCosts`), `underfoot` (pure geometry), `guard` (the frozen adapter decorator that enforces both)
- `src/optimizer/` — parameter tuning against a fitness function (bandit / hill-climb / evolutionary); no LLM. One file per responsibility: `fitness` (the pure progress-per-effort score over the outcome log), `candidates` (the discrete strategy-preset arms), `bandit` (UCB1), `hillclimb` (pure coordinate ascent), `optimizer` (the orchestrator that proposes into the ratchet), `optimizer-store` (per-world `optimizer.json` search state)
- `src/memory/` — external memory, opaque ids only: `tags` (hazard/threat tag store + read face), `hazard-learning` (event → tag with the evidence rule), `mortality` (the learned fatal-stat anchor), `store` (per-world `memory.json`, tags + mortality + lessons), `outcome-log-types` (the append-only episodic schema — pure types, the cross-module + dashboard contract, no `node` deps), `outcome-log` (the JSONL file I/O over that schema, incl. `prune` for compaction), `lessons` (semantic lessons store), `retrieval` (top-K keyword retrieval), `compaction` (reflection: distil a raw window → lessons → discard, P4), `rates` (decisions/deaths-per-hour analytics over the log, P4)
- `src/learning/` — the ratchet, one responsibility per file: `constants` (the named tunables — `DEATH_SPIRAL_K`, epoch size, stuck thresholds), `fitness` (minimal deaths-based epoch fitness from the outcome log), `versions` (the generic last-good/candidate `VersionStore<T>`), `regression` (revert-on-regression decision), `spiral` (the death-spiral guard), `stuck` (the no-progress detector), `ratchet-store` (per-world `ratchet.json` persistence), `ratchet` (the orchestrator: subscribes to `died`/`respawned`, drives the guards, reverts params/skills, raises `rethink`)
- `src/adapter/` — world-abstraction / label-stripping adapter: the game-agnostic observation+action contract and relabeling table (Mineflayer today, EvilEye harness later). One file per face: `ids`, `geometry`, `observation`, `teaching`, `actions`, `events`, `capabilities`, `navigation` (the pushed cost table), `adapter`, barrel `index`; privileged `labels` (minter type), `groundtruth` (reverse view type) and `label-table` (the shared minter + reverse-view implementation, game-agnostic, persisted per world) outside the barrel. **Deliberately flat at 13 files:** each is one face of a single contract and the EvilEye harness reads it as one page; a sub-folder per face would be nesting without a responsibility
- `src/mc/` — Mineflayer implementation of the adapter, one file per responsibility: `config` (env), `session` (connect / reconnect / respawn / plugin load), `world-id`, `handles` (session-scoped entity handles), `perception` (game state → opaque readings), `observe` (snapshot builder), `events` (bot events → adapter events, contact attribution, the string audit), `string-filter` (the audit + `relabelText`), `capabilities`, `damage-types` (login damage-type registry captured at bot creation → readable cause names in the ground-truth view), `mineflayer-adapter` (the `GameAdapter` composition + bundle factory). Sub-home:
  - `src/mc/actions/` — the controls: `dispatcher` (serialization, preempt, effects window), `cancel` (the cancel vocabulary), `navigation` (the pathfinder `Movements` table with the plugin instincts cleared + `applyCosts`), `combat` (pvp melee, hawkeye ranged), `manipulate` (`break` / `place` / `interact` / `use_held` / `select`)
- `src/probe/` — learnability probe: discovery-rate scoring against ground truth (calibration) and the game-feel / QA report
- `src/watch/` — prismarine-viewer viewport for human observation: lazy-loaded, failure-isolated, viewport only (the dashboard frames it)
- `src/runner/` — George's process lifecycle: the shutdown-hook registry (the seam memory/learning flush into), the loopback control endpoint + pid file behind `npm run stop`, signal handling. Game-agnostic: never imports `mc/`. (The P0 stand-in walk was deleted at P2.)
- `scripts/` — operator scripts outside the Node process: the Windows tray toggle (`george-tray.ps1`)
- `test/` — `node:test` suites run by `npm test` (`node --import tsx --test`), one file per module under test; no live server needed
- `src/dashboard/` — read-only observability web surface (viewport + stats + decisions + logs) over the agent's existing emissions; privileged un-relabel consumer, nothing depends on it (ADR-018). **A self-contained package** (own `package.json` / `node_modules` / `tsconfig.json`) so the agent's root install carries no dashboard/UI deps. **Wired to George's real on-disk emissions** (ADR-026); `src/dashboard/sample/` is retained as a compiling stub, no longer the runtime source. Sub-homes, one responsibility each:
  - `src/dashboard/model/` — the reader data-model: the outcome-log `envelope` + `kind` union, per-kind `payloads`, the `live` lane (`stat_sample`, SSE framing), and the `api` route contract. **Reconciled to the real schema: the shared kinds re-export the real types from `src/memory/outcome-log-types.ts` (never re-declared); `revert`/`throughput` stay dashboard-forward until P3/P4 emit them (ADR-026).**
  - `src/dashboard/groundtruth/` — the dual-view join primitives: `opaque-text` (find ids in text, shared server/client), `real-groundtruth` (loads the persisted label table's reverse view, empty-view fallback — the real source), and `stub-groundtruth` (the in-memory stand-in the sample data uses)
  - `src/dashboard/sample/` — stub data conforming to `model/`: the sample `log`, the sample `labels` (the only file naming real things, and only as the stub view's backing table), drifting `stat-samples`, and the timer-driven sample `sources`. A compiling reference/fallback, not the runtime source
  - `src/dashboard/server/` — the thin read-only express app: `config` (env, incl. `dataDir`/`worldId`), `sources` (the `LogSource`/`StatSampleSource` interfaces), `outcome-log-source` (the real tailing JSONL reader), `cost-sample-source` (the real cost lane derived from `decision` records), `real-sources` (world-id discovery + composing factory), `api-routes` (JSON snapshots), `stream-route` (SSE), `static-client` (built SPA, locked to one dir), `app` (read-only guard + wiring), `main` (entry — the one swap point onto real data)
  - `src/dashboard/client/` — the React 19 + Vite + zustand SPA (own `tsconfig.json`, DOM lib, `Bundler` resolution; excluded from the root tsc). One file per panel under `panels/` (Logs and Decisions split their per-record rendering into `LogSummary` / `DecisionCard`; each panel holds only filter/search/collapse state), `App.tsx` the 2×2 shell. Client sub-homes:
    - `src/dashboard/client/src/api/` — `endpoints` (typed fetch), `stream` (SSE client), `bootstrap` (startup load), `poll` (snapshot-polling fallback when SSE is proxy-buffered, dedup by seq)
    - `src/dashboard/client/src/store/` — the one zustand store
    - `src/dashboard/client/src/groundtruth/` — the dual view rendered: `DualId`, `DualText`, `use-dual-view` (the join) and `record-search` (the dual-aware matcher — a query on `entity_7` also matches its legend name)
    - `src/dashboard/client/src/controls/` — reusable data-agnostic panel controls: `FilterChips`, `SearchBox` (neither knows a record kind)
    - `src/dashboard/client/src/charts/` — chart primitives, one mark per file, hand-rolled inline SVG (ADR-025): `StatTile`, `Sparkline`, `LineChart`, `ColumnChart`, `BarRow`, `EventTimeline`, `Legend`, `ChartTooltip`, plus pure `scale`/`hover`/`palette` helpers, the `use-width` hook, and `charts.css`. Data-agnostic
    - `src/dashboard/client/src/stats/` — the Stats panel's content: selectors (`summary`, `series`, `format`) and one section per metric (`VitalsSection`, `DeathsSection`, `DiscoverySection`, `CostSection`, `ThroughputSection`, framed by `StatSection`); `panels/StatsPanel.tsx` only composes them
- `data/skills/` — LLM-authored skills (generated code against the adapter API, version-controlled, one file per skill)

`src/index.ts` is the composition root. `data/runtime/` (outcome logs, param history, the
relabeling table) is git-ignored runtime state, not code.

## Structural debt

**The 2026-09-22 baseline structural review FAILED with three P0s — full detail in
the Docket items (`dk list`, the three P0 bugs dated 2026-09-22), scoped as a
separate job, not fixed in this pass:**

- `src/skills/loader.ts:46` imports planner-authored skill source as native ESM, executing
  top-level code before shape validation, with unrestricted Node/filesystem/network/body access.
- `src/skills/signature.ts:47` hands skills the FULL `GameAdapter` (including
  `setNavigationCosts`, `close`, and preemptive `act`), not a narrow capability-safe interface.
- `src/mc/events.ts:84` / `src/mc/mineflayer-adapter.ts:145` — the string audit is fail-**open**:
  a detected leak is logged but the event/observation still passes through.

Net effect: **the clean-room boundary is enforced at import time (static, oxlint-checked) but not
at runtime** — an authored skill imports cleanly and then, at runtime, holds the real adapter and
can act outside the intended layer. Do not read the module list above ("no Minecraft vocabulary
above `adapter/`") as proof the boundary holds end to end; it proves only the static half. See
`dk list` for the full three-finding writeup, the P1/P2 findings from the same review, and
the sound/no-drift verdicts (topology, `probe/`, `adapter/`) that don't need re-raising.

Below is debt tracked before this baseline; watch for these as the phases land (see
`docs/ROADMAP.md`):

- `reflex/` is the module most likely to accrete (every "the bot died because…" fix wants to land
  there). Rules are one-per-file under `reflex/rules/` and invariants under `reflex/invariants/`;
  `reflex-layer.ts` (~190 lines) holds learn + push + arbitrate + scan — if a fifth job arrives
  (say, outcome-log emission), extract the arbiter first.
- `mc/events.ts` now carries vitals coalescing, damage attribution, entity/block/inventory bridging,
  and the audit call (~280 lines). The next event kind (`attr_changed`, `teaching`, `signal`)
  should go in a sibling file that the bridge composes, not in the switch.
- `reflex/invariants/guard.ts` probes the body with `observe`/`inspect` per guarded request (one
  cheap snapshot per `break`, two inspects per `navigate`). Fine at reflex cadence; if skills issue
  hundreds of `break`s a minute, cache the last scan's self position from the layer instead.
- `mc/` is where Minecraft knowledge will try to leak upward ("just check if it's a creeper"). The
  adapter boundary is the benchmark; a leak is a correctness bug, not a style issue.
- `planner/` prompt assembly must stay a pure function of (snapshot, goal, retrieved) → prompt, or
  the bounded-context guarantee quietly erodes.
- **[P2, from the P0–P4 push review]** three cheap seams to tidy, none behavioural: (a) the per-world
  JSON-store pattern (read→parse→ENOENT-null→mkdir→write) is now copied three times
  (`learning/ratchet-store.ts`, `optimizer/optimizer-store.ts`, `memory/store.ts`) — extract one
  `openWorldJsonStore<T>(dataDir, worldId, file, isValid)` in a shared home, each keeps its own type
  guard; (b) `memory/compaction.ts` and `memory/rates.ts` are built + tested but **unwired** — no
  caller in `index.ts`/dashboard yet (compaction needs a periodic call behind the ratchet/optimizer
  seq floor; rates needs a dashboard read) — deferred, see `docs/BACKLOG.md`; (c)
  `dashboard/client/src/stats/summary.ts` hand-walks records for aggregates — when it grows a
  rate/trend display, import `memory/rates.ts` rather than re-deriving.
- **[P2 abstraction-lens — mostly resolved in P4]** The cached-system-prefix DRY seams were factored
  while fixing caching: `planner/prompt.ts` now exposes `cachedSystemBlocks(signatures)` (shared by
  `assemblePrompt`/`assembleRepairPrompt`) and `planner/caching.ts` owns `toCachedSystemParam(system)`
  (shared by `decide`/`repairSkill`), and the stale `src/index.ts` header was rewritten for the current
  wiring. **Still open:** the `skill_run` outcome-log record (the dashboard contract, ADR-024) is still
  constructed twice in `planner/loop.ts` (the `use_skill` path and the `runWithRepair` `onRun`
  callback) — extract one `logSkillRun(...)` closure so a new field can't be added to one site and
  forgotten in the other. Cosmetic/DRY, no behaviour change.
- `dashboard/` must stay a pure **reader** of the outcome log / ratchet / probe output. The moment it
  needs a datum the log does not carry, the fix is to make the owning module emit it (recorded in
  `docs/BACKLOG.md`), never to have the dashboard reach into the live agent or invent a parallel
  format. It is also a web surface with four panels — keep each panel and the ground-truth join as
  separate files so it does not become a second God-module beside `watch/`. `dashboard/model/` was a
  hand-written **mirror**; now that the real schema has landed it is **reconciled by import** — the
  shared kinds re-export `src/memory/outcome-log-types.ts` (ADR-026), so the mirror cannot drift.
  Only `revert`/`throughput` remain locally declared, as dashboard-forward shapes until P3/P4 emit
  them; when they land, reconcile the same way (re-export, never re-declare).

## Verified sound (2026-09-22 baseline)

**Verified-sound (do not re-raise next baseline):** topology is SOUND — every `src/` directory
matches its STRUCTURE.md Layout bullet file-for-file, the root carries only config/docs, and no
generic bucket (`lib/`/`utils/`/`common/`/`misc/`) exists anywhere. `src/probe/` being code-free
and `src/adapter/` sitting at 13 flat files are both explicitly declared and justified in
STRUCTURE.md, not drift.
