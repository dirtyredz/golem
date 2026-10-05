---
id: dk-0bde56bb
type: idea
created: 2026-10-05
status: todo
since: 2026-10-05
area: dashboard
priority: P2
rank: zzzzzzzzn
parent:
fixes: []
blocked_by: []
relates: []
---
# Decide how a public dashboard deployment would work

From docs/BACKLOG.md (Deferred work)

  - **[P2] Public deployment — undecided, not designed.** George runs on the owner's PC and the
    owner does not want an inbound tunnel open, so if a public dashboard is ever wanted it would
    be a **push-to-hosted** model (George pushes its emissions to a hosted store that a hosted
    dashboard reads), not inbound to the PC. The read-only hygiene in the reader keeps that door
    open; nothing else presumes it.
