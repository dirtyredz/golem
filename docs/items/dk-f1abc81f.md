---
id: dk-f1abc81f
type: task
created: 2026-10-05
status: todo
since: 2026-10-05
area: research
priority: P2
rank: zz
parent:
fixes: []
blocked_by: []
relates: []
---
# Decide how a kill the agent caused is reported (entity_left)

From docs/BACKLOG.md (Open questions)

- **[P2] `entity_left` on kill.** The contract reports `removed` vs `out_of_range` only. Decide
  whether a kill the agent caused deserves its own observed effect (a human sees the death
  animation) or whether `removed` right after `attack` is enough signal. P1 data point: a melee
  `attack` that kills resolves `done` with `entity_left` in its effects; one that times out with
  the target alive resolves `failed / timeout`, so the outcome is already distinguishable.
