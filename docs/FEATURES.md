# FEATURES — capability inventory

Status legend: **proposed** (designed, not built) · **in progress** · **done** · **deferred**.
Everything is proposed as of 2026-09-18. Phase numbers refer to `docs/ROADMAP.md`.

## Clean-room and adapter

| Capability                                                                    | Status                               | Phase |
| ----------------------------------------------------------------------------- | ------------------------------------ | ----- |
| Game-agnostic observation/action contract (`src/adapter/`, `docs/ADAPTER.md`) | in progress — types defined, no impl | P0    |
| Capability negotiation (`CapabilityDeclaration`)                              | in progress — types defined          | P0    |
| Label-stripping relabeling table (opaque entity/block/item IDs, persisted)    | proposed — minter contract defined   | P0    |
| String-channel filtering (chat, death messages, toasts, biomes, recipes)      | proposed                             | P1    |
| Structured in-game teaching channel (`teaching.ts`), text capability-gated    | in progress — types defined          | P1    |
| Planner LLM client with no external-knowledge tools (code-level invariant)    | proposed                             | P2    |
| Un-relabel restricted to `probe/` and `watch/` (lint-enforced)                | done — `.oxlintrc.json` override     | P0    |

## Minecraft body (`src/mc/`)

| Capability                                                                | Status   | Phase |
| ------------------------------------------------------------------------- | -------- | ----- |
| Connect / reconnect to a Java Edition server at a pinned version          | proposed | P0    |
| Respawn handling (auto-respawn, respawn event to the learning layer)      | proposed | P0    |
| `goto` via mineflayer-pathfinder (A\*) with a learned-hazard cost table   | proposed | P0    |
| `attack` via mineflayer-pvp; `aim` via minecrafthawkeye                   | proposed | P1    |
| `dig` / `place` / `use` / inventory primitives                            | proposed | P1    |
| Documented instinct list (hand-coded hazards the agent is spared) — empty | proposed | P0    |

## Watching (`src/watch/`)

| Capability                                                                 | Status   | Phase |
| -------------------------------------------------------------------------- | -------- | ----- |
| prismarine-viewer web page (1st/3rd person), decoupled from the agent loop | proposed | P0    |
| Spectate via a real client on the same server                              | proposed | P0    |

## Dashboard (`src/dashboard/`)

| Capability                                                                                                        | Status                            | Phase |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------- | ----- |
| Read-only observability web surface framing the four panels                                                       | scaffold (stub data, ADR-018)     | P7    |
| Responsive, light + dark themed v1 look — phone→tablet→desktop, token-driven theming, consistent panel chrome      | done (styling only, stub data)    | P7    |
| Self-contained package — own `package.json`/toolchain, root carries no dashboard deps                             | scaffold (ADR-018)                | P7    |
| Read-only express reader — JSON snapshot (`/api/{config,log,groundtruth}`) + SSE (`/api/stream`), GET/HEAD only   | scaffold (stub data)              | P7    |
| React 19 + Vite + zustand SPA client                                                                              | scaffold (stub data)              | P7    |
| Viewport panel — embeds the `src/watch/` prismarine-viewer feed                                                   | scaffold (embed at `:3007`)       | P7    |
| Stats panel — tiles + inline-SVG charts: vitals, deaths timeline, discovery vs. truth, cost, throughput (ADR-020) | in progress — charts on stub data | P7    |
| Decisions panel — goal + why (rationale collapses per-row, collapsed by default + expand/collapse-all), trigger multi-select filter, dual-aware text search over goal/rationale; skill invoked/authored, reverts fired | interactive on stub data          | P7    |
| Logs panel — episodic event log; interactive kind multi-select chips with per-kind counts + all/none, dual-aware text search (matches opaque id and ground-truth label), header count tracks the filtered view | interactive on stub data          | P7    |
| Dual opaque vs. ground-truth view (privileged un-relabel, ADR-016 fork 4)                                         | scaffold (stub view)              | P7    |
| Reader of the episodic outcome log / ratchet / probe output (no parallel format)                                  | proposed (real sources: P7)       | P7    |

## Reflex (`src/reflex/`)

| Capability                                                                                    | Status   | Phase |
| --------------------------------------------------------------------------------------------- | -------- | ----- |
| Flee-under-damage rule (reacts to `damaged`; fatal-stat anchor learned, ADR-017)              | proposed | P1    |
| Avoid-radius from entities tagged hostile                                                     | proposed | P1    |
| Engage / retreat decision                                                                     | proposed | P1    |
| Hard invariants: never path through `lethal-contact` blocks; never remove the block underfoot | proposed | P1    |
| Learned hazard tags pushed into the pathfinder cost table                                     | proposed | P1    |
| Typed param schema (`reflex/params.ts`)                                                       | proposed | P1    |

## Skills and planner

| Capability                                                                  | Status   | Phase |
| --------------------------------------------------------------------------- | -------- | ----- |
| Skill loader, sandboxed executor with timeout, signature index              | proposed | P2    |
| Voyager-style author → run → rewrite-on-error → store loop                  | proposed | P2    |
| Event-driven planner triggers (goal reached / failed / novel / periodic)    | proposed | P2    |
| Bounded-context prompt assembly to a fixed token budget                     | proposed | P2    |
| Prompt caching on system prompt + skill signatures                          | proposed | P2    |
| Model routing: Haiku/Sonnet default, Opus on hard-moment trigger            | proposed | P2    |
| Reflection: compact episodic window → lessons; propose new rules/dimensions | proposed | P4    |

## Memory (`src/memory/`)

| Capability                                              | Status   | Phase |
| ------------------------------------------------------- | -------- | ----- |
| Append-only episodic outcome log on disk                | proposed | P2    |
| Semantic lessons store + hazard/affordance tags         | proposed | P2    |
| Top-K retrieval (keyword first; vector later)           | proposed | P2    |
| Compaction: discard raw events after they are distilled | proposed | P4    |

## Learning loop (`src/learning/`)

| Capability                                                              | Status   | Phase |
| ----------------------------------------------------------------------- | -------- | ----- |
| Last-good vs. candidate versions for every mutable skill / param set    | proposed | P3    |
| Revert-on-regression (deaths/hr up, no progress since change N)         | proposed | P3    |
| Death-spiral guard (K net-negative respawns → force revert + `rethink`) | proposed | P3    |
| Ratchet state survives process restart (on disk + git)                  | proposed | P3    |

## Optimizer (`src/optimizer/`)

| Capability                                                 | Status   | Phase |
| ---------------------------------------------------------- | -------- | ----- |
| Fitness function over the outcome log                      | proposed | P4    |
| Bandit over discrete candidate param sets                  | proposed | P4    |
| Hill-climb on continuous params; evolutionary if warranted | proposed | P4    |

## Probe (`src/probe/`)

| Capability                                                                                           | Status   | Phase |
| ---------------------------------------------------------------------------------------------------- | -------- | ----- |
| Discovery-rate scoring of lessons vs. Minecraft ground truth (calibration)                           | proposed | P5    |
| Learnability / game-feel report (dead-ends, missing feedback, spikes, exploits, "couldn't progress") | proposed | P5    |
| EvilEye in-engine harness implementing the adapter contract                                          | deferred | P6    |
| golem as naive-player QA probe on EvilEye                                                            | deferred | P6    |
