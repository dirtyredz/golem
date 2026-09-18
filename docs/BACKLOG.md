# BACKLOG — open questions and deferred work

Priorities: **P0** blocks the next phase · **P1** should land in the phase named · **P2** someday.
As of 2026-09-18 nothing is built; this is the trough of decisions the proposal did not settle.

## Open questions

- **[P0, partly settled by ADR-016] What does "on-screen information" include?** The contract now
  fixes the shape: unlocked recipe-book entries → `teaching.pattern` (item grid → result, opaque);
  tooltips → `inspect` attrs; advancement toasts → `teaching.milestone` (refs only; text only under
  `teaching.text`, off on the rig); death-message cause → `cause_N`. Still open for P0: which
  Mineflayer fields become `attr_N` on entities/blocks/self (the candidate list is every state a
  player can see: burning, lit, open, growth stage, crouching), and the default local volume.
- **[P0, decide in P0] Which Minecraft version is the rig?** Proposed 1.21.4 (see
  `docs/GOTCHAS.md`); confirm pathfinder / pvp / hawkeye all behave on it before P1.
- **[P1] Which invariants are truly game-agnostic?** "Never remove the block underfoot" assumes
  gravity and diggable ground; flag any invariant that would not hold in EvilEye.
- **[P1] Fitness function shape.** Survival time, deaths/hour, goal progress, resource delta — how
  weighted, and how to keep the optimizer from learning "stand still in a hole."
- **[P2] Adapter wire protocol.** The contract types are already plain JSON (ADR-016), so only
  the framing is open: JSON over WebSocket, request ids for `act`/`observe`, event fan-out. Define
  it early enough that `src/mc/` can be tested through it too, so the two implementations cannot
  drift.
- **[P1] `entity_left` on kill.** The contract reports `removed` vs `out_of_range` only. Decide
  whether a kill the agent caused deserves its own observed effect (a human sees the death
  animation) or whether `removed` right after `attack` is enough signal.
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

- **[P2] Outcome-log record schema.** `src/memory/` owns the append-only log but its record shapes
  are "deferred to implementation." Fix the common envelope and the discriminated `kind` union
  (`decision`, `skill_run`, `revert`, `lesson`, `discovery`, `throughput`, plus mirrored `died` /
  `respawned`). This schema is the dashboard's contract; define it when the log lands.
- **[P2] Planner `decision` record with per-call token/cost accounting.** `src/planner/` must log,
  per call: trigger, model, goal chosen, the **rationale** (the "why" it already reasons out),
  skill selected or authored, and `tokens` {input, output, cached} + computed `costUsd`. Token/cost
  accounting is referenced by the cost model (ARCHITECTURE §5, ADR-008) but **nothing currently
  emits it** — it is the source for both the Decisions panel and the token/cost-burn stat.
- **[P2] Skill-run record.** `src/skills/` executor emits `skill_run` (skill id, args, outcome,
  `FailureReason`, retries, `durationMs`). Conceptually already "every skill run" in the log; needs
  a defined shape.
- **[P2] Lesson record.** `src/memory/` reflection emits `lesson` (id, distilled opaque text, source
  event window, confidence, supersedes) so the Logs panel can show lessons as they are distilled.
- **[P3] Revert record.** `src/learning/` already writes a "reverted because…" entry; give it a
  machine-readable shape (subject, from→to version, trigger, fitness before/after) for the Decisions
  and Logs panels.
- **[P5] Structured discovery output.** `src/probe/` emits the QA **report** as prose; the Stats
  panel needs a machine-readable `discovery` record too (category, discovered/total, first-discovery
  tick, deaths-to-discover) so discovery-rate can be plotted, not just read.
- **[P4] Throughput / progress-per-effort metric.** The optimizer's fitness inputs are close, but
  ADR-015's utility — (progress × novelty) ÷ (time × effort) — is not emitted as a metric. Define
  the numerator (a progress signal) and denominator (effort = wall time + token cost + action count)
  and emit a `throughput` record per epoch for the Stats panel.
- **[P7] Live sample lane.** A periodic `stat_sample` (current vitals + resource counts + cumulative
  `costUsd`) for the "watch right now" case, sampled off the live adapter snapshot + the planner's
  running cost counter. A convenience over data the log already records; decide the cadence and who
  taps it (likely the composition root) when the dashboard is built.

## Deferred work

- **[P1, wanted early] Easy on/off control for George (the runner/lifecycle).** The owner needs to
  start and stop the agent without hassle. MVP: `npm run` start/stop scripts + a Windows system-tray
  toggle (mirror the harness `claude-rc-tray.ps1` pattern — start hidden, quit from the tray icon);
  later a start/stop button in the dashboard (P7). Owns the process lifecycle: clean connect/
  disconnect from the Minecraft server, and a graceful shutdown that flushes the outcome log and the
  last-good ratchet state so nothing learned is lost on stop. ("George" = the agent's name; Golem =
  the project.)
- **[P2] EvilEye in-engine harness** — lives in `projects/EvilEye`, not here; implements the adapter
  contract. Gating dependency for ROADMAP P6.
- **[P2] Vector retrieval** — keyword top-K first; add embeddings only if retrieval quality blocks P4.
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
  exposed. The dashboard (P7) inherits the same "local only, no auth" posture.
- **[P7] Dashboard framework choice** — **DECIDED (ADR-018):** React 19 + Vite + zustand SPA over a
  thin read-only express reader (JSON snapshot + SSE), built as a **self-contained package** so the
  agent root carries no UI deps, localhost-first. See ADR-018 for the rationale (owner's house stack;
  panels interactive from day one) and the deferred public-deployment open question.

## Dashboard first-cut follow-ups (P7 — the scaffold is in, these finish it)

The dashboard scaffold (ADR-018) runs on **stub data** with a **stub `GroundTruthView`**. To make it
a real window on George:

- **[P7] Wire real sources.** Replace `createSampleSources` in `src/dashboard/server/main.ts` with a
  tail of the `data/runtime/` outcome log + the live `stat_sample` lane once the log lands (depends
  on the "Dashboard emissions" block above). `main.ts` is the only swap point.
- **[P7] Real `GroundTruthView` from the adapter.** Replace the stub table with the persisted label
  table (`data/runtime/<worldId>/`) read through the adapter's reverse view; the dashboard already
  consumes the `GroundTruthView` interface, so this is a one-line swap in `main.ts`.
- **[P7] Public-deploy push-to-hosted design.** Owner will not open an inbound tunnel (ADR-018 open
  question). Design a push-to-hosted "watch from anywhere" option (reader pushes snapshots/events
  outward) rather than exposing the home port.
- **[P7] Viewport hardening.** The Viewport panel embeds the prismarine-viewer at `:3007`; decide
  behaviour when the viewer is down (placeholder is shown today) and whether to proxy vs. iframe.
- **[P7] `package.json` merge-reconcile with the P0 branch.** This branch keeps the root manifest at
  clean `main`; the P0 session's branch touched the root manifest. When both merge, reconcile so the
  root still carries **no** dashboard deps (ADR-018) and the dashboard package stays self-contained.

## Known issues

- None — no code yet. The dependency notes in `docs/GOTCHAS.md` are the closest thing.
