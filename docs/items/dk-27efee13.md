---
id: dk-27efee13
type: task
created: 2026-10-05
status: todo
since: 2026-10-05
area: research
priority: P2
rank: zzt
parent:
fixes: []
blocked_by: []
relates: []
---
# Decide how to attribute block-contact hazards from beside or below

From docs/BACKLOG.md (Open questions)

- **[P2] Block-contact attribution has blind spots.** The body attributes a non-entity hit to the
  voxel it occupies (solid first, else feet). Hazards that hurt from BESIDE or BELOW (a cactus, a
  magma block underfoot, a fall) stay `unattributed` and unlearned. `damage_event` also carries an
  optional `sourcePosition` (explosions) that is not used yet. Decide whether "the block I am
  standing on" is a second, weaker attribution (risk: fall damage tags the ground) or whether these
  are simply lessons the planner distils (P2/P4).
