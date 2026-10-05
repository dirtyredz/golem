---
id: dk-22e78dcb
type: bug
created: 2026-09-22
status: todo
since: 2026-09-22
area: mc
priority: P0
rank: w
parent:
fixes: []
blocked_by: []
relates: []
---
# Make the string audit fail closed at every adapter exit

From docs/BACKLOG.md (Structural review — P0s (BLOCKING, 2026-09-22 baseline))

- **[P0] `src/mc/events.ts:84` and `src/mc/mineflayer-adapter.ts:145`** — the string audit is
  FAIL-OPEN: it logs a detected raw string and still emits the event / returns the snapshot
  unchanged. **Why:** the first unexpected game string reaches memory and the planner before the
  warning can protect benchmark validity. **Direction:** make every adapter exit fail closed by
  rejecting or dropping leaky events and observations, and apply the same guard to `inspect` and
  action results.
