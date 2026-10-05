---
id: dk-afc2a53d
type: task
created: 2026-09-22
status: todo
since: 2026-09-22
area: mc
priority: P2
rank: t
parent:
fixes: []
blocked_by: []
relates: []
---
# Split EventBridge: new event families go in sibling files

From docs/BACKLOG.md (Structural review — P1/P2 findings (2026-09-22 baseline))

- **[P2]** `src/mc/events.ts:1-294` — confirms existing tracked debt (see STRUCTURE.md `##
  Structural debt`): `EventBridge` carries vitals coalescing, damage attribution, entity/block/
  inventory bridging and the string audit in one 294-line class. Both a Claude lens and Codex
  confirmed it is real and has not shrunk. **Direction:** the next event family goes in a sibling
  file the bridge composes, not the switch.
