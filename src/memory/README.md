# src/memory — external memory

Everything the agent remembers lives here, on disk, **outside** the prompt. Three layers:

- **Episodic** — append-only outcome log, `outcome-log.ts` (`data/runtime/<worldId>/outcome-log.jsonl`):
  a common envelope `{seq, tick, wallClock}` + a discriminated `kind` union (`decision`, `skill_run`,
  `lesson`, `discovery`, mirrored `died`/`respawned`). **This is the dashboard's contract** (ADR-024).
  Append-only JSONL, monotonic `seq` across restarts, `flush()` appends the tail only. Queried by the
  ratchet, optimizer, probe, and retrieval; kept in memory for retrieval + the live tail but **never
  loaded wholesale into a prompt** (retrieval returns bounded top-K). **Built, P2.**
- **Semantic** — distilled lessons (`lessons.ts`: opaque text + confidence + supersedes, folded into
  `memory.json` version 2) produced by planner reflection, plus the learned tags built in P1:
  - `tags.ts` — `TagStore`: `harmful-contact` / `lethal-contact` on block types, `threat` on entity
    types, each with evidence counts and ticks. Read face `TagReader` is what reflex gets.
  - `hazard-learning.ts` — event → tag: an attributed `damaged` tags the block harmful or the entity
    a threat; a `died` attributed to a block tags it lethal **only if that block already hurt the
    agent on an earlier tick** (a one-shot death cannot tag the plant it happened to stand in).
    Unattributed hits teach nothing.
  - `mortality.ts` — `MortalityLearner`: correlates `statsAtDeath` across deaths into the fatal-stat
    anchor (ADR-017); no anchor before two deaths.
  - `store.ts` — `<dataDir>/<worldId>/memory.json` (tags + mortality + lessons; version 2, version-1
    files still load), flushed on the shutdown seam and a timer.
- **Retrieval** — `retrieval.ts`: top-K keyword retrieval over lessons / skill signatures for a goal
  (opaque-id + word overlap). Vector retrieval is deferred to P4 (`docs/BACKLOG.md`). **Built, P2.**

Opaque IDs only; this module has no access to the relabeling table (lint-enforced). Compaction in
P4.
