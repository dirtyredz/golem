---
id: dk-dc4c2dd9
type: feature
created: 2026-10-05
status: todo
since: 2026-10-05
area: probe
priority: P2
rank: zzzzn
parent:
fixes: []
blocked_by: []
relates: []
---
# Emit structured discovery records from the probe

From docs/BACKLOG.md (Dashboard emissions (P7 needs these — the agent modules must produce them))

- **[P5] Structured discovery output.** `src/probe/` emits the QA **report** as prose; the Stats
  panel needs a machine-readable `discovery` record too (category, discovered/total, first-discovery
  tick, deaths-to-discover) so discovery-rate can be plotted, not just read.
