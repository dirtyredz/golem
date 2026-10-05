---
id: dk-ffa1514d
type: feature
created: 2026-10-05
status: todo
since: 2026-10-05
area: dashboard
priority: P2
rank: zzzzw
parent:
fixes: []
blocked_by: []
relates: []
---
# Emit live stat_sample records for the Vitals panel

From docs/BACKLOG.md (Dashboard emissions (P7 needs these — the agent modules must produce them))

- **[P7] Live sample lane — cost half done, vitals still open.** The dashboard (a file reader) now
  derives the cumulative-`costUsd` half of `stat_sample` from `decision` records
  (`src/dashboard/server/cost-sample-source.ts`, ADR-026). The **current vitals + resource counts**
  half is not in the log and cannot be read from a file, so it needs George (the composition root) to
  emit periodic `stat_sample` records off the live adapter snapshot + running cost counter; decide the
  cadence there. Until then the Vitals panel shows a clean "waiting for the live lane" state.
