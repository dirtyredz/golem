# BACKLOG — open questions and deferred work

Priorities: **P0** blocks the next phase · **P1** should land in the phase named · **P2** someday.
As of 2026-09-18 nothing is built; this is the trough of decisions the proposal did not settle.

## Open questions

- **[P0, decide in P0] What does "on-screen information" include?** The naive-player principle is
  "if a first-time human player sees it, the agent may see it, relabeled." Decide per affordance:
  the unlocked recipe book (yes, relabeled), item tooltips (probably), advancement toasts (text
  stripped, event kept?), death-message cause (kept as an ID, text stripped). Record each ruling in
  `docs/DECISIONS.md`.
- **[P0, decide in P0] Which Minecraft version is the rig?** Proposed 1.21.4 (see
  `docs/GOTCHAS.md`); confirm pathfinder / pvp / hawkeye all behave on it before P1.
- **[P1] Which invariants are truly game-agnostic?** "Never remove the block underfoot" assumes
  gravity and diggable ground; flag any invariant that would not hold in EvilEye.
- **[P1] Fitness function shape.** Survival time, deaths/hour, goal progress, resource delta — how
  weighted, and how to keep the optimizer from learning "stand still in a hole."
- **[P2] Adapter wire protocol.** In-process interface for Mineflayer is fine; EvilEye needs a
  socket. Define the wire format (JSON over WebSocket?) early enough that `src/mc/` can be tested
  through it too, so the two implementations cannot drift.
- **[P2] Does relabeling leak through structure?** Numeric IDs are permuted, but counts, drop
  tables, and spawn patterns are still Minecraft's. Decide whether that is acceptable (a human also
  sees the structure) or whether the probe should report a "prior-leak" estimate.
- **[P5] Ground-truth source for calibration.** `minecraft-data` gives drops and recipes; entity
  behaviour (explodes, ranged, flees) needs a hand-written table.

## Deferred work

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
  exposed.

## Known issues

- None — no code yet. The dependency notes in `docs/GOTCHAS.md` are the closest thing.
