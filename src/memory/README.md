# src/memory — external memory

Everything the agent remembers lives here, on disk, **outside** the prompt. Three layers:

- **Episodic** — append-only outcome log (`data/runtime/`): every goal, skill run, death, revert.
  Queried by the ratchet, optimizer, probe, and retrieval; never loaded wholesale.
- **Semantic** — distilled lessons produced by planner reflection, plus learned hazard/affordance
  tags on opaque IDs (`block_142: lethal-contact`). Reflection compacts a window of raw events into
  lessons and then drops the raw window from the retrievable set.
- **Retrieval** — top-K skills + lessons for a query (keyword first, vector later), returned to the
  planner as a fixed-size block.

Opaque IDs only; this module has no access to the relabeling table. Lands in ROADMAP P1 (tags) and
P2 (log, lessons, retrieval); compaction in P4.
