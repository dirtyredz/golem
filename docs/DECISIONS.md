# DECISIONS — architecture decision records (newest first)

Format: context → decision → rationale → rejected alternatives. All are **proposed** as of
2026-09-18; none has been exercised by running code yet.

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
