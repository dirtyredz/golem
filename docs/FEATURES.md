# FEATURES — capability inventory

Status legend: **proposed** (designed, not built) · **in progress** · **done** · **deferred**.
Everything is proposed as of 2026-09-18. Phase numbers refer to `docs/ROADMAP.md`.

## Clean-room and adapter

| Capability                                                                     | Status                                                                                                               | Phase |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ----- |
| Game-agnostic observation/action contract (`src/adapter/`, `docs/ADAPTER.md`)  | in progress — types + Mineflayer impl of the P0 subset                                                               | P0    |
| Capability negotiation (`CapabilityDeclaration`)                               | done — declared by `src/mc/capabilities.ts`                                                                          | P0    |
| Label-stripping relabeling table (opaque entity/block/item IDs, persisted)     | done — `src/adapter/label-table.ts`, per-world, tested                                                               | P0    |
| String-channel filtering (chat, death messages, toasts, biomes, recipes)       | done — structural audit of every event/snapshot (`src/mc/string-filter.ts`); `relabelText` ready for `teaching.text` | P1    |
| Navigation cost push (`setNavigationCosts`): learned hazards → body pathfinder | done — `src/adapter/navigation.ts`, ADR-020                                                                          | P1    |
| Structured in-game teaching channel (`teaching.ts`), text capability-gated     | in progress — types defined                                                                                          | P1    |
| Planner LLM client with no external-knowledge tools (code-level invariant)     | done — `src/planner/client.ts`, exact tool set is `use_skill`/`author_skill`; tested (ADR-022)                       | P2    |
| Un-relabel restricted to `probe/` and `watch/` (lint-enforced)                 | done — `.oxlintrc.json` override                                                                                     | P0    |

## Minecraft body (`src/mc/`)

| Capability                                                                                                                                              | Status                                                                              | Phase |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----- |
| Connect / reconnect to a Java Edition server at a pinned version (1.21.4, ADR-019)                                                                      | done — `session.ts`; connect + respawn verified live, reconnect not yet             | P0    |
| Respawn handling (auto-respawn, `died` / `respawned` events)                                                                                            | done — `session.ts` + `events.ts`                                                   | P0    |
| Bounded relabeled `observe()` snapshot + `inspect()`                                                                                                    | done — `observe.ts` / `perception.ts`; teaching + containers P1                     | P0    |
| `navigate` via mineflayer-pathfinder (A\*), plus `move` / `look` / `wait` / `stop` / `respawn`                                                          | done — `actions/dispatcher.ts`; hazard cost table applied (`actions/navigation.ts`) | P0    |
| Push events: `damaged` (entity / contact-block / unattributed), `stat_changed`, `entity_appeared/left`, `block_changed`, `inventory_changed`, `session` | done — `events.ts`; `damage_event` off-by-one fixed in P1                           | P0    |
| `attack` via mineflayer-pvp; ranged `attack` via minecrafthawkeye                                                                                       | done — `actions/combat.ts`; both verified live on 1.21.4                            | P1    |
| `break` / `place` / `interact` / `use_held` / `select`                                                                                                  | done — `actions/manipulate.ts`; verified live                                       | P1    |
| Containers, `combine`, `equip` / `drop` / `transfer` / `collect` / `close`                                                                              | proposed — resolve `failed/unsupported`                                             | P2    |
| Documented instinct list (hand-coded hazards the agent is spared) — empty                                                                               | done — `src/mc/README.md`; pathfinder/pvp default lava-avoid cleared                | P0    |

## Watching (`src/watch/`)

| Capability                                                                 | Status                                                                                     | Phase |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----- |
| prismarine-viewer web page (1st/3rd person), decoupled from the agent loop | done — `viewport.ts`, lazy + failure-isolated; serves (HTTP 200), render not eyeballed yet | P0    |
| Spectate via a real client on the same server                              | done — needs no code                                                                       | P0    |

## Runner (`src/runner/`, `scripts/`)

| Capability                                                                                               | Status                                                                           | Phase |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----- |
| `npm run dev` / `npm start` brings George up; `npm run stop` stops gracefully                            | done — control endpoint + pid file, tested                                       | P1    |
| Graceful-shutdown seam (`ShutdownRegistry`): label + memory + outcome-log + ratchet flush, adapter close | done — memory (P1), outcome log (P2), and the learning ratchet (P3) all register | P1    |
| Windows system-tray toggle (`npm run tray`, `scripts/george-tray.ps1`)                                   | done — unverified on the desktop                                                 | P1    |
| P0 stand-in behaviour: observe → walk 8 voxels ahead → repeat after respawn                              | done — `p0-walk.ts`, deleted now that the P2 planner loop has landed             | P0    |

## Dashboard (`src/dashboard/`)

| Capability                                                                                                                                                                                     | Status                                                                                                                     | Phase |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----- |
| Read-only observability web surface framing the four panels (React + Vite + zustand over a thin express reader, ADR-018; `npm run dashboard`)                                                  | built — wired to real data (ADR-018/026)                                                                                   | P7    |
| Viewport panel — embeds the `src/watch/` prismarine-viewer feed (URL from env; placeholder until the viewer answers)                                                                           | built                                                                                                                      | P7    |
| Stats panel — vitals, resources, deaths/respawns, discovery-rate, token/cost burn, throughput                                                                                                  | built — live from the log (cost/decisions/deaths real; vitals/discovery/throughput await George/probe/optimizer emissions) | P7    |
| Decisions panel — goal + why, skill invoked/authored (+ next run's outcome), reverts fired                                                                                                     | built — real decisions + skill-run outcomes (reverts await P3)                                                             | P7    |
| Logs panel — episodic event log, skill runs, distilled lessons, kind filter                                                                                                                    | built — real records                                                                                                       | P7    |
| Dual opaque vs. ground-truth view (privileged un-relabel, ADR-016 fork 4) — `entity_7 = creeper`, with the lessons George has about it                                                         | built — resolves against the persisted label table                                                                         | P7    |
| Reader of the episodic outcome log / ratchet / probe output (no parallel format): model re-exports the real `src/memory/outcome-log-types.ts`, JSON snapshot + SSE (`/api/log`, `/api/stream`) | built — tails `data/runtime/<world>/outcome-log.jsonl` + reads `labels.json` (ADR-026)                                     | P7    |
| Read-only hygiene (GET-only, no mutation routes, static serving locked to the built client), localhost target, host/port/URLs env-configured                                                   | built (ADR-018)                                                                                                            | P7    |

## Reflex (`src/reflex/`)

| Capability                                                                                    | Status                                                                  | Phase |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----- |
| Flee-under-damage rule (reacts to `damaged`; fatal-stat anchor learned, ADR-017)              | done — `rules/flee-under-damage.ts`; fired live on RCON damage and lava | P1    |
| Flee-low-vital (the learned refinement once the mortality anchor is confident)                | done — `rules/flee-low-vital.ts`; unit tested, not yet seen live        | P1    |
| Avoid-radius from entity types tagged `threat`                                                | done — `rules/avoid-radius.ts`; kited a zombie live                     | P1    |
| Engage / retreat decision                                                                     | done — `rules/engage-retreat.ts`; killed a zombie live                  | P1    |
| Hard invariants: never path through `lethal-contact` blocks; never remove the block underfoot | done — `invariants/`, unit tested; guard decorator over the adapter     | P1    |
| Learned hazard tags pushed into the pathfinder cost table                                     | done — lava → harmful → lethal → impassable, live (ADR-020)             | P1    |
| Typed param schema (`reflex/params.ts`)                                                       | done — 15 knobs with bounds/steps; `ReflexParamStore`; tested           | P1    |
| Intent arbitration (priority + hold) and preempt dispatch (`reflex-layer.ts`)                 | done — ADR-021                                                          | P1    |

## Skills and planner

| Capability                                                                  | Status                                                                                                                                                                  | Phase |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Skill loader, sandboxed executor with timeout, signature index              | done — `src/skills/loader.ts` / `executor.ts` / `signature.ts`; hard timeout + capability-limited ctx, true VM/worker isolation deferred                                | P2    |
| Voyager-style author → run → rewrite-on-error → store loop                  | done — `src/skills/retry.ts` + `src/planner/planner.ts` (`repairSkill`); bootstrap `data/skills/wander.mjs` ships                                                       | P2    |
| Event-driven planner triggers (goal reached / failed / novel / periodic)    | done — `src/planner/triggers.ts`; live-verified firing on bootstrap                                                                                                     | P2    |
| Bounded-context prompt assembly to a fixed token budget                     | done — `src/planner/prompt.ts`, pure function (ADR-006); tested                                                                                                         | P2    |
| Prompt caching on system prompt + skill signatures                          | mechanism done — breakpoint on the stable prefix, shared by decide/repair (`planner/caching.ts`); NO-OP on Haiku 4.5 below its 4096-token cache floor (ADR-028/GOTCHAS) | P2/P4 |
| Per-hour spend HARD STOP + decisions/hour trend                             | done (P4) — `planner/budget.ts` (`PLANNER_HOURLY_BUDGET_USD`, default 0=off, tested); `memory/rates.ts` reads decisions/deaths per hour off the log (ADR-029)           | P4    |
| Model routing: Haiku/Sonnet default, Opus on hard-moment trigger            | done — `src/planner/planner.ts`; Haiku default / Sonnet on 3 consecutive failures, both from env (ADR-023); real-call verification pending a workspace-scoped API key   | P2    |
| Reflection: compact episodic window → lessons; propose new rules/dimensions | mechanism done (P4) — `memory/compaction.ts` (injected distiller, non-LLM default) + `OutcomeLog.prune`; live periodic-reflection wiring deferred (BACKLOG)             | P4    |

## Memory (`src/memory/`)

| Capability                                                                                                 | Status                                                                                                                    | Phase |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----- |
| Append-only episodic outcome log on disk                                                                   | done — `src/memory/outcome-log.ts`, JSONL per world; common envelope + discriminated `kind` union (ADR-024)               | P2    |
| Hazard / threat tag store with evidence, persisted per world (`tags.ts`, `hazard-learning.ts`, `store.ts`) | done — P1                                                                                                                 | P1    |
| Mortality learner — the fatal-stat anchor from `statsAtDeath` (`mortality.ts`, ADR-017)                    | done — anchor appeared live after two deaths (confidence 0.67)                                                            | P1    |
| Semantic lessons store                                                                                     | done — `src/memory/lessons.ts`; opaque text + confidence + supersedes, folded into `memory.json` v2 (v1 files still load) | P2    |
| Top-K retrieval (keyword first; vector later)                                                              | done — `src/memory/retrieval.ts`, keyword only; **vector retrieval deferred** (keyword adequate at P4 — BACKLOG)          | P2    |
| Compaction: discard raw events after they are distilled                                                    | mechanism done — `src/memory/compaction.ts` distils + `outcome-log.ts` `prune`; retrieval intact, tested (P4)             | P4    |
| Decisions/deaths-per-hour rate metrics over the log                                                        | done — `src/memory/rates.ts`, pure reads over `decision`/`died` records; trend slope helper (P4)                          | P4    |

## Learning loop (`src/learning/`)

| Capability                                                                      | Status                                                                                                        | Phase |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----- |
| Last-good vs. candidate versions for every mutable skill / param set            | done — `src/learning/versions.ts`; params live-wired via `ReflexParamStore`, skills via source snapshots      | P3    |
| Minimal deaths-based epoch fitness from the outcome log (full fitness is P4)    | done — `src/learning/fitness.ts` (survival + deaths); reused by the optimizer later                           | P3    |
| Revert-on-regression (candidate epoch worse than last-good → auto-revert)       | done — `src/learning/regression.ts` + `ratchet.ts`; deaths/survival signal, tested (reverts within one epoch) | P3    |
| Death-spiral guard (K net-negative respawns → force revert + `rethink`)         | done — `src/learning/spiral.ts`; fires exactly once at K, tested (K = `DEATH_SPIRAL_K`)                       | P3    |
| No-progress / stuck-loop detector (repeated goal or re-author → `rethink`)      | done — `src/learning/stuck.ts`; catches thrash the death guard cannot see, tested                             | P3    |
| `rethink` planner trigger — forces the next decision to reconsider its approach | done — `DecisionTrigger` + `loop.rethink()` + prompt guidance; wired from the ratchet                         | P3    |
| `revert` outcome-log record (the dashboard's reverts panel contract)            | done — `src/memory/outcome-log-types.ts` kind `revert`; dashboard reconciled by re-export (ADR-026)           | P3    |
| Ratchet state survives process restart (on disk + git)                          | done — `src/learning/ratchet-store.ts` → `data/runtime/<world>/ratchet.json`; persist-before-mutate, tested   | P3    |

## Optimizer (`src/optimizer/`)

| Capability                                                                                       | Status                                                                                                      | Phase |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ----- |
| Fitness function over the outcome log                                                            | done — `optimizer/fitness.ts`, progress-per-effort (ADR-015/030); standing still scores zero, tested        | P4    |
| Bandit over discrete candidate param sets                                                        | done — `optimizer/bandit.ts` (UCB1) over `optimizer/candidates.ts` strategy presets, tested                 | P4    |
| Hill-climb on continuous params; evolutionary if warranted                                       | done — `optimizer/hillclimb.ts` (coordinate ascent by schema step); evolutionary deferred (BACKLOG), tested | P4    |
| Proposes candidates into the P3 ratchet (no accept/revert of its own); search persists per world | done — `optimizer/optimizer.ts` + `optimizer-store.ts`; proposes only when no trial pending (ADR-030)       | P4    |

## Probe (`src/probe/`)

| Capability                                                                                           | Status   | Phase |
| ---------------------------------------------------------------------------------------------------- | -------- | ----- |
| Discovery-rate scoring of lessons vs. Minecraft ground truth (calibration)                           | proposed | P5    |
| Learnability / game-feel report (dead-ends, missing feedback, spikes, exploits, "couldn't progress") | proposed | P5    |
| EvilEye in-engine harness implementing the adapter contract                                          | deferred | P6    |
| golem as naive-player QA probe on EvilEye                                                            | deferred | P6    |
