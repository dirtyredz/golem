# ROADMAP — phased plan

Each phase ends with something a human can watch. Minecraft phases (P0–P5) build and calibrate the
agent; P6 is the transfer to EvilEye and is deliberately last. P7 is the observability dashboard — a
cross-cutting reader that accretes as its data sources land (viewport with `watch/` at P0, panels as
P2/P3/P5 emit) and is drawn together once the emissions are real; it is numbered after P6 only to
keep the EvilEye milestone's number stable, not because it depends on the transfer. Status as of
2026-09-18: **P0 built and live-verified**; **P1 built** — reflex rules, both invariants (unit
tested), the P1 body actions, the hazard-tag → cost-table seam, and the mortality learner, each
piece fired live against the 1.21.4 server (flee on `damaged`, lava → `harmful` → `lethal` →
impassable, zombie → `threat` → engage/avoid, hawkeye shot landed). The "survive a night on
reflexes alone" acceptance run is pending. **P2 built** — skill library, planner, retrieval, and the
episodic outcome log; the P0 walk is retired in favour of the event-driven loop. Checks are green and
bounded live runs confirmed event-driven firing with the clean tool set; with a workspace-scoped key
set (`ANTHROPIC_WORKSPACE_ID`), real Haiku calls now bill real tokens and per-call token/cost land in
the log. The dashboard (P7) is built and wired to that real on-disk data (ADR-026). **P3 built** —
the learning ratchet (`src/learning/`): last-good/candidate versioning, revert-on-regression, the
death-spiral guard and a no-progress detector both raising a new `rethink` planner trigger, ratchet
state persisted per world, and the `revert` outcome-log record the dashboard's reverts panel consumes;
checks green, the live death-spiral confirmation left to the orchestrator (ADR-027).

## P0 — Body, adapter skeleton, watch

- `src/mc/`: connect to a pinned-version Java server, auto-respawn, reconnect.
- `src/adapter/`: the contract (types), the relabeling table, and `goto` via pathfinder. Even the
  first hello-world walk goes through opaque IDs so the boundary exists from day one.
- `src/watch/`: prismarine-viewer up; open a tab and watch the bot walk to a coordinate.
- **Done when:** `npm run dev` connects, walks somewhere, respawns after `/kill`, and the viewer
  shows it. No LLM involved.

## P1 — Reflex layer and survival invariants

- `src/reflex/`: params schema; flee-under-damage, avoid-radius, engage/retreat; the two hard
  invariants (`lethal-contact` blocks impassable, never remove the block underfoot). The fatal-stat
  anchor is learned, not declared (ADR-017), so early reflex runs flee on damage alone.
- `src/mc/`: `attack` (pvp), `aim` (hawkeye), `dig` / `place` / `use`, full string-channel
  filtering in the adapter.
- `src/memory/` (minimal): hazard/affordance tag store so a damage event can tag `block_142`.
- **Done when:** the bot survives a night in the open on reflexes alone, and its first lava death
  is its last (the tag sticks and the pathfinder routes around it). Unit tests on every invariant.
- **Status:** built (ADR-020/021). Pieces verified live; the night-survival run is the open
  acceptance. Still unsupported in the body: containers / combine surfaces and their actions,
  structured teaching (`docs/BACKLOG.md`).

## P2 — Skill library, planner, retrieval

- `src/skills/`: loader, sandboxed executor with timeout, signature index; `data/skills/` lands.
- `src/planner/`: event triggers, bounded-context prompt assembly to a fixed budget, prompt
  caching, Haiku/Sonnet routing with the Opus trigger, the Voyager author/repair loop. The LLM
  client is constructed with **no tools**; a test asserts the tool list is empty.
- `src/memory/`: episodic outcome log, lessons store, top-K keyword retrieval.
- **Done when:** the bot sets its own goals, writes and reuses skills, and the per-call token
  count is flat across an hour of play. Cost table re-derived from real numbers.
- **Status:** built. `src/skills/`, `src/planner/`, and the `src/memory/` additions (outcome log,
  lessons, top-K keyword retrieval) are in place; `src/index.ts` wires the planner and runs the
  event-driven loop in place of the deleted `p0-walk.ts`, with P1 reflex still underneath. Tests
  (tool-set invariant, prompt-budget, executor sandbox, outcome-log schema) are green; a bounded
  live run confirmed event-driven firing on bootstrap with exactly the clean tool set. **Still
  open:** the flat per-call-token observation across an hour and the re-derived cost table — real
  calls 400 until the API key is workspace-scoped (`ANTHROPIC_WORKSPACE_ID`), so no tokens have
  been billed yet.

## P3 — Learning loop (the ratchet)

- `src/learning/`: last-good/candidate for skills and param sets; revert-on-regression;
  death-spiral guard raising `rethink`; ratchet state persisted to disk and git.
- **Done when:** an injected bad mutation is reverted automatically within one evaluation epoch, and
  a forced death-spiral triggers exactly one planner rethink.
- **Status: built.** `src/learning/` holds the ratchet — `versions.ts` (last-good/candidate),
  `fitness.ts` (minimal deaths-based epoch fitness from the log; full fitness is P4), `regression.ts`
  (revert-on-regression), `spiral.ts` (the K-net-negative death-spiral guard), `stuck.ts` (a
  no-progress detector that catches the observed thrash the death guard can't — repeating a goal /
  re-authoring one skill), and `ratchet-store.ts` (per-world `ratchet.json`, persist-before-mutate).
  A new `rethink` planner trigger (raised by the guard and the stuck detector) forces the next
  decision to reconsider; the ratchet also owns the `died`/`respawned` log records (so the spiral
  guard protects a reflex-only run too) and emits the `revert` record the dashboard's reverts panel
  needs. All four "done when" behaviours are covered by `test/learning-ratchet.test.ts` (71 tests
  green). The forced-death-spiral confirmation **against a live George** was left to the orchestrator
  (a live run spends real Haiku tokens; George is stopped). Param sets are the fully live-wired
  mutable thing; authored skills are versioned by source snapshot (a brand-new skill is its own
  baseline — reverting to "absent" is out of scope). Revert-on-regression currently applies to the
  param set; the spiral guard force-reverts both. Full progress-aware fitness is P4.

## P4 — Optimizer, memory compaction, cost hardening

- `src/optimizer/`: fitness function; bandit over discrete candidates; hill-climb.
- `src/memory/`: reflection compaction (raw window → lessons → discard); vector retrieval if
  keyword proves too weak.
- Cost hardening: per-hour token budget with a hard stop; decisions-per-hour trend on the outcome
  log should be flat or declining.
- **Done when:** a 24-hour unattended run stays under the budget and deaths/hour trend down.
- **Status: built (mechanisms), the 24-hour run is the open acceptance.** `src/optimizer/` implements
  the full progress-per-effort fitness (`fitness.ts` — standing still scores zero, ADR-030), a UCB1
  bandit over strategy presets (`bandit.ts` + `candidates.ts`), coordinate hill-climb (`hillclimb.ts`),
  per-world search persistence (`optimizer-store.ts`), and the orchestrator (`optimizer.ts`) that
  **proposes candidates into the P3 ratchet** and never reimplements accept/revert. **Cost hardening:**
  a configurable per-hour USD spend hard-stop (`planner/budget.ts`, `PLANNER_HOURLY_BUDGET_USD`,
  default 0 = off until the caching fix lets a run measure real cost — ADR-029), decisions/deaths-per-
  hour read off the log (`memory/rates.ts`), and the **prompt-caching finding**: the breakpoint is
  correct, but caching is a no-op on Haiku 4.5 below its 4096-token cache floor (ADR-028/GOTCHAS).
  **Compaction:** `memory/compaction.ts` distils a raw window into lessons and prunes it from the
  in-memory log (`OutcomeLog.prune`) without losing retrievable lessons; **vector retrieval is
  deferred** (keyword retrieval is adequate — BACKLOG). All checks green, 90 unit tests. Left to the
  orchestrator: the live cached>0 confirmation and the 24-hour unattended run (both spend real tokens);
  wiring a periodic reflection job that calls `compactInto` on a live run is the remaining integration
  step (the mechanism + prune seam are in place).

## P5 — Calibration probe on Minecraft

- `src/probe/`: score learned lessons against Minecraft ground truth (which hazards, drops,
  recipes, and behaviours were discovered, how fast, how many deaths each cost); emit the first
  learnability / game-feel report from the outcome log.
- **Done when:** the report reads as a plausible playtest write-up from a first-time player, and the
  discovery-rate numbers are stable across two fresh worlds with different label permutations.

## P6 — EvilEye transfer (after all of the above)

- Build the UE 5.8 in-engine observation/action harness in the EvilEye repo (`projects/EvilEye`)
  implementing the adapter wire contract — the gating dependency; UE has no Mineflayer.
- Point golem at it with `src/mc/` swapped for the EvilEye implementation; no changes above the
  adapter.
- Run as a naive-player QA probe; produce the "where the game is lacking" report.
- **Done when:** the report surfaces at least one real design issue the owner did not already know.

## P7 — Observability dashboard (`src/dashboard/`)

Cross-cutting; not sequenced strictly after P6. The **viewport panel** ships with `src/watch/` at
P0. The other three panels fill in as their data sources land: **Decisions** and **token/cost burn**
need the planner's `decision` records (P2); **reverts** need the ratchet's records (P3); **stats /
discovery-rate / throughput** need the probe's structured output (P5). This phase is the point where
the assembled read-only web surface is built — four panels over the episodic outcome log, ratchet
state, and probe output, with the dual opaque-vs-ground-truth view — once those emissions exist.

- `src/dashboard/`: a read-only surface (one file per panel + the ground-truth join) that reads the
  outcome log / ratchet / probe output and embeds the `watch/` viewport. No new record format; if a
  panel needs a datum the log lacks, the owning module emits it first (`docs/BACKLOG.md`).
- **Prerequisite:** the emissions listed in `docs/BACKLOG.md` (planner token/cost accounting,
  machine-readable discovery + throughput, and the outcome-log record schemas) must exist first.
- **Framework:** decided (ADR-018) — React + Vite + zustand over a thin read-only express reader.
- **Status: built and wired to real data (ADR-026).** The reader tails George's on-disk
  `data/runtime/<world>/outcome-log.jsonl` and reads the persisted label table's reverse view; the
  Decisions and Logs panels show real `decision` / `skill_run` records, Stats shows real cumulative
  cost, and the dual view resolves real opaque ids to real names. Verified live against a short
  George run (see `docs/BACKLOG.md` known issues). Panels for still-unbuilt emitters render clean
  empty states: **live vitals** (needs George to emit `stat_sample`s), **reverts** (P3,
  `src/learning/`), and **discovery / throughput** (P5/P4, `src/probe/` + `src/optimizer/`).
- **Done when:** a human can open one page and, at a glance, watch the bot, read its last N decisions
  with the "why", see its vitals / cost / discovery-rate over time, and read each panel with both the
  opaque IDs and the real names shown side by side. **Met for decisions/skill-runs/cost + the dual
  view; the remaining series fill in as the emitters above land.**
