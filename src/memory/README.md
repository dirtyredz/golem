# src/memory — external memory

Everything the agent remembers lives here, on disk, **outside** the prompt. Three layers:

- **Episodic** — append-only outcome log (`data/runtime/`): every goal, skill run, death, revert.
  Queried by the ratchet, optimizer, probe, and retrieval; never loaded wholesale. (P2.)
- **Semantic** — distilled lessons produced by planner reflection (P2), plus the learned tags built
  in P1:
  - `tags.ts` — `TagStore`: `harmful-contact` / `lethal-contact` on block types, `threat` on entity
    types, each with evidence counts and ticks. Read face `TagReader` is what reflex gets.
  - `hazard-learning.ts` — event → tag: an attributed `damaged` tags the block harmful or the entity
    a threat; a `died` attributed to a block tags it lethal **only if that block already hurt the
    agent on an earlier tick** (a one-shot death cannot tag the plant it happened to stand in).
    Unattributed hits teach nothing.
  - `mortality.ts` — `MortalityLearner`: correlates `statsAtDeath` across deaths into the fatal-stat
    anchor (ADR-017); no anchor before two deaths.
  - `store.ts` — `<dataDir>/<worldId>/memory.json`, flushed on the shutdown seam and a timer.
- **Retrieval** — top-K skills + lessons for a query (keyword first, vector later). (P2.)

Opaque IDs only; this module has no access to the relabeling table (lint-enforced). Compaction in
P4.
