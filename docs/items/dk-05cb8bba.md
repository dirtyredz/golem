---
id: dk-05cb8bba
type: task
created: 2026-10-05
status: todo
since: 2026-10-05
area: reflex
priority: P2
rank: zzzzzzzzzn
parent:
fixes: []
blocked_by: []
relates: []
---
# Decide whether reflex bounds entity events by volume like block_changed

From docs/BACKLOG.md (Known issues)

- **Entity events are unbounded by volume.** `entity_appeared` / `entity_left` fire for every entity
  the server tracks (its view distance), while `block_changed` is bounded to the max observation
  volume. Decide in P1 whether reflex wants the same bound on entities (needs a per-tick in/out
  scan) or keeps the wider "heard it coming" range.
