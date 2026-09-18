# src/learning — the ratchet

The part of the agent that survives death. Lives in the Node process and on disk, never in the
avatar. Every mutable thing (a skill file, a param set) has exactly two versions: **last-good** and
**candidate**. Mutations from the planner and optimizer always target the candidate.

- `versions.ts` — last-good/candidate storage and promotion (explicit, logged).
- `regression.ts` — after each evaluation epoch: deaths/hour up beyond threshold, or no progress
  since change N → revert to last-good and log why.
- `spiral.ts` — death-spiral guard: K consecutive net-negative respawns → force-revert every
  candidate and raise `rethink` to the planner.

The agent may not edit this module at runtime. Lands in ROADMAP P3.
