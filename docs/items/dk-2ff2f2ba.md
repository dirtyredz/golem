---
id: dk-2ff2f2ba
type: feature
created: 2026-10-05
status: todo
since: 2026-10-05
area: runner
priority: P1
rank: y
parent:
fixes: []
blocked_by: []
relates: []
---
# Tray also starts and opens the dashboard

From docs/BACKLOG.md (Deferred work)

- **[P1/P7, post-merge] Tray also starts + opens the dashboard.** Owner wants `npm run tray` to
  launch the dashboard alongside George: spawn it as a SECOND managed child
  (`npm --prefix src/dashboard start`), add an "Open dashboard" menu item, auto-open the browser to
  `DASHBOARD_PORT`, tear it down on Stop/Quit; read `DASHBOARD_HOST` / `DASHBOARD_PORT` /
  `VIEWER_PORT` / `DASHBOARD_VIEWPORT_URL` from `.env` (as the tray already reads `VIEWER_PORT`). The
  dashboard session guarantees a clean prod `start` + one-time `ci`+`build`, and makes `start` fail
  loudly if the client isn't built so the tray can surface it. BLOCKED until `feat/p0-george-runner`
  and `feat/dashboard-observability` are both merged to `main` (the dashboard only lives on the other
  branch). Split: the runner/tray owns process orchestration, the dashboard session owns internals.
