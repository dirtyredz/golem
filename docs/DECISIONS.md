# DECISIONS — architecture decision records (newest first)

Format: context → decision → rationale → rejected alternatives. ADR-001..019 were proposed on
2026-09-18; ADR-020/021 were made while building P1, ADR-022..024 while building P2, and ADR-018 +
ADR-025 while building the observability dashboard (P7); ADR-026 wired that dashboard onto the real
emissions. All are exercised by running code. (The merge of the P2 and dashboard branches briefly
left two ADR-018 and two ADR-020 blocks; the dashboard's chart ADR was renumbered to ADR-025 and the
duplicate 018 draft dropped so every number is unique again.)

## ADR-030 — The optimizer: full progress-per-effort fitness, a bandit → hill-climb search, and it PROPOSES into the P3 ratchet (never reimplements accept/revert)

- **Context:** ROADMAP P4 asks `src/optimizer/` for a real fitness function (beyond P3's minimal
  deaths-only signal), candidate generation (bandit over discrete sets + hill-climb on continuous
  params), and the classic guardrail: it must not learn "stand still in a hole." The P3 ratchet
  (ADR-027) already trials/accepts/reverts a candidate param set; the optimizer must feed it, not
  duplicate it.
- **Decision:**
  1. **Fitness is the ADR-015 utility made concrete** (`optimizer/fitness.ts`, pure over the outcome
     log): `score = (progress × novelty) ÷ (effort + ε) × survivalGate`, where progress = completed
     skills + lessons + goals reached, novelty = distinct goals + distinct skills + lessons (breadth,
     so grinding one action decays it), effort = wall-minutes + tokens + actions, and
     `survivalGate = 1/(1 + deathsPerHour × k)`. It **reuses** `learning/fitness.ts`'s life-pairing for
     the survival half. Standing still scores **zero** — it survives (gate ≈ 1) but `progress × novelty
≈ 0` — which is the whole guardrail; effort-minimisation (idleness) is punished the same way.
  2. **Two-phase search:** a UCB1 bandit (`bandit.ts`) over a small catalogue of strategy presets
     (`candidates.ts`) finds the best region, then coordinate hill-climbing (`hillclimb.ts`) refines
     the continuous params one key at a time by the schema `step`. Evolutionary search is deferred
     (the dimension count does not justify it yet — BACKLOG).
  3. **It proposes, the ratchet decides.** The optimizer calls `ratchet.setParamCandidate(patch)` only
     when no candidate is pending, so it never clobbers a trial in flight; the ratchet still owns
     trial/accept/revert and the death-spiral net. `optimizer.step()` (score the resolved trial → learn
     → propose the next) runs on a slow timer in the composition root, never per tick. Search state
     persists per world (`optimizer.json`, `optimizer-store.ts`) so a long run resumes its bandit
     stats and climb position. No LLM anywhere (`.oxlintrc.json` clean-room override covers the folder).
- **Rationale:** separating "which candidate next" (optimizer, rich fitness) from "is this candidate
  safe" (ratchet, deaths-based revert + spiral guard) keeps each cheap and testable and means the two
  cannot fight. Proposing full param sets (every key) makes a candidate land exactly as intended
  regardless of the ratchet's current last-good.
- **Rejected:** the optimizer performing its own accept/revert (duplicates ADR-027 and races the
  ratchet); a wall-clock-only or survival-only fitness (rewards the death-in-a-hole degenerate);
  proposing sparse patches (they compose onto a drifting last-good, so the trialed config is
  ambiguous).

## ADR-029 — Cost hardening: a configurable per-hour spend HARD STOP (default off) and decisions/hour read off the log

- **Context:** ROADMAP P4 asks for a per-hour token budget with a hard stop and a decisions-per-hour
  trend that stays flat or declining — the guard against an unattended run running away on tokens.
- **Decision:** A rolling per-hour spend cap (`planner/budget.ts`, USD, injectable clock, pure and
  unit-tested) is checked in `loop.ts` **before** each planner call; over budget → the loop halts
  planner calls (George runs reflex-only) and re-arms once the window frees, logging the trip. It is
  env-configurable via `PLANNER_HOURLY_BUDGET_USD` with a **default of 0 = disabled** (owner ruling,
  2026-09-18): the real ceiling is set only after the caching fix lets a billed run measure per-call
  cost, so the first measurement run is never capped prematurely. Decisions-per-hour and deaths-per-hour
  are pure reads over the existing `decision`/`died` records (`memory/rates.ts`) — no new record kind;
  the dashboard's Stats panel can call them against the log it already tails.
- **Rationale:** a hard stop on real dollars is the honest cost valve; keeping the cap off by default
  avoids interfering with the very measurement that will set it. Deriving the trend from records
  already in the log keeps the reader a pure reader (ADR-026) and needs no schema change.
- **Rejected:** a token-count cap (dollars are what the owner budgets, and cost already accounts for
  cached vs. uncached); a tight baked-in default (would throttle the first post-caching run before its
  numbers exist); a new `budget_stop`/`throughput` outcome-log kind now (a cross-package schema change
  for a metric a pure function already yields — deferred, BACKLOG).

## ADR-028 — Prompt caching is placed correctly, but is a NO-OP on Haiku 4.5 below its 4096-token cache floor

- **Context:** A live run showed `cached: 56` of ~1772 input tokens — the ~1.5K-token stable system
  frame was not being cached, projecting ~$17/day. The brief read this as a caching bug to fix.
- **Decision:** The caching **mechanism is correct** and stays: caching is a prefix match over
  `tools → system → messages`, and marking the LAST stable system block (`planner/caching.ts`,
  `toCachedSystemParam`, now shared by `decide` and `repairSkill`) caches the whole stable prefix
  (tools + frame + skill signatures). The reason nothing cached is **not** placement — it is the
  model's **minimum cacheable prefix**: Anthropic silently declines to cache a prefix below a per-model
  floor, and that floor is **4096 tokens for Claude Haiku 4.5**, the default `PLANNER_MODEL` (ADR-023).
  golem's bounded prompt is ~1.7K tokens **by design** (ADR-006), far below 4096, so on Haiku the
  breakpoint is a no-op and `cache_read`/`cache_creation` stay ≈ 0. We do **not** pad the prompt to
  clear the floor — that would fight the bounded-context invariant and inflate every call. The
  breakpoint is left correctly placed so caching engages the instant the model or prompt clears the
  floor (Claude Sonnet 5 floor = 1024, Claude Opus 5 = 512).
- **Rationale:** honesty over a cosmetic "fix": the mechanism was never wrong, and faking a cache hit
  by padding would raise cost, not cut it. On Haiku at this prompt size, per-call cost is already low
  ($1/MTok in) and the effective cost valve is the per-hour hard stop (ADR-029), not caching. If the
  owner wants caching to actually pay off, the lever is model choice (a lower-floor model), a deliberate
  trade recorded here — not a code change.
- **Rejected:** moving the breakpoint (it is already maximal); padding the stable prefix past 4096
  tokens (dishonest, defeats ADR-006, raises cost); assuming caching in the cost model on Haiku (§5 is
  re-derived to state caching is off on Haiku at this size); switching `PLANNER_MODEL` off Haiku here
  (an owner env decision with its own per-token cost tradeoff, not the developer's to make).

## ADR-027 — The learning ratchet: param sets are the live-wired mutable thing, deaths-based fitness, and two `rethink` paths (spiral + no-progress)

- **Context:** ROADMAP P3 asks for last-good/candidate versioning of the two mutable things (reflex
  param sets and skills), revert-on-regression, and a death-spiral guard raising `rethink`. Two
  design forks had to be settled: (1) how much of the mutation path to wire live in P3, when the
  optimizer that will actually drive param mutations is P4 and the planner already authors skills;
  and (2) the observed failure that motivated the phase — George THRASHED (re-authored one skill
  v1→v2→v3, repeated one goal for hundreds of decisions) **without dying**, which a death-based
  guard structurally cannot catch.
- **Decision:**
  1. **One generic `VersionStore<T>`** (last-good/candidate/promote/revert, opaque `g`/`c` version
     tags) instantiated for both mutable things. **Param sets are fully live-wired** through the
     existing `ReflexParamStore` (ADR-007) — the ratchet reverts by re-applying last-good, which
     re-pushes the cost table for free. **Skills are versioned by source snapshot**: the loop passes
     the source it is about to overwrite so the ratchet can revert a _modified_ skill; a brand-new
     skill is its own baseline (reverting to "absent" — deleting a file — is out of scope for P3).
  2. **A minimal deaths-based epoch fitness** (`fitness.ts`: survival ticks + death count, read from
     the outcome log), and revert-on-regression (`regression.ts`) comparing a candidate epoch's mean
     survival / death count against last-good. The **full** progress/novelty/effort fitness is
     explicitly P4's optimizer; P3 states that boundary rather than half-building it.
  3. **Two paths raise the same `rethink`.** The death-spiral guard (`spiral.ts`) fires once at
     `DEATH_SPIRAL_K` consecutive net-negative respawns (force-revert all + rethink). A **no-progress
     detector** (`stuck.ts`) — new relative to the ARCHITECTURE sketch — watches the planner's own
     `decision` records and raises `rethink` on a repeated goal (`STUCK_SAME_GOAL_RUN`) or repeated
     authoring of one skill id (`STUCK_REAUTHOR_COUNT`). Progress is defined as a _change_ of goal,
     not a skill's "done" outcome (a skill can run "done" while the goal is nowhere near reached).
  4. **`rethink` is a new `DecisionTrigger`** (highest loop priority). `loop.rethink()` drops the
     current goal, aborts any running skill, and requests a decision whose prompt tells the planner to
     choose a materially different approach.
  5. **The ratchet owns the `died`/`respawned` log records** (moved out of the planner loop) so it
     runs — and the spiral guard protects — even on a reflex-only overnight run with no API key.
  6. **Persistence is per-world `ratchet.json`, written before every mutation** (`ratchet-store.ts`),
     so a crash can never lose last-good; state reloads on start and the live config is restored to
     the candidate that was on trial.
- **Rationale:** wiring params live (small, typed, clamped) makes the injected-bad-mutation → revert
  guarantee real today; snapshotting skills keeps deliverable coverage without a fragile delete path.
  The no-progress detector is cheap (reads records already emitted) and addresses the actual behaviour
  that prompted the phase, which the death guard alone would miss. Keeping fitness minimal avoids
  pre-building P4. The ratchet never lets the LLM overwrite itself or the invariants (GOTCHAS): the
  planner only proposes candidates; the ratchet decides promote/revert.
- **Rejected:** routing every planner skill-author through the ratchet's candidate slot before it runs
  (couples the loop to learning and delays execution — the loop notifies after the fact instead);
  a wall-clock fitness (the log is tick-stamped and deterministic — ticks win); folding no-progress
  into revert-on-regression (a rut is not a regression — it warrants a rethink, not a version roll);
  deleting brand-new candidate skills on revert (destructive; the stuck→rethink path handles the
  re-author thrash without deletion).

## ADR-026 — The dashboard reads George's on-disk emissions directly; the model mirror imports the real schema types

- **Context:** The first cut (ADR-018) ran on stub data behind the `DashboardSources` /
  `GroundTruthView` interfaces, with `src/dashboard/model/` a hand-written mirror of the
  outcome-log shape. P2 landed the real append-only log (ADR-024) and the persisted label table
  (`src/adapter/label-table.ts`). The swap had to put the dashboard on real data while keeping it a
  pure reader and removing any chance of schema drift.
- **Decision:**
  1. **Real sources tail the file.** The real `LogSource`
     (`server/outcome-log-source.ts`) re-reads `<dataDir>/<worldId>/outcome-log.jsonl` on `fs.watch`
     change and emits records whose `seq` is beyond the last seen (monotonic `seq`, robust to a
     partial trailing line). The real `StatSampleSource` (`server/cost-sample-source.ts`) derives
     cumulative planner cost from `decision` records — the log carries no live vitals/inventory, a
     documented [P7] gap. The world directory is auto-discovered (newest under `data/runtime/`) or
     pinned with `DASHBOARD_WORLD_ID`. The swap is confined to `server/main.ts`.
  2. **Ground truth is the persisted label table's reverse view** (`openLabelTable().view`), the
     sanctioned privileged un-relabel for the human window (ADR-016 fork 4). A missing or corrupt
     table degrades to an empty view; the dashboard only resolves, never mints and never persists.
  3. **The model mirror imports the real types.** The schema was split out of the file-I/O module
     into `src/memory/outcome-log-types.ts` (pure types, no `node` runtime deps) so the browser
     bundle imports the exact contract; `src/dashboard/model/` reconciles by **re-exporting** those
     types, not re-declaring them. `revert` (P3) and `throughput` (P4) stay dashboard-forward until
     `src/learning/` and `src/optimizer/` emit them.
- **Rationale:** importing the contract makes drift impossible (STRUCTURE.md: reconcile the mirror to
  the real types, never the reverse); tailing a file keeps the reader decoupled from the live agent
  (no IPC, survives restarts, read-only); deriving cost from `decision` records keeps the sample lane
  honest without a live tap the file-reader cannot have.
- **Rejected:** re-declaring the payload types in the mirror (a parallel format that drifts — the
  exact failure the split prevents); importing `openOutcomeLog` to read the file (drags the writer
  and `node:fs` into the reader and into the browser program); a live socket to George (couples the
  reader to the agent process — the log file already is the contract).

- **Update (2026-11-21):** the unused stub cluster (`src/dashboard/sample/*` and `groundtruth/stub-groundtruth.ts`, zero importers) was deleted; `real-groundtruth` is the only `GroundTruthView` implementation.

## ADR-025 — Dashboard charts are hand-rolled inline SVG, no charting dependency

- **Context:** ARCHITECTURE §8a.2 asks the Stats panel for vitals trends, a deaths timeline,
  discovery-rate vs. ground truth, cumulative cost, and throughput per epoch — five small charts
  in one panel of a four-panel grid. The obvious move is a charting library (Recharts, Chart.js,
  visx); the dashboard is a self-contained package (ADR-018), so the dependency would be its own,
  but it would still be the largest thing in the bundle by far. (Recorded as ADR-020 on the
  dashboard branch; renumbered to ADR-025 on merge to keep numbers unique — ADR-020 is P1's pushed
  cost table.)
- **Decision:** Charts are **hand-rolled inline SVG React components** under
  `client/src/charts/` — one mark per file (`Sparkline`, `LineChart`, `ColumnChart`, `BarRow`,
  `EventTimeline`, `StatTile`) over pure `scale` / `hover` helpers and one shared tooltip. Colour is
  a small validated palette (four categorical slots stepped per light/dark surface, a fixed
  status pair) as CSS custom properties in `styles.css`, so charts theme with the app. Every
  plotted chart carries the hover layer (crosshair / per-mark tooltip), a legend for ≥2 series,
  and a table or visible values as the non-hover read. The Stats panel itself is split into one
  section per metric (`client/src/stats/`), composed by `StatsPanel.tsx`.
- **Rationale:** at this grain (≤ ~100 points, five forms) a library buys nothing the ~700 lines
  of primitives do not, and costs a 100–300 kB dependency, its own theming layer to fight, and a
  second opinion on marks. Inline SVG keeps the package lean, the marks exactly to spec (thin
  lines, capped columns, surface rings, recessive hairline grid), and the dual-view `DualId`
  renderable inside tooltips and tile labels — which a library's string-label API would not allow.
- **Revisit when:** a chart needs zoom/brush, >1k points, or a form the primitives do not cover
  (heatmap, scatter). Then add the library to the **dashboard's** `package.json`, never the root.
- **Rejected:** Recharts / Chart.js / visx now — weight and theming friction for five small
  charts; a canvas renderer — no DOM for the dual-view labels in tooltips; drawing charts in the
  Viewport panel's iframe — wrong panel, and it couples stats to the viewer being up.

## ADR-024 — The episodic outcome log schema: one envelope, a discriminated `kind` union, append-only JSONL

- **Context:** P2 had to give `src/memory/` the append-only episodic log the ratchet (P3), optimizer
  (P4), probe (P5), retrieval, and the dashboard (P7) all read. The dashboard branch already built a
  `model/` mirror of the shape ARCHITECTURE §8b described but nothing had written it. The schema had
  to be fixed now because it is a cross-module contract, not a private detail.
- **Decision:** `src/memory/outcome-log.ts` defines a common envelope `{ seq, tick, wallClock }` and
  a discriminated `kind` union — `decision`, `skill_run`, `lesson`, `discovery`, plus mirrored
  `died` / `respawned` (`revert` P3, `throughput` P4 slot in later as new kinds). Storage is
  append-only JSONL at `<dataDir>/<worldId>/outcome-log.jsonl`; `seq` is monotonic across restarts
  (read back on open), `flush()` only appends the un-flushed tail and never rewrites. `append<K>()`
  is type-checked per kind via a `PayloadOf<K>` map. Records are kept in memory for retrieval and the
  live tail — that is not the prompt; "never loaded wholesale into a prompt" holds because retrieval
  returns bounded top-K (ADR-006). Semantic lessons are a separate store (`lessons.ts`) folded into
  the small `memory.json` snapshot (bumped to version 2, version-1 files still load); the high-volume
  episodic stream stays out of that file.
- **Rationale:** One envelope + `kind` is the one shape every reader already assumes; JSONL append is
  crash-safe (a torn run loses at most the un-flushed tail) and needs no rewrite. Splitting the
  distilled snapshot (tags/mortality/lessons, flushed together) from the raw stream keeps each
  concern's lifecycle honest. The dashboard's `model/` types become a mirror reconciled to this
  (BACKLOG P7), never the source.
- **Rejected:** one growing JSON array (a rewrite per flush; not crash-safe); folding episodes into
  `memory.json` (mixes a high-volume append stream with a small snapshot); a per-kind file (loses the
  single ordered `seq` the ratchet and dashboard walk).

## ADR-023 — Planner model routing: Haiku by default, Sonnet on hard moments (not Opus)

- **Context:** ADR-008 said "Haiku/Sonnet by default, Opus only for hard moments." Building P2, the
  owner fixed the two live models: the default and the hard tier both read from env
  (`PLANNER_MODEL`, `PLANNER_HARD_MODEL`), and the owner chose **Sonnet**, not Opus, for the hard
  tier — Opus per hard-moment is not worth the multiple over Sonnet for goal/skill decisions with
  bounded context and prompt caching.
- **Decision:** Default `PLANNER_MODEL=claude-haiku-4-5-20251001`; hard
  `PLANNER_HARD_MODEL=claude-sonnet-5`. Both are read from env at composition (`src/index.ts`), never
  hard-coded in the planner. A HARD trigger — `consecutiveFailures ≥ 3` (repeated failure) —
  escalates the one call to the hard model (`src/planner/triggers.ts`, `planner.ts`). Everything else
  runs on the default. Cost is accounted per call from a model→rate table (`pricing.ts`).
- **Rationale:** Bounded context + caching make a Haiku-class model handle routine goal/skill picks
  well; Sonnet is the escalation for a genuine dead-end. Env-driven means the owner retunes the
  ladder without a code change. ADR-008's "Opus" wording is superseded by the owner's Sonnet choice
  and recorded here so the docs and the env agree.
- **Rejected:** Opus on hard moments (ADR-008's original letter) — several times Sonnet's cost for
  little gain on these decisions; a fixed model in code (the owner could not retune the ladder);
  escalating on a single failure (too twitchy — one failed navigate is normal).

## ADR-022 — The clean-room tool set is a code-level invariant with a test, not a prompt rule

- **Context:** ADR-009 made "no external-knowledge tools" the founding constraint and GOTCHAS
  demanded "a test in `src/planner/` must assert the tool list is exactly the skill-authoring set."
  P2 built the first real LLM client, so the invariant had to become enforced code.
- **Decision:** `src/planner/client.ts` is the ONLY importer of the Anthropic SDK and exports one
  closed, frozen set `SKILL_AUTHORING_TOOLS` = `use_skill` + `author_skill` — both custom tools with
  an `input_schema`, neither a server tool. `createPlannerClient` calls `assertCleanToolSet` at
  construction (defence in depth), and every planner call passes exactly this set. A guard
  `isExternalKnowledgeTool` rejects any tool whose name/type matches a web/fetch/code-execution/
  bash/editor/computer/memory/mcp/file/search/browser marker. `test/planner-tools.test.ts` asserts
  the static set is exactly those two names with no external tool, that the guard rejects each
  forbidden tool, AND that the tool list the planner actually sends on a real `decide()` call is
  exactly the skill-authoring set.
- **Rationale:** "A prompt-level rule is a request; an absent tool is a fact" (ADR-009). Making the
  set a frozen constant, asserting it at construction, and testing the real request means a future
  edit that adds a lookup tool fails the build, not the benchmark silently. A single lookup tool
  turns discovery into recall and invalidates every probe number (GOTCHAS).
- **Rejected:** a no-tools client with structured-output JSON (the ROADMAP's earlier "tool list is
  empty" wording) — GOTCHAS and the owner want skill authoring expressed as the model's action
  vocabulary, and an empty set can't express author-vs-select; trusting the system prompt to forbid
  lookups (unverifiable, and models leak priors under instruction, ADR-010).

## ADR-021 — Reflex layer shape: intents arbitrated by priority, invariants as a guard decorator, hazards earned by evidence

- **Context:** P1 had to turn ARCHITECTURE §2 layer 3 into code: rules that react in milliseconds,
  two hard invariants that nothing can loosen at runtime (ADR-007), and learning that stays honest
  (ADR-017). Three shapes were open: how rules act, where invariants bite, and what counts as
  evidence for a tag.
- **Decisions:**
  1. **Rules return intents; the layer acts.** A rule (`reflex/rules/*`, one per file) is a small
     state machine over events and the periodic scan returning `{ request, priority, holdMs }` or
     null. `reflex-layer.ts` takes the highest priority, dispatches it with `preempt: true`, and lets
     it keep the body for its hold unless a strictly higher intent arrives. Order: flee 40 >
     retreat 30 > engage 20 > avoid 10 — engage above avoid, because a threat close enough to
     engage is inside the avoid radius too (the reverse order made the agent only ever kite; found
     live).
  2. **Invariants are a frozen `GameAdapter` decorator** (`reflex/invariants/guard.ts`) plus the
     pushed cost table. The composition root hands the guarded adapter to everything above the
     body — reflex, the P0 walk, later skills and the planner — so no caller can issue a `break`
     underfoot or a `navigate` into a lethal voxel. The guard has no setter; the tag store it reads
     only grows.
  3. **Tags need evidence.** A `damaged` attributed to a block → `harmful-contact` (penalty). A
     `died` attributed to a block → `lethal-contact` (impassable) **only if that block already hurt
     the agent on an earlier tick**; otherwise it is harmful. An unattributed hit teaches nothing.
     The body attributes contact to the solid voxel it is inside of first, else the voxel at its
     feet.
  4. **Mortality is a learner in memory** (`memory/mortality.ts`): mean depletion per stat across
     deaths, no anchor before two deaths, confidence discounted by thin evidence. Only
     `flee-low-vital` consults it, and only above a confidence param.
- **Rationale:** Intents keep rules pure and testable and put the one "who wins" decision in one
  place. A decorator makes the invariants structural (a caller cannot bypass what it never
  received) without touching the body. The evidence rule exists because the first live run tagged a
  vine lethal and a tropical fish a threat — a mis-attribution (see ADR-020's off-by-one) that
  showed how cheaply a one-shot death poisons memory: the ground under the agent's feet must never
  become impassable by accident.
- **Rejected:** rules calling `act()` directly (two rules fighting over the body every scan);
  enforcing invariants inside `src/mc/` (would need to name what "underfoot" means per game, and
  the planner would not see the refusal as an ordinary `ActionResult`); tagging lethal on any
  block-attributed death (poisons memory on the first mis-attribution).

## ADR-020 — Learned hazards reach the pathfinder through a pushed cost table; the pathfinder's built-in instincts are cleared

- **Context:** ADR-005 said "learned hazard blocks are pushed into the movement-cost table" and
  ARCHITECTURE promised "first lava death is its last". The seam had to cross the clean-room
  boundary: memory holds `block_142: lethal-contact`; `mineflayer-pathfinder` wants a registry id
  in `Movements.blocksToAvoid`. And `Movements` ships with fire, cobweb, and lava in that set by
  default — a hand-coded Minecraft instinct the P0 body inherited silently, which would have made
  the first lava death never happen and the benchmark quietly dishonest.
- **Decision:** A new push face on the contract, `GameAdapter.setNavigationCosts(NavigationCosts)`
  (`src/adapter/navigation.ts`): opaque `impassable[]` and `penalties[{type, cost}]`, plain JSON.
  The reflex layer derives it from the tag store (`reflex/invariants/lethal-contact.ts`) and pushes
  it on start, on every new hazard tag, and on every param change. `src/mc/actions/navigation.ts`
  resolves the ids through the label table's reverse view (the body minted them, so it may read
  them back) into `blocksToAvoid` (impassable) and an `exclusionAreasStep` penalty map, and installs
  the same `Movements` on `mineflayer-pvp` (which otherwise swaps in its own defaults on every
  `attack`). `blocksToAvoid` is **cleared** at construction; the instinct list in `src/mc/README.md`
  stays empty. Contract version stays 1 (additive).
- **Rationale:** Push, not per-request: a skill or planner that forgets to pass an avoid list
  must still be protected, and the table changes rarely (on a new tag) while routes are computed
  constantly. The body resolving opaque→real is the same privilege it already has as the minter; no
  agent layer ever sees the key. Clearing the plugin's defaults is what makes the lava death — and
  the tag that follows — a measurement instead of a given. Verified live: the first lava contact
  produced `harmful-contact`, the death `lethal-contact`, and the table was applied to the
  pathfinder within the same tick.
- **Rejected:** an `avoid` field on each `navigate` request (protection depends on every caller
  remembering); minting every registry block name up front so the body could map by name (fills
  the label table with a thousand unseen ids and breaks "entries = what was seen"); leaving the
  plugin's default avoid set in place and listing it as an instinct (three entries on a list that
  should be empty, and no first lava death to learn from).

## ADR-019 — The rig is Minecraft 1.21.4, pinned by the viewer's ceiling; 1.21.1 is the fallback

- **Context:** GOTCHAS proposed 1.21.4 "pending P0 verification". P0 had to fix one version for
  the label table (a version change changes block/entity registries, which the table persists) and
  for the four Minecraft packages to agree on. Mineflayer 4.39 itself goes to 1.21.11; the plugins
  (pathfinder 2.4.5, pvp 1.3.2, hawkeye 1.3.9) are version-agnostic over `minecraft-data`; the
  binding constraint turned out to be **`prismarine-viewer` 1.33.0, whose supported-versions list
  ends at exactly `1.21.4`** (`viewer/lib/version.js`). A newer server would connect but the
  viewer would render with the wrong block models — silently, which is worse than failing.
- **Decision:** `MC_VERSION=1.21.4`, passed to Mineflayer explicitly, never auto-detected (GOTCHAS).
  **Fallback: 1.21.1** (also on the viewer's list and a long-lived release) if a 1.21.4 server
  cannot be run. Do not raise `prismarine-viewer` past 1.33.0 without re-checking its list; do not
  raise the server past 1.21.4 without raising the viewer. The dependency versions already pinned
  in `package.json` support 1.21.4 without bumps. Java 21 is required server-side. George logs in
  as `MC_USERNAME=George` with offline auth on a LAN server.
- **Rationale:** the viewer is the one human window into the rig (P0 "done when: the viewer shows
  it"); a version it cannot render defeats the phase. Everything else supports 1.21.4, so the
  viewer's ceiling costs nothing.
- **Rejected:** 1.21.11 (latest Mineflayer) — outside the viewer's list; auto-detecting the
  version — `minecraft-data` falls back silently and the relabeling table would persist wrong ids;
  1.20.x — no reason to go older than the viewer allows, and `damage_event` (1.20.2+) gives the
  `damaged` event its attributed cause for free.

## ADR-018 — Dashboard stack: React + Vite + zustand SPA over a thin read-only express reader, localhost target

- **Context:** ROADMAP P7 and ARCHITECTURE §8 fixed what the dashboard shows (four panels, the
  dual opaque-vs-ground-truth view, a pure reader of the outcome log) but left the framework as a
  build-phase decision (BACKLOG "[P7] Dashboard framework choice"), suggesting a light vanilla
  SPA + SSE and "a component framework only if the four panels grow interactive." The first cut is
  now built (`src/dashboard/`).
- **Decision:**
  1. **Client:** React 19 + Vite + zustand, one store, one file per panel, the ground-truth join as
     its own components (`DualId` / `DualText`). Built to `dist/dashboard-client`.
  2. **Server:** a thin **read-only** express 5 app (`src/dashboard/server/`) serving the built
     client and, same-origin under a configurable base (default `/api`): `GET /config`, `GET /log`
     (JSON snapshot), `GET /groundtruth` (the legend), and `GET /stream` (SSE — replays log records
     after `Last-Event-ID`, then carries live records and the `stat_sample` lane). One origin, one
     process, no CORS.
  3. **Reader data-model:** `src/dashboard/model/` mirrors the documented outcome-log envelope +
     `kind` union (§8b) as TypeScript. It is the dashboard's contract mirror, reconciled to
     `src/memory/`'s schema when that lands — the dashboard never defines a second format. Panels
     were originally fed by `src/dashboard/sample/` (stub records + a stub `GroundTruthView`);
     that stub cluster was deleted once ADR-026 wired real sources (see the note below).
  4. **Deployment target: localhost, no auth** — the machine George runs on, where the outcome
     log / ratchet / probe files live; the same "local only, no auth" posture as the viewer (§9).
     Read-only is still enforced in code because it is cheap and keeps the door open: non-GET/HEAD
     is 405, no body parsing, static serving locked to the built client directory (no traversal,
     no dotfiles, no listing), errors never leak a stack, path, or env. Bind host/port, the viewport
     URL, the API base, and the client dir are env-configured with localhost defaults.
  5. **TypeScript stays pinned to 5.x.** The React/Vite toolchain versions are chosen to work with
     TS 5.9; the client has its own `tsconfig.json` (DOM lib, `react-jsx`, `Bundler` resolution)
     and is excluded from the root `tsc`; `npm run typecheck` runs both.
- **Rationale:** The four panels are live and interactive from day one (a streaming log with kind
  filters, a live vitals lane, per-id tooltips) — exactly the trigger BACKLOG named for preferring
  a component framework. React + Vite + zustand is the owner's house stack across their other web
  apps, so there is nothing new to learn or maintain. Express is already in the tree transitively
  via `prismarine-viewer`; taking it as a direct dependency (v5) is cheaper than a second HTTP
  stack and keeps the reader thin. A single same-origin app is the simplest thing to run locally.
- **Open question (deferred, not designed):** public deployment. George runs on the owner's PC and
  the owner does not want an inbound tunnel, so a future public option would be **push-to-hosted**
  — George pushes its emissions to a hosted store that a public dashboard reads — not inbound to
  the PC. Recorded in BACKLOG; nothing here presumes it.
- **Rejected:** a plain vanilla SPA + SSE (the earlier suggestion) — fewer dependencies, but the
  panels are interactive now and it would diverge from the owner's stack; reusing
  `prismarine-viewer`'s nested express — a transitive copy is not a dependency, and the dashboard
  must not couple to `watch/`'s internals; WebSocket/socket.io — bidirectional is the wrong shape
  for a reader, SSE reconnects and resumes for free.

## ADR-020 — Dashboard charts are hand-rolled inline SVG, no charting dependency

- **Context:** ARCHITECTURE §8a.2 asks the Stats panel for vitals trends, a deaths timeline,
  discovery-rate vs. ground truth, cumulative cost, and throughput per epoch — five small charts
  in one panel of a four-panel grid. The obvious move is a charting library (Recharts, Chart.js,
  visx); the dashboard is a self-contained package (ADR-018), so the dependency would be its own,
  but it would still be the largest thing in the bundle by far.
- **Decision:** Charts are **hand-rolled inline SVG React components** under
  `client/src/charts/` — one mark per file (`Sparkline`, `LineChart`, `ColumnChart`, `BarRow`,
  `EventTimeline`, `StatTile`) over pure `scale` / `hover` helpers and one shared tooltip. Colour is
  a small validated palette (four categorical slots stepped per light/dark surface, a fixed
  status pair) as CSS custom properties in `styles.css`, so charts theme with the app. Every
  plotted chart carries the hover layer (crosshair / per-mark tooltip), a legend for ≥2 series,
  and a table or visible values as the non-hover read. The Stats panel itself is split into one
  section per metric (`client/src/stats/`), composed by `StatsPanel.tsx`.
- **Rationale:** at this grain (≤ ~100 points, five forms) a library buys nothing the ~700 lines
  of primitives do not, and costs a 100–300 kB dependency, its own theming layer to fight, and a
  second opinion on marks. Inline SVG keeps the package lean, the marks exactly to spec (thin
  lines, capped columns, surface rings, recessive hairline grid), and the dual-view `DualId`
  renderable inside tooltips and tile labels — which a library's string-label API would not allow.
- **Revisit when:** a chart needs zoom/brush, >1k points, or a form the primitives do not cover
  (heatmap, scatter). Then add the library to the **dashboard's** `package.json`, never the root.
- **Rejected:** Recharts / Chart.js / visx now — weight and theming friction for five small
  charts; a canvas renderer — no DOM for the dual-view labels in tooltips; drawing charts in the
  Viewport panel's iframe — wrong panel, and it couples stats to the viewer being up.

## ADR-018 — Dashboard framework: React + Vite + zustand SPA over a thin read-only express reader, as a self-contained package

- **Context:** ROADMAP P7 and ARCHITECTURE §8 name the observability dashboard — four panels
  (Viewport, Stats, Decisions, Logs) over what George already emits, with the dual
  opaque-vs-ground-truth view. `docs/BACKLOG.md` left the framework "deferred, a build-phase
  decision," suggesting a light static SPA + SSE reusing the express/socket.io that
  `prismarine-viewer` already pulls in. Building the first cut forced the choice, and also forced a
  packaging choice: the first attempt bolted the browser toolchain (React/Vite/zustand/express) into
  the **agent's root `package.json`**, which bloats the headless agent's install and made two
  sessions collide on one manifest.
- **Decision:**
  1. **Framework = React 19 + Vite + zustand SPA**, served by a **thin read-only express reader**
     that exposes a JSON snapshot (`GET /api/{config,log,groundtruth}`) plus an SSE live lane
     (`GET /api/stream`) over the outcome log and the `stat_sample` lane. GET/HEAD only (405 on
     anything else), no request body ever parsed, no directory traversal, no auth.
  2. **Self-contained as its own package** (`src/dashboard/package.json`, its own `npm install` /
     `node_modules`). The root `golem` `package.json` carries **zero** dashboard/UI dependencies and
     no dashboard scripts — the headless agent installs none of React/Vite/zustand/express. The
     dashboard runs via its own scripts (`dev`, `build`, `start`). Chosen over an npm workspace
     because the root has heavy agent-only deps (mineflayer, prismarine-viewer) and the whole point
     is to decouple the two install graphs; a workspace would re-entangle them for the sake of a
     shared install the two halves do not otherwise need.
  3. **Deployment target is localhost-first** — George runs on the owner's PC and the dashboard
     binds loopback (`127.0.0.1:3008`) with no auth, inheriting the same "local only" posture as the
     viewer (ADR-016 / BACKLOG viewer-auth note). The viewport panel embeds the `src/watch/`
     prismarine-viewer at `:3007`.
  4. **TypeScript stays pinned to 5.x** for the dashboard as for the agent — the toolchain must not
     let an install pull TS 7.x.
- **Rationale:** React + Vite + zustand is the owner's house stack across their other web apps, so
  the dashboard is maintainable with no new context; the four panels are live/interactive (SSE
  updates, the dual-view toggle, per-panel state) from day one, which the light option would have to
  grow into anyway. The self-contained package keeps the agent's runtime install lean and lets the
  dashboard evolve on its own toolchain without touching the agent manifest. The dashboard remains a
  pure reader (ARCHITECTURE §8b, STRUCTURE debt note): it invents no record format and reaches into
  no live agent state.
- **Open question (deferred):** **public deployment.** George runs on the owner's PC and the owner
  does **not** want an inbound tunnel or exposed port. A future "watch from anywhere" option is a
  **push-to-hosted** model (the reader pushes snapshots/events outward to a hosted surface), never an
  inbound hole into the home machine. Design deferred to a later phase; not settled here.
- **Rejected:** a light **vanilla SPA + SSE** with no component framework (BACKLOG's original
  suggestion) — fine for a static log tail, but the panels are interactive and the owner already
  runs React+Vite elsewhere, so it would trade familiarity and headroom for a marginally smaller
  bundle; bolting the UI deps into the **root manifest** (the first cut) — bloats the headless
  agent's install and collides sessions on one file, the very problem this ADR fixes; an **npm
  workspace** sharing one root install — re-entangles the agent and UI install graphs that this
  decision exists to separate.

## ADR-017 — Mortality is discovered, not declared — no life stat is given

- **Context:** ADR-016 fork 6 kept one thing on the "given" side of the framing/answers boundary:
  which `stat_N` is `life` (marked with a `life: true` flag on the stat declaration). The argument
  was that survival is motivation, and a player reads their health bar off the screen in the first
  minute. On review that argument does not hold: a real first-time player is **not** told which bar
  is fatal — they learn it by taking damage and dying. Handing the agent a `life` flag hands it an
  answer the benchmark should be measuring.
- **Decision:** Remove the notion of a pre-declared life stat entirely. `StatDeclaration` carries
  only opaque `id`, `min`, `max` — no field names or implies which stat ends the body. The agent
  **discovers mortality by dying**: it correlates, from its `died` / `respawned` events (the `died`
  event carries `statsAtDeath`), which `stat_N` depleting predicts death, and stores that as a
  learned lesson (`src/memory/`) fed to the reflex/optimizer. Damage remains perceivable from day
  one via the `damaged` event (see the reflex reframe in ADR-015 and `src/reflex/README.md`), so the
  agent is not blind to harm before it learns what is fatal — it just does not know which vital is
  the fatal one until it has died a few times.
- **Rationale:** It keeps the probe honest — "does the game teach the player what will kill them, and
  how fast do they learn it?" is exactly the naive-player QA signal the project exists to produce
  (ADR-014). It is consistent with discoverability as the measured output (ADR-014) and with the
  framing-vs-answers boundary (ADR-012): controls, the objective, and generic damage-reaction stay on
  the fair "framing" side; "which stat is life" moves to the "answers" side, discovered in-game, not
  given. It transfers to EvilEye unchanged, where no stat is labelled anyway. Accepted cost: more
  deaths in early runs before the anchor is learned — itself a measurement, not a defect.
- **Rejected:** keeping the `life: true` flag (what ADR-016 fork 6 had) — hands the agent the one
  answer the survival probe should measure and removes a discovery the benchmark exists to observe;
  telling the agent "avoid the stat that goes down when you take damage" out-of-band — an out-of-band
  mechanic hint, forbidden by ADR-012. See ADR-012 (boundary), ADR-014 (discoverability), ADR-016
  (fork 6, now amended).

## ADR-016 — The adapter contract: shape, relabeling scheme, and the privileged channel

- **Context:** ADR-010/011/012 name the adapter as the clean-room boundary and the EvilEye
  transfer spec. The types now exist (`src/adapter/`, see `docs/ADAPTER.md`); six forks had to be
  settled to write them.
- **Decisions:**
  1. **Opaque ids are minted on first sight from a seeded shuffle**, keyed by `(kind, canonical
key)`, persisted append-only per world. Rejected: a dense first-seen counter (leaks
     commonality — `block_1` would be the ground you spawn on); pre-shuffling a full type registry
     up front (needs a registry EvilEye cannot supply; the shuffle gives the same non-leak without
     it).
  2. **Observation is pull + push.** `observe()` returns a bounded snapshot on demand; `subscribe()`
     pushes transitions for the reflex layer. Bound: axis-aligned local volume, exposed-face
     blocks only, nearest-first caps, truncation flags echoed back. Rejected: push-only (the
     planner would have to keep state — violates "the world is its own memory"); pull-only (a
     damage event polled at planner cadence is far too slow for reflexes); a sphere (no cheaper,
     harder to chunk on the engine side).
  3. **Teaching content is structured, text is capability-gated.** `milestone` / `pattern` /
     `structure` / `demonstration` / `hint` over opaque refs; free text only under
     `teaching.text`, off on the calibration rig, on for EvilEye. Rejected: always passing
     relabeled text (recognisable phrasing leaks priors on Minecraft); never passing text (kills
     the ability to test text hints on a game that has no priors).
  4. **The ground-truth channel is a separate interface, isolated three ways** — unreachable from
     `GameAdapter`, excluded from the agent-facing barrel, and a lint error in the agent layers.
     Implementations return `{ agent, groundTruth }` and the composition root splits them. Rejected:
     a `resolve()` method on the adapter behind a "probe only" comment (a convention, not a
     structure); a separate process for probe/watch (correct but heavy for what is an import rule).
  5. **Action granularity is one level above raw input**, with `navigate` as a single
     deterministic call and `move` as the raw-controls escape hatch; results are observed effects
     with a fixed failure vocabulary. Rejected: raw-input-only (the LLM would steer, ADR-005);
     task-level actions like "gather N of X" (that is a skill — it belongs in `data/skills/`, not
     the contract).
  6. **Capabilities are a data declaration** (`actions[]`, `events[]`, limits, stats as opaque
     `stat_N` with bounds only, `teaching`, `respawn`, `tickRate`) queried at runtime. Rejected:
     per-game interface variants (`MinecraftAdapter extends GameAdapter`) — the layers above would
     branch on the game, which is the leak the contract exists to prevent.
- **Amended by ADR-017:** fork 6 originally marked one stat with a `life: true` flag ("also given,
  deliberately: which stat is life"). That flag was **removed** by owner ruling — mortality is
  discovered, not declared. Stats are now fully opaque; nothing in the declaration says which one is
  fatal. Everything about stats, including which is life, is learned. See ADR-017.
- **Rationale:** each choice keeps the surface implementable by an in-engine harness over a socket
  (plain JSON data, no Mineflayer-only assumption) while making the leak paths fail at lint time.

## ADR-015 — Goals are generated, not given — an intrinsic drive stack

- **Context:** A clean room has no quest list and no scripted objectives (that would be external
  game knowledge, ADR-009/ADR-010). Something still has to make the agent want to do anything, or it
  stands still and discovers nothing.
- **Decision:** Goals come bottom-up from a drive stack: (a) a hardcoded low-level survival appetite
  stated **generically** — avoid the `died` outcome and avoid negative state changes (react to
  `damaged` events and death), **not** "keep the health stat up," because the agent is not told which
  stat is life (ADR-017); "keep `stat_X` up" is a **learned refinement** the agent adds once it has
  discovered, by dying, which vital predicts death. The appetite is a motivation to not-die, never a
  labelled "hunger" or "health"; (b) a curiosity/novelty drive — intrinsic utility for encountering
  new entities, items, or
  state-transitions, which is what makes it explore at all; (c) an LLM-authored capability-expansion
  curriculum — the planner proposes the next goal that is novel-but-achievable given current
  inventory and skills (Voyager-style self-curriculum); (d) an optional owner objective at the top
  ("survive and expand capabilities"; for EvilEye, "make progress").
- **Efficiency / anti-toil drive (a shape of the utility, not a hardcoded goal).** The utility
  rewards **progress-per-effort** (throughput over time), not task completion, so **automation is an
  emergent behaviour rather than a named goal**: hand-gathering the 500th unit scores far worse than
  building a mechanism that produces it passively, driving the agent to "set it up once, harvest
  forever." Three forces produce it: (a) efficiency in the metric — outcomes per unit time/effort;
  (b) novelty decay — the 500th identical action yields zero curiosity reward, so grinding collapses
  and the agent is pushed toward novel actions, including "make this happen without me"; (c)
  resource bottlenecks — ambitious self-curriculum goals outstrip manual labour, and automation is
  the solution to "my ambitions outstrip my hands." The drive to automate is game-agnostic and
  transfers to EvilEye; the mechanics of automation must still be **discovered** (see `docs/GOTCHAS.md`).
- **Guardrail:** the target is progress-per-effort, **not effort-minimization** — a pure
  effort-minimiser degenerates to idleness (do nothing = zero effort). Curiosity and the owner
  objective keep it driven; efficiency only shapes _how_ it pursues goals. Frame the utility as
  maximise (progress × novelty) ÷ (time × effort).
- **Rationale:** It doesn't receive goals, it grows them — and the ceiling of that growth is the
  report. Bottom-up drives transfer to EvilEye unchanged; a quest list would not.
- **Rejected:** an external quest list / scripted goals — no transfer to EvilEye, and it defeats the
  clean room. Hardcoding "build farms" as a goal — that is a mechanic, not a drive; it wouldn't
  transfer and would hand the agent an answer the probe should measure.

## ADR-014 — Discoverability is the measured output; a plateau is a signal, not a failure

- **Context:** The project exists to measure how far and how fast a naive agent uncovers a game's
  real mechanics. What counts as "success" of a run has to be defined, or a stuck agent looks like a
  broken one.
- **Decision:** `src/probe/` measures discovery rate and depth against known ground truth
  (Minecraft). When the agent cannot discover a mechanic — e.g. a multi-block ritual structure
  (Nether portal, iron golem, wither) — that plateau **is the finding**: "undiscoverable from
  in-game information alone."
- **Rationale:** The plateau is exactly the QA signal the project produces. On EvilEye the same
  plateau names a mechanic a real first-time player cannot find on their own.
- **Rejected:** treating "didn't build the wither" as the agent being dumb — that discards the
  measurement the probe exists to make.

## ADR-013 — The fix for a discoverability gap is in-game teaching, and the agent tests whether it works

- **Context:** Given a plateau (ADR-014), how is a gap closed without contaminating the benchmark?
  Minecraft's cryptic mechanics were never found by blind play — the Nether portal, wither, and iron
  golem were disclosed by the devs (dev blogs, snapshot changelogs, Minecon), pulled from game files
  by dataminers, and propagated by the wiki/community; Mojang later added the recipe book and
  advancements (≈1.12) specifically to teach in-game what previously required the wiki. EvilEye has
  no community, wiki, or dev firehose, so anything not teachable in-game is invisible to a fresh
  player.
- **Decision:** A gap is closed by adding an **in-game affordance** the agent perceives through the
  adapter like any player — an advancement/achievement nudge, a demonstrated example structure, a
  hint, an NPC that shows it — never by external docs or out-of-band hints. Whether the agent then
  discovers the mechanic tests whether the teaching actually communicates. Test loop: plateau → add
  in-game affordance → re-run → did discovery happen?
- **Rationale:** The recipe-book/advancements retrofit is the template: teach inside the game what
  otherwise needs the wiki. This is the one sanctioned channel for mechanics (ADR-012).
- **Rejected:** fixing gaps with external documentation or whispered hints — converts a measurement
  into a given and destroys the benchmark.

## ADR-012 — Framing vs. answers — the contamination boundary for what we may tell the agent

- **Context:** Some things must be told to the agent for it to act at all; others would hand it the
  answers the probe is supposed to measure. The line between the two has to be explicit.
- **Decision:** **Fair to tell it** (a real player gets these too): the action vocabulary / controls
  (interface knowledge, not game knowledge — the agent needs its action space defined to act at all);
  the objective/directive (what to want, not how); low-level survival appetites (motivation, not
  method). **Not allowed:** mechanics, recipes, structure patterns, or any answer delivered
  out-of-band — that converts a measurement into a given and destroys the benchmark. In-game
  teaching (ADR-013) is the sanctioned channel for mechanics: it arrives through the adapter as
  perceived game content, exactly where a real player would learn it.
- **Rationale:** One-line rule: tell it the controls and the goal; never tell it the mechanics —
  teach those inside the game.
- **Rejected:** out-of-band recipe/mechanic hints — the fastest way to inflate the calibration score
  and invalidate the EvilEye report.

## ADR-011 — Game-agnostic adapter contract so the same agent retargets to EvilEye

- **Context:** golem exists to become a naive-player QA probe for the owner's UE 5.8 game EvilEye.
  Minecraft is the calibration rig, not the product.
- **Decision:** Everything above `src/adapter/` (planner, skills, reflex, optimizer, memory,
  learning) is written against a game-agnostic observation/action contract. `src/mc/` is one
  implementation of it; an EvilEye in-engine harness will be another. Authored skills target the
  adapter API, so the skill library and lessons transfer too.
- **Rationale:** The whole point is transfer. A Minecraft-specific bot would have to be rewritten,
  and its measured discovery rate would say nothing about the EvilEye run.
- **Rejected:** a Minecraft-specific bot (Mineflayer types leaking into every layer) — fastest to
  write, zero transfer value.

## ADR-010 — Abstraction / relabeling adapter to neutralise pretrained priors

- **Context:** The base model already knows Minecraft (creepers explode, diamonds are under y=16).
  A benchmark on a game the model knows measures recall, not discovery.
- **Decision:** The adapter strips every identifying label before the agent sees the world.
  Entities, blocks, items, chat, death messages, biomes, and recipes become opaque IDs
  (`entity_7`, `block_142`, `item_289`) from a persisted random permutation. The agent must learn
  "entity_7 rushes and explodes" from observation alone. Only `src/probe/` and `src/watch/` may
  un-relabel.
- **Rationale:** Priors have nothing to grab, so Minecraft becomes an honest benchmark. It is also
  exactly the interface EvilEye will present, where every entity is opaque by nature.
- **Rejected:** a "reason only from what you observe" prompt instruction — unverifiable, and models
  demonstrably leak priors under such instructions; also gives a different interface than EvilEye.

## ADR-009 — Clean room: no external-knowledge tools, by construction

- **Context:** An agent that can search the web or read decompiled game code will "discover" the
  game by lookup, which defeats the QA purpose and cannot transfer to an unreleased game.
- **Decision:** The planner's LLM client is constructed with no tools other than skill authoring.
  No web search, fetch, filesystem, shell, or decompiler exists in the process. Inputs are the
  adapter and the agent's own memory stores only. Documented as a hard invariant in
  `docs/GOTCHAS.md`; enforced by simply not providing the tools.
- **Rationale:** A prompt-level rule is a request; an absent tool is a fact.
- **Rejected:** letting it consult a wiki or decompile Minecraft — defeats the purpose, does not
  transfer, and would inflate the calibration score.

## ADR-008 — Planner on Haiku/Sonnet by default, Opus only for hard moments

- **Context:** Cost must stay flat over a long lifetime; most decisions are "pick the next goal,
  pick a skill".
- **Decision:** Route planner calls to Haiku or Sonnet. Opus is reachable only through an explicit
  trigger (repeated failure across N attempts, death-spiral rethink, long-horizon planning).
- **Rationale:** With bounded context and prompt caching, a Sonnet-class model handles routine
  decisions well; Opus per decision would multiply the hourly cost for little gain.
- **Rejected:** Opus everywhere — simpler, several times the cost. Local models — possible later;
  deferred to `docs/BACKLOG.md`.

## ADR-007 — Reflex code immutable at runtime; params tunable

- **Context:** The agent mutates itself. Some mutations must not be possible, or a bad LLM edit
  could delete the rule that keeps it out of lava.
- **Decision:** The reflex layer is split into **invariants** (fixed, tested, version-controlled
  code — never live-mutated; the planner may only propose a diff for human review) and **params**
  (a typed schema of numbers the optimizer and the ratchet may set through the candidate slot).
  Hazard identity is **learned** (a tag in memory), so the invariants stay game-agnostic.
- **Rationale:** Qualitative safety is a code-review concern; quantitative tuning is a search
  problem. Separating them lets the optimizer run unattended with a bounded blast radius.
- **Rejected:** letting the planner rewrite reflex rules freely (a single bad edit kills the run and
  the ratchet cannot detect a missing rule until it dies); freezing params too (no self-improvement).

## ADR-006 — Bounded, externalised memory instead of a growing context

- **Context:** The obvious agent loop appends every observation and decision to one conversation.
  Token cost per call then grows linearly, lifetime cost quadratically.
- **Decision:** Every planner call assembles a fresh prompt to a fixed budget: cached system prompt
  - skill signatures, fresh world snapshot, current goal + last N failures, top-K retrieved skills
    and lessons. Memory lives outside the prompt in three layers — procedural (skills/params),
    episodic (append-only log), semantic (distilled lessons) — and is queried, never loaded.
- **Rationale:** Constant per-call cost; lifetime cost = decisions × flat cost. The live world is
  re-queried instead of remembered, so spatial state never goes stale.
- **Rejected:** growing chat with periodic summarisation — still grows between compactions and
  loses the "world is its own memory" property.

## ADR-005 — Deterministic A\* pathfinding, never LLM route planning

- **Context:** Navigation is the most frequent action and must be reliable and fast.
- **Decision:** `adapter.goto(target)` is a deterministic call into `mineflayer-pathfinder` (A\*)
  inside `src/mc/`. Learned hazard blocks are pushed into the movement-cost table. The LLM only
  names destinations.
- **Rationale:** Route planning is a solved problem; doing it with tokens is slow, expensive, and
  worse. This alone removes the majority of would-be LLM calls.
- **Rejected:** LLM step-by-step movement (per-tick calls, the exact cost bomb ADR-006 avoids);
  vision-based navigation (5–20× the cost, slower, and unnecessary with structured state).

## ADR-004 — Skill library + external memory instead of model-weight fine-tuning

- **Context:** "Self-improving" could mean updating weights or updating what the fixed model has to
  work with.
- **Decision:** Learning is stored as code (skills), numbers (params), and text (lessons), all
  outside the model. The model is a fixed, off-the-shelf API model.
- **Rationale:** Free to store, instant to apply, inspectable and revertible by the ratchet, and it
  makes the skill library the thing that drives decisions-per-hour down over time. Fine-tuning is
  slow, expensive, opaque, and would need a training pipeline the project does not have.
- **Rejected:** RL / fine-tuning on outcome data — kept as a research track in `docs/BACKLOG.md`.

## ADR-003 — Respawn is the reset; no sandbox or simulator

- **Context:** A self-mutating agent needs a safe place to try things.
- **Decision:** Run mutations for real in a non-hardcore world. Death = respawn = a free, reversible
  reset. The **ratchet** (last-good/candidate versions, revert-on-regression, death-spiral guard)
  lives in the Node process and on disk, outside the avatar, so the body resets and the lessons
  survive.
- **Rationale:** A sandbox duplicates what respawn already provides, would be odd to watch, and
  would have to be kept in sync with the real world. Learning in the open is also the point of the
  EvilEye QA run — a naive player dies and retries too.
- **Rejected:** a separate headless simulator per candidate (double infrastructure, drift, nothing
  to watch); hardcore mode (death would be terminal, so no cheap resets).

## ADR-002 — Minecraft Java Edition via Mineflayer for the calibration rig

- **Context:** Need a game with known ground truth, a headless structured-state client, and
  deterministic movement/combat libraries.
- **Decision:** Java Edition, one Mineflayer-supported version pinned per world (see
  `docs/GOTCHAS.md`), with `mineflayer-pathfinder`, `mineflayer-pvp`, `minecrafthawkeye`, and
  `prismarine-viewer`.
- **Rationale:** Mineflayer exposes the entire world as data — no screenshots, no vision cost — and
  its ecosystem covers navigation, combat, aiming, and viewing. Everything a human learns about
  Minecraft is documented, so the probe's discoveries can be scored.
- **Rejected:** Bedrock Edition — far weaker headless tooling, much harder to bot; deferred to
  `docs/BACKLOG.md`. A vision loop on a real client — expensive, slow, and unnecessary.

## ADR-001 — The LLM is the rare brain; everything else is deterministic code

- **Context:** The project must run unattended for long periods at low, flat cost.
- **Decision:** Four layers — LLM planner (rare, event-driven), skill library (executed code),
  reflex (deterministic, ms latency, tunable params), optimizer (no LLM). The LLM decides goals and
  writes skills; it never runs per tick, never steers, never fights.
- **Rationale:** Cost tracks decisions, not play time. Latency-critical behaviour (dodging,
  fleeing) is physically impossible at LLM speed anyway.
- **Rejected:** LLM-in-the-loop per tick (cost and latency both fail); pure scripted bot (no
  learning, no transfer).
