---
id: dk-08cfab6e
type: task
created: 2026-10-05
status: done
since: 2026-10-05
area: optimizer
priority: P2
rank: zzzz
parent:
fixes: []
blocked_by: []
relates: []
---
# Full fitness function

From docs/BACKLOG.md (Dashboard emissions (P7 needs these — the agent modules must produce them))

- **[P4] Full fitness function — DONE (ADR-030).** `src/optimizer/fitness.ts` is the weighted
  progress/novelty/effort fitness, reusing `src/learning/fitness.ts` for the survival half. **Open:**
  the ratchet's revert-on-regression still reads the _minimal_ deaths-based signal (the safety net),
  while the optimizer's rich fitness drives the search direction — a deliberate split (ADR-030). If a
  future run shows the deaths-only revert is too coarse, feed the rich score into
  `regression.ts` too.
