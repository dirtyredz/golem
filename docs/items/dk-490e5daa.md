---
id: dk-490e5daa
type: task
created: 2026-10-05
status: todo
since: 2026-10-05
area: dashboard
priority: P2
rank: zzzzzzzzzy
parent:
fixes: []
blocked_by: []
relates: []
---
# Exercise dashboard panels live and add dashboard unit tests

From docs/BACKLOG.md (Known issues)

- **Dashboard real-data wiring live-verified (2026-09-18, ADR-026):** a short George run against the
  local 1.21.4 server (workspace-scoped key, real Haiku calls) wrote
  `data/runtime/25bf77081890afec/outcome-log.jsonl` (8 `decision` + 7 `skill_run` records, real
  goals/skills/token cost) and a 62-entry `labels.json`. The dashboard auto-discovered that world and
  served it: `GET /api/log` returned the 15 real records, `GET /api/groundtruth` the 62-entry legend
  (`stat_4527 = health`), the SSE stream replayed records + the derived cost `stat_sample` lane
  (cumulative `costUsd`), the client shell served, and non-GET returned 405. **Not yet exercised
  live:** the Vitals panel with real vitals (needs the George `stat_sample` emission above), the
  Decisions/Logs `revert` panel with real reverts (the emitter is now built in P3 but no live run has
  produced a revert yet), and the Stats `discovery`/`throughput` panels (probe/optimizer emitters
  unbuilt — they render empty). No unit tests in the dashboard package yet (no test runner there).
