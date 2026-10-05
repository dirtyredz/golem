# ARCHITECTURE — how golem works

golem is a headless, autonomous game-playing agent driven by an LLM that is called **rarely** and
that **knows nothing about the game**. Navigation, combat, and world-state are deterministic code;
the LLM decides goals and writes skills against an opaque, label-stripped world. It learns live, in
the open world, using respawn as its reset. A human can watch through a browser tab at any time
without affecting the agent.

Minecraft (Java Edition, via Mineflayer) is the **calibration rig**: its ground truth is known, so
the rate and accuracy with which the agent discovers reality can be measured. The **target** is the
owner's unreleased UE 5.8 voxel game EvilEye, where the same agent runs as a naive-player QA probe
and reports where the game is lacking.

## 1. Clean-room learning and the game-agnostic adapter

Two hard constraints define the project. Both are enforced **by construction**, not by prompt.

### 1a. Clean-room tool boundary

The planner's LLM client is built with exactly one capability: authoring skills against the
adapter API. It has **no** web search, no fetch, no filesystem access, no shell, no decompiler, no
wiki. Its only inputs are (1) the live game state through the adapter and (2) its own memory
stores. There is nothing to "research"; the tools do not exist in the process. This is a
code-level invariant in `src/planner/` (see `docs/GOTCHAS.md`).

#### Import-time vs runtime boundary (2026-09-22 structural review)

**Context for the next reader (so the two review claims below don't look contradictory):** the
Claude abstraction lens rated the core runtime SOUND, having verified that no Minecraft vocabulary
reaches planner/skills/reflex/memory/learning/optimizer and that the privileged-import ban is
enforced via `.oxlintrc.json`. Codex disagreed, and was right: those import-level checks are true
but insufficient — the boundary is held at **import time** and broken at **runtime** (an authored
skill imports cleanly against the static check, then at runtime holds the real adapter and runs
unsandboxed code with it). Both findings are correct simultaneously; static import hygiene is real
and necessary, it just doesn't close the runtime capability leak these three P0s describe.

### 1b. Abstraction / relabeling adapter (`src/adapter/`)

The base model already knows Minecraft. That knowledge cannot be erased from the weights, so the
agent must never see anything its priors can grab. The adapter presents the world entirely in
**opaque IDs**:

```
   Mineflayer says:            the agent sees:
   entity "creeper"      ──▶   entity_7      (moves, rushes, explodes when close — learned)
   block  "lava"         ──▶   block_142     (contact = damage → hazard tag — learned)
   item   "diamond"      ──▶   item_289      (dropped by block_301 when dug with item_44 — learned)
   chat / death message  ──▶   stripped or relabeled; no free text reaches the planner
   recipe book           ──▶   only what a first-time human player would see on screen, relabeled
```

- The relabeling table is a random permutation persisted per world in `data/runtime/`. It is stable
  across sessions and deaths (so lessons keep meaning) but carries no ordering or naming hint.
- Every string channel is filtered: entity/block/item names, display names, chat, death messages,
  advancement toasts, sounds, biome names, enchantment names. Numbers that a human player sees
  (health, hunger, durability, coordinates, light level, time of day) pass through. Enforced
  structurally rather than by a list: every event and snapshot is audited on the way out
  (`src/mc/string-filter.ts`) and any string that is not an opaque id, a handle, or a word of the
  contract's own vocabulary is a leak.
- Only the privileged human/QA consumers may resolve an opaque ID back to a real name: `src/probe/`
  (offline scoring against ground truth), `src/watch/` (the human's view), and `src/dashboard/` (the
  human window that frames it; §8). The planner, skills, reflex layer, and memory never can; there is
  no import path.
- The adapter contract — observations, actions, events, capabilities — is deliberately
  **game-agnostic**. Skills are authored against it, reflex rules read it, memory stores its IDs.
  Swapping `src/mc/` for an EvilEye implementation changes nothing above the adapter. The contract
  itself is mapped in `docs/ADAPTER.md` (ADR-016).

### 1c. Transfer to EvilEye

EvilEye already presents the model with zero priors — every entity is opaque by nature. The adapter
contract golem defines is therefore **the specification EvilEye's in-engine harness must
implement**: a structured observation/action API over a socket (no pixels), exposing entities,
blocks, inventory, health, events, and the primitive actions.

**Gating dependency:** UE 5.8 has no Mineflayer equivalent. The harness must be purpose-built
inside EvilEye (a plugin or game module speaking the adapter's wire protocol). Until it exists,
transfer is blocked; see `docs/ROADMAP.md` P6.

**Payoff:** the agent's memory and outcome log become a learnability / game-feel report —
confusing mechanics, dead-ends, missing feedback or affordances, difficulty spikes, unintended
exploits, and "couldn't figure out how to progress" moments — produced by a player with no wiki, no
tutorial, and no prior knowledge, at pennies per hour.

## 2. The four layers above the adapter

```
            events (goal reached / skill failed / novel / periodic)
  ┌──────────────────────────────────────────────────────────────┐
  │ 1. LLM PLANNER   (rare, event-driven, bounded context)        │  goals, new skills,
  │    Haiku/Sonnet default · Opus only for hard long-horizon     │  new rule proposals,
  │    NO external tools · sees opaque IDs only                   │  reflection
  └──────────────┬───────────────────────────────▲───────────────┘
                 │ run skill(goal)               │ outcome / error
  ┌──────────────▼───────────────────────────────┴───────────────┐
  │ 2. SKILL LIBRARY   (JS, executed not reasoned)                │  Voyager-style:
  │    data/skills/*.js written against the ADAPTER API           │  fail → rewrite → retry → store
  └──────────────┬───────────────────────────────▲───────────────┘
                 │ goto / attack / dig / place   │ done / blocked
  ┌──────────────▼───────────────────────────────┴───────────────┐
  │ 3. REFLEX   (deterministic, ms latency, tunable params)       │  flee, avoid, engage/retreat,
  │    rules on damage / stat-change / threat-scan events         │  learned-hazard avoidance
  │    HARD INVARIANTS (game-agnostic, immutable at runtime)      │
  └──────────────┬───────────────────────────────▲───────────────┘
                 │ adapter actions               │ adapter events
  ┌──────────────▼───────────────────────────────┴───────────────┐
  │    ADAPTER  (opaque IDs, game-agnostic contract)              │
  │    └─ src/mc/: Mineflayer + pathfinder (A*) + pvp + hawkeye   │  ← or the EvilEye harness
  └──────────────────────────────────────────────────────────────┘
        ▲ params (flee threshold, avoid radius, hazard cost, …)
  ┌─────┴────────────────────────────────────────────────────────┐
  │ 4. OPTIMIZER   (no LLM)  bandit / hill-climb / evolutionary   │  fitness from outcome log
  └──────────────────────────────────────────────────────────────┘
```

**Control flows down, feedback flows up.** Each layer is slower and more expensive than the one
below it, and each is invoked only when the one below cannot handle the situation on its own.

### Layer 1 — LLM planner (`src/planner/`)

- **When it runs:** on meaningful events only — goal reached, skill failed, novel situation (an ID
  not in the lesson index), or a periodic reflection tick (minutes, not ticks). Never per game
  tick. Never in a loop that appends history.
- **What it does:** picks the next goal; selects a skill or authors a new one; on a skill failure,
  rewrites the skill from the error text; during reflection, distils recent episodic events into
  lessons ("entity_7 explodes at range < 3") and may **propose** a new reflex rule or a new param
  dimension (qualitative). It never sets param values — that is the optimizer's job.
- **Model routing (built, P2, ADR-023):** a default model (`PLANNER_MODEL`, Haiku-class) for routine
  decisions, escalating to a hard-tier model (`PLANNER_HARD_MODEL`, Sonnet — the owner's choice over
  the ADR-008 "Opus" letter) on a hard moment (repeated failure, ≥3 consecutive). Both read from env.
  Prompt caching on the stable system+skill-signatures prefix keeps per-call cost flat. The tool set
  is exactly `use_skill` + `author_skill` and nothing else — the clean-room invariant is enforced in
  code and by a test (ADR-022), not by the prompt.

### Layer 2 — Skill library (`src/skills/` runtime, `data/skills/` content)

- A skill is a small JS module `async (world, ctx, args) => Outcome` written against the **adapter**
  API plus reflex primitives (`flee`, `engage`). Each has a signature (name, args, description,
  preconditions) that goes into the cached prompt block; the body never does.
- Voyager loop: planner writes skill → executor runs it under a timeout with the reflex layer still
  live → on failure, the error plus a fresh snapshot go back to the planner → rewrite → retry up to
  N → success stores the skill in `data/skills/` and indexes its signature.
- As the library grows, more play is pure code and decisions-per-hour **decline**.

### Layer 3 — Reflex (`src/reflex/`)

- Deterministic rules on adapter events (`damaged`, `stat_changed`, a tick-rate threat scan): flee
  on repeated/heavy `damaged` events (damage is perceivable as pain), keep an avoid-radius from
  entities tagged hostile, engage/retreat decision, never path through a block tagged lethal-contact,
  never remove the block under your own feet. The flee rule reacts to **damage**, not to a known
  health bar: the agent is not told which `stat_N` is life (ADR-017), so "flee when `stat_X` is low"
  is a **learned refinement** added once mortality is discovered by correlating stat depletion with
  the `died` event. Expect more early deaths before that anchor is learned — accepted, and itself a
  QA signal (see `docs/GOTCHAS.md`). Navigation itself is `adapter.goto` — A\* in `src/mc/` via
  `mineflayer-pathfinder`; the LLM never plans routes.
- **Hazard tags are learned, not hard-coded.** "Never path into lava" is expressed as "never path
  into a block class tagged `lethal-contact`", and `block_142` earns that tag from its own damage
  events: a hit attributed to a block in contact → `harmful-contact` (a path penalty); a death
  attributed to a block that had already hurt the agent → `lethal-contact` (impassable). The tag
  lives in memory, survives death, and is pushed into the body through
  `adapter.setNavigationCosts()` into the pathfinder's movement-cost table, so avoidance is
  reflex-speed from then on and applies to every route whoever asked for it (ADR-020). This is
  what lets the invariant be both game-agnostic and honest: the agent had to discover that lava
  kills — the pathfinder's own built-in lava avoidance is cleared for exactly that reason.
- **Enforcement is a decorator.** Everything above the body receives a guarded `GameAdapter`
  (`reflex/invariants/guard.ts`) that refuses a `break` underfoot or a `navigate` into a lethal
  voxel before it reaches the game. Rules return INTENTS (request + priority + hold); the layer
  arbitrates and dispatches the winner with `preempt` (ADR-021).
- Two kinds of content, deliberately separated:
  - **Params** (`reflex/params.ts`): numbers in a typed schema — flee threshold, avoid radius,
    hazard path-cost penalty, jump-vs-around bias. Mutable at runtime by the optimizer and the
    ratchet.
  - **Invariants** (`reflex/invariants/`): fixed, tested, version-controlled code. The planner may
    propose a diff (recorded to the outcome log for a human to review); no runtime path can
    overwrite them. See `docs/DECISIONS.md` ADR-007.
- Anything that must happen in milliseconds lives here. Combat and dodging are reflex-speed, never
  LLM-speed.

### Layer 4 — Optimizer (`src/optimizer/`)

- **Built (P4, ADR-030).** Reads the outcome log, computes the full progress-per-effort fitness per
  param-set epoch (`fitness.ts`: `(progress × novelty) ÷ effort × survivalGate` — ADR-015; standing
  still scores zero), and searches the param space cheaply: a **UCB1 bandit** (`bandit.ts`) over
  discrete strategy presets (`candidates.ts`) first, then **coordinate hill-climb** (`hillclimb.ts`)
  on the continuous values; evolutionary is deferred. Search state persists per world
  (`optimizer-store.ts`). Zero AI credits (no LLM; the clean-room lint override covers the folder).
- **It proposes, the ratchet decides.** The optimizer writes only into the **P3 ratchet's candidate
  slot** (`setParamCandidate`), and only when no candidate is pending, so it never clobbers a trial;
  the ratchet (§3) still owns trial/accept/revert and the death-spiral net. `optimizer.step()` runs on
  a slow timer in the composition root, never per tick.
- Division of labour with the planner: **the LLM proposes new rules and dimensions; the optimizer
  sets the values.**

## 3. Respawn-driven learning loop and the ratchet (`src/learning/`)

The world is non-hardcore: death = respawn = a free, reversible, in-world reset. golem has **no
separate simulator or sandbox** — it mutates its own skills and params and runs them for real,
where a human can watch. Bad mutations get it killed; it respawns and course-corrects in the open.

The invariant that makes this safe: **the ratchet lives outside the avatar.** The Node process, the
skill files, the outcome log, the hazard tags, and git history all survive death. The body resets;
the lessons don't.

```
   candidate param-set / skill version  ──run for real──▶  outcome log (episodic)
            ▲                                                   │
            │ promote                                           ▼ evaluate every epoch
   last-good param-set / skill version  ◀──revert-on-regression── deaths/hr up? no progress since N?
            ▲                                                   │
            └──── death-spiral guard: K respawns net-negative ──┘──▶ force revert + flag planner
```

- **Last-good vs. candidate.** Every mutable thing (a param set, a skill file) has exactly two live
  versions. Mutations always target the candidate. Promotion to last-good is an explicit, logged
  step after a positive evaluation window.
- **Revert-on-regression.** After each evaluation epoch: if deaths-per-hour rose beyond a threshold,
  or no goal progress occurred since change N, roll the candidate back to last-good and write a
  "reverted because …" record to the episodic log so the planner sees it at the next reflection.
- **Death-spiral guard.** If K consecutive respawns are net-negative (fitness below last-good), force
  a revert of _all_ candidates and raise a `rethink` event to the planner — the one place a run of
  deaths is allowed to spend tokens.
- **Safety boundary.** The planner can tune params (through the candidate slot) and author skills.
  It cannot touch invariants, cannot bypass the candidate slot, and cannot edit the ratchet itself.
- **No-progress guard (built, P3).** The death-spiral guard is death-based and cannot see a bot that
  THRASHES without dying — repeating one goal for hundreds of decisions, or re-authoring one skill
  (v1→v2→v3). A cheap no-progress detector reads the planner's own `decision` records and raises the
  **same `rethink`** on a repeated goal or repeated authoring of one skill id. Progress is a _change_
  of goal, not a skill's "done" outcome.

**Built (P3, ADR-027).** `src/learning/` implements all of the above: `versions.ts` (last-good vs.
candidate), `fitness.ts` (a minimal deaths-based epoch fitness read from the outcome log — the full
progress/novelty/effort fitness is P4's optimizer), `regression.ts`, `spiral.ts`, `stuck.ts`, and
`ratchet-store.ts` (per-world `ratchet.json`, written before every mutation). `rethink` is a new
`DecisionTrigger` that drops the current goal and forces the next decision to reconsider. The ratchet
runs even without a planner and owns the `died`/`respawned` log records, so the spiral guard protects
a reflex-only overnight run. Param sets are the fully live-wired mutable thing (reverted through
`reflex/params.ts`); authored skills are versioned by source snapshot. It emits the `revert` record
the dashboard's reverts panel consumes.

## 4. Bounded context and external memory (`src/memory/`, `src/planner/`)

**The run is never a growing chat.** Appending every observation and decision to one conversation
is O(n²) in tokens over the lifetime of the agent and is the real cost bomb. Instead, every planner
call assembles its context **fresh, to a fixed token budget**:

| Block                                 | Source                                          | Cache     | Size                 |
| ------------------------------------- | ----------------------------------------------- | --------- | -------------------- |
| System prompt + core skill signatures | static + `skills/` index                        | cached    | fixed                |
| Current world snapshot                | adapter, read live from the game                | fresh     | fixed (capped lists) |
| Current goal + last few failures      | planner state                                   | fresh     | fixed (last N)       |
| Top-K relevant skills + lessons       | `memory/` retrieval (keyword now, vector later) | retrieved | fixed K              |

**The world is its own memory.** golem never remembers spatial state in a prompt; it re-queries the
live world (position, nearby entities, inventory, light level) every time it needs it.

Memory is layered and lives **outside** the prompt:

| Layer      | Where                                             | How it is used                                                                                                                                 |
| ---------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Procedural | `data/skills/`, `reflex/params.ts` values         | Executed, never read into context beyond a signature line.                                                                                     |
| Episodic   | append-only outcome log on disk (`data/runtime/`) | Queried by the ratchet, optimizer, probe, and retrieval; never loaded wholesale.                                                               |
| Semantic   | distilled lessons + hazard/affordance tags        | Produced by periodic reflection, which compacts a window of raw events into a few lessons, then drops the raw window from the retrievable set. |

Result: context per call is ~constant regardless of how long the agent has been alive, and
lifetime cost ≈ (number of decisions) × (flat cached per-call cost).

## 5. Cost model

Per-call cost is flat because context is bounded and the static part is cached. What varies is the
**decision rate**, and the design pushes it down over time as the skill library matures.

| Mode                                | Decisions / hr  | Haiku (approx.)           | Sonnet (approx.)          |
| ----------------------------------- | --------------- | ------------------------- | ------------------------- |
| Naive: planner every few seconds    | ~200            | $0.70 – $1.20 / hr        | $2 – $3 / hr              |
| Event-driven (target)               | ~30             | pennies – $0.20 / hr      | ~$0.30 – $0.60 / hr       |
| Mature skill library                | < 30, declining | pennies                   | pennies – $0.30 / hr      |
| Vision / screenshot loop (rejected) | per frame       | 5 – 20× the above, slower | 5 – 20× the above, slower |

The headless structured-state design is the whole win: no screenshots are needed to navigate,
fight, or read inventory, so there is no vision cost and no per-frame latency. Figures are rough
order-of-magnitude estimates at 2026 list prices.

**P2 fixed the prompt budget's shape but not yet its dollar figure.** `src/planner/prompt.ts` is a
pure, bounded assembly (cached frame + capped skill signatures as the stable prefix; fresh capped
snapshot + goal + last-N failures + top-K lessons), so the per-call **token** count is flat by
construction regardless of run length — `test/planner-prompt.test.ts` proves it does not grow with
history. Per-call **cost** is computed on every `decision` record from a model→rate table
(`src/planner/pricing.ts`; Haiku $1/$5, Sonnet $2/$10 per MTok in/out, cache read ≈0.1×).

**P4 re-derives the cost model honestly around prompt caching (ADR-028).** The "cached" rows are the
subtle part: caching is a prefix match (`tools → system → messages`) and the breakpoint is placed
correctly on the stable prefix (`planner/caching.ts`), **but Anthropic silently declines to cache a
prefix below a per-model floor, and that floor is 4096 tokens for Claude Haiku 4.5** — the default
planner model. golem's prompt is ~1.7K tokens by design (§4, ADR-006), far below 4096, so **on Haiku
the cache is a no-op** (`cache_read ≈ 0`; the observed `cached: 56`). Do **not** assume a cache
discount on Haiku at this prompt size, and do **not** pad the prompt to clear the floor (it would
defeat the bounded-context win). Caching engages automatically on a lower-floor model (Sonnet 5 =
1024, Opus 5 = 512) — a model-choice lever, not a code change. Because caching cannot help on Haiku
here, the effective cost valve is the **per-hour spend hard stop** (`planner/budget.ts`,
`PLANNER_HOURLY_BUDGET_USD`, ADR-029) — off by default until a billed run measures per-call cost. The
dollar rows above will still be re-derived from the first **billed** run, which also awaits a
workspace-scoped key / `ANTHROPIC_WORKSPACE_ID` (see `docs/GOTCHAS.md`). Decisions-per-hour (which
should stay flat/declining) is a pure read over `decision` records (`memory/rates.ts`).

## 6. The probe — measuring discoverability (`src/probe/`)

`src/probe/` is **what the project produces**. It measures how far and how fast the agent discovers
the game's real mechanics, scoring the learned lessons and hazard/affordance tags against known
ground truth (Minecraft), and emits the QA report. It is one of only two modules allowed to
un-relabel opaque IDs (the other is `src/watch/`); scoring happens **offline**, never in the agent's
path.

### 6a. Plateaus are the finding

When the agent stops discovering — most sharply at multi-block ritual structures (Nether portal,
iron golem, wither) — that plateau is not a failure of the agent, it is the measurement: the
mechanic is **undiscoverable from in-game information alone**. On EvilEye the same plateau names a
mechanic a real first-time player cannot find on their own. See `docs/DECISIONS.md` ADR-014.

### 6b. The teaching loop: plateau → affordance → re-run

A gap is closed by adding an **in-game affordance** the agent perceives through the adapter like any
player — an advancement/achievement nudge, a demonstrated example structure, a hint, an NPC that
shows it — never by external docs or out-of-band hints. Whether the agent then discovers the
mechanic tests whether the teaching actually communicates:

```
   plateau (probe: undiscoverable)  ──▶  add in-game affordance  ──▶  re-run  ──▶  discovered?
        ▲                                                                              │
        └───────────────────── no: the affordance doesn't teach ───────────────────────┘
```

The template is Minecraft's own history: cryptic mechanics were never found by blind play — they
were disclosed by devs, datamined, and spread by the wiki; Mojang later added the recipe book and
advancements (≈1.12) to teach in-game what previously required the wiki. See ADR-013.

### 6c. The input boundary — framing vs. answers

What the probe measures is only valid if the agent was never handed the answers. The contamination
boundary (ADR-012):

- **The bootstrap frame is fair.** The action vocabulary / controls are **interface knowledge**,
  like a control scheme — legitimately given, because the agent needs its action space defined to
  act at all. So is the objective/directive (what to want), the low-level survival appetites stated
  generically (avoid dying / avoid negative state changes — motivation), and reacting to the
  perceivable `damaged` event. These are distinct from **game knowledge**, which is not given.
  **Which `stat_N` is life is on the answers side** — discovered by dying, never declared (ADR-017),
  not part of the frame.
- **Mechanics, recipes, and structure patterns are never told out-of-band.** The only sanctioned
  channel for a mechanic is in-game teaching (6b), which arrives through the adapter as perceived
  game content.
- One line: tell it the controls and the goal; never tell it the mechanics — teach those in-game.

### 6d. Automation is a discoverable, first-class probe target

The agent is driven to automate (an emergent consequence of the progress-per-effort utility, ADR-015),
but the **drive to automate is distinct from the ability to automate**. Automation mechanics
(redstone, hoppers, farms, grinders in Minecraft) must themselves be discovered through in-game
affordances like any other mechanic. If the agent wants to automate but cannot discover how, that
plateau is a first-class QA finding: _players will want to escape this grind and the game offers no
discoverable way to._ Because "minimise toil for a maintained outcome" is a game-agnostic drive, this
finding transfers directly to EvilEye.

## 7. Watching (`src/watch/`)

Observation is decoupled from the agent loop:

- **Primary:** `prismarine-viewer` serves a web page (first- or third-person view of the bot's
  world). Open a browser tab to peek; close it and nothing changes for the agent. The human sees
  real Minecraft; only the agent sees `block_142`.
- **Alternative:** join the same server with a real client and spectate.

Watching costs zero tokens and never blocks the agent.

## 8. Dashboard — the human window (`src/dashboard/`)

`src/watch/` (§7) is the raw 3D feed; the **dashboard** is the assembled human view around it — the
surface for both "watch from time to time" and the QA-report read. It is a **pure reader**: like the
probe, it runs out-of-band, reads what the agent already emitted, and nothing in the agent path
depends on it. It reads `src/memory/` (the episodic outcome log, lessons, tags), `src/learning/`
(ratchet state and revert records), `src/probe/` (structured discovery/QA output), embeds the
`src/watch/` viewport, and — as a privileged consumer per ADR-016 fork 4 — holds the
`GroundTruthView` so a human sees both what the agent knows and what things really are.

**Built and wired to real data (ADR-018/026).** The reader is a self-contained package that tails
George's on-disk `data/runtime/<worldId>/outcome-log.jsonl` (the real `decision`/`skill_run`/
`lesson`/`died`/`respawned` stream) and reads the persisted label table's reverse view for the dual
view; the world directory is auto-discovered or pinned with `DASHBOARD_WORLD_ID`. It stays a file
reader — no IPC into the live agent — so the log file is the whole contract. `src/learning/` and
`src/probe/` outputs are not tailed yet because those emitters are unbuilt; those panels render empty.

### 8a. Four panels

1. **Viewport** — the live `src/watch/` prismarine-viewer feed, embedded (§7). The dashboard does not
   re-implement the 3D view; it frames it.
2. **Stats** — vitals, resources, deaths & respawns, **discovery-rate vs. ground truth**,
   **token/cost burn**, and **throughput = progress-per-effort** (the ADR-015 utility made visible:
   is the agent buying progress cheaply, or grinding?).
3. **Decisions** — the LLM decision stream: each goal chosen and **why**, the skill invoked or
   authored, and reverts fired by the ratchet (`src/learning/`).
4. **Logs** — the episodic event log, skill runs, and distilled lessons as they land.

### 8b. Data model — the dashboard is a reader, not a second format

The dashboard invents **no** new record format. Its primary source is the **append-only episodic
outcome log** (`src/memory/`, `data/runtime/`) — the same log the ratchet, optimizer, probe, and
retrieval already query. That log's records are the dashboard's contract. Every record shares one
envelope and a `kind` discriminator:

| Field       | Meaning                                             |
| ----------- | --------------------------------------------------- |
| `seq`       | monotonic append index (the log is append-only)     |
| `tick`      | game tick (adapter time), for lining up with events |
| `wallClock` | ISO timestamp, for cost/throughput over real time   |
| `kind`      | discriminates the record union below                |
| `payload`   | the per-kind body                                   |

The record kinds the panels consume, and where each already comes from:

| Record (`kind`)    | Emitted by       | Feeds panel      | Payload (opaque IDs only)                                                                                                                                                                                             |
| ------------------ | ---------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `decision`         | `src/planner/`   | Decisions, Stats | trigger (bootstrap/goal-reached/failed/novel/periodic), `hard` (hard-model routing), model, goal chosen, **rationale** (the "why"), skill selected or authored (or null), `tokens` {input, output, cached}, `costUsd` |
| `skill_run`        | `src/skills/`    | Decisions, Logs  | skill id, args, outcome (done/failed/cancelled), `FailureReason`, retries, `durationMs`                                                                                                                               |
| `revert`           | `src/learning/`  | Decisions, Logs  | subject (skill id / param-set), from→to version, trigger (deaths/hr, no-progress-since-N, death-spiral), fitness before/after                                                                                         |
| `lesson`           | `src/memory/`    | Logs             | lesson id, distilled text (opaque), source event window, confidence, supersedes                                                                                                                                       |
| `died`/`respawned` | adapter events   | Stats, Logs      | as `AdapterEvent` (`cause`, `source`, `statsAtDeath`)                                                                                                                                                                 |
| `discovery`        | `src/probe/`     | Stats            | category, discovered/total, first-discovery tick, deaths-to-discover (structured, not the prose report)                                                                                                               |
| `throughput`       | `src/optimizer/` | Stats            | epoch, progress-per-effort = (progress × novelty) ÷ (time × effort), plus its terms (ADR-015)                                                                                                                         |

Two things do **not** come from the historical log and ride a small **live lane** instead (for the
"watch right now" case): a periodic `stat_sample` (current vitals + resource counts + cumulative
`costUsd`) and the viewport feed itself. Because the dashboard is a separate process reading files,
its real `stat_sample` source derives the cumulative-`costUsd` half from `decision` records; the
live vitals/inventory half is not in the log and awaits a George-side `stat_sample` emission
(`docs/BACKLOG.md`), so the Vitals panel renders a clean "waiting" state until then.

The record schema is now **specified and reconciled**: `src/memory/outcome-log-types.ts` fixes the
envelope + `kind` union (ADR-024), and the dashboard's `model/` re-exports those exact types rather
than mirroring them (ADR-026), so consumer and emitter cannot drift. `revert` landed with the ratchet
(P3, `src/learning/`, ADR-027) and is now a real emitted kind reconciled the same way. `throughput`
(P4, `src/optimizer/`) is the only kind the log does not emit yet; the dashboard carries it forward
as its own shape and shows no such rows until the optimizer lands.

### 8c. Dual opaque vs. ground-truth view

The whole point of the dashboard over a log tail is showing **both** columns at once: what the agent
knows (`entity_7`, plus any label it has learned — "the thing that explodes") **and** the real name
(`creeper`), side by side. The agent's own records carry only opaque IDs and its own relabeled words;
the dashboard resolves the real names through the `GroundTruthView` (`resolve`, `unrelabel`) exactly
as the viewer does. This privilege is the same one ADR-016 fork 4 grants `probe/` and `watch/`, and
it is one-directional: the dashboard reads the un-relabel; the un-relabel never flows back toward the
agent. A human reading the Decisions panel sees the agent reason about `entity_7` while the dashboard
annotates "= creeper" — which is precisely the discovery-vs-reality gap the probe measures, made
legible.

## 9. External interfaces

| Interface                                       | Direction     | Notes                                                                                                                                                                                   |
| ----------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Minecraft Java server (protocol via Mineflayer) | both          | Version pinned to one Mineflayer supports; see `docs/GOTCHAS.md`. Only `src/mc/` touches it.                                                                                            |
| EvilEye in-engine harness (future)              | both          | Implements the adapter wire contract; the gating dependency for P6.                                                                                                                     |
| LLM API (Anthropic)                             | out           | Only from `src/planner/`. Prompt caching required. No tools.                                                                                                                            |
| prismarine-viewer HTTP                          | in (human)    | Local port, no auth; do not expose publicly.                                                                                                                                            |
| Dashboard HTTP                                  | in (human)    | Read-only view over the outcome log / ratchet / probe output; embeds the viewer. Local, no auth; same exposure caveat (ADR-018). GET-only, no traversal, host/port/URLs env-configured. |
| Filesystem `data/`                              | both          | Skills (tracked) and runtime logs / params / label table (ignored).                                                                                                                     |
| George control endpoint (loopback TCP)          | in (operator) | `GEORGE_CONTROL_PORT` on 127.0.0.1 only; `status` / `stop` lines from `npm run stop` and the tray. Runs the shutdown hooks (label flush, adapter close; memory/learning later).         |
