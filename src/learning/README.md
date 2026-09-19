# src/learning — the ratchet

The part of the agent that survives death (ARCHITECTURE §3, ADR-027). Lives in the Node process and
on disk, never in the avatar. Every mutable thing (a skill file, a param set) has exactly two
versions: **last-good** and **candidate**. Mutations from the planner and optimizer always target the
candidate; the ratchet decides promote/revert. The agent may never edit this module at runtime.

- `constants.ts` — the named tunables in one place (`DEATH_SPIRAL_K`, epoch size, stuck thresholds).
- `fitness.ts` — a minimal deaths-based epoch fitness (survival ticks + death count) read from the
  outcome log. The full progress/novelty/effort fitness is P4's optimizer.
- `versions.ts` — the generic `VersionStore<T>`: last-good/candidate, promote, revert, serialise.
- `regression.ts` — revert-on-regression: is a candidate epoch worse than last-good?
- `spiral.ts` — the death-spiral guard: K consecutive net-negative respawns → force-revert + one
  `rethink`.
- `stuck.ts` — the no-progress detector: a thrashing (but not dying) agent — a repeated goal or
  re-authoring one skill — → `rethink`. Catches what the death-based guard cannot.
- `ratchet-store.ts` — per-world `data/runtime/<worldId>/ratchet.json`; persist before every mutation.
- `ratchet.ts` — the orchestrator: subscribes to `died`/`respawned` (which it also logs), drives the
  guards and epoch evaluation, reverts params (live, through `reflex/params.ts`) and skills (by source
  snapshot), and raises `rethink` at the planner.

Built in ROADMAP P3.
