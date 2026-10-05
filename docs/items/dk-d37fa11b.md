---
id: dk-d37fa11b
type: task
created: 2026-10-05
status: todo
since: 2026-10-05
area: memory
priority: P2
rank: zt
parent:
fixes: []
blocked_by: []
relates: []
---
# Wire a live reflection-compaction job

From docs/BACKLOG.md (Open questions)

- **[P4] Wire a live reflection-compaction job.** The mechanism is built (`memory/compaction.ts` +
  `OutcomeLog.prune`), but nothing calls it on a live run yet. Add a slow periodic pass (behind the
  ratchet's/optimizer's active seq windows) that runs `compactInto`, ideally with a planner-backed
  distiller for richer lessons (the seam takes an injected `Distiller`; the default is non-LLM).
