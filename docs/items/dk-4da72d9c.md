---
id: dk-4da72d9c
type: task
created: 2026-10-05
status: done
since: 2026-10-05
area: dashboard
priority: P2
rank: zzzzzzzy
parent:
fixes: []
blocked_by: []
relates: []
---
# Reconcile dashboard model with the memory record schema

From docs/BACKLOG.md (Deferred work)

  - **[P7] Reconcile `src/dashboard/model/` with `src/memory/`'s real record schema — DONE
    (ADR-026).** The schema was split into `src/memory/outcome-log-types.ts` (pure types) and
    `model/payloads.ts` now **re-exports** the real `DecisionPayload` / `SkillRunPayload` /
    `LessonPayload` / `DiscoveryPayload` / `DiedPayload` / `RespawnedPayload` (no re-declaration, so
    no drift). The old `ASSUMPTION`s resolved against the real types: `decision` gained `hard` and a
    `bootstrap` trigger and its `skill` is nullable; `skill_run.args` is `unknown`; `discovery` uses
    `firstTick`/`deathsToDiscover` as non-null numbers. `revert` was reconciled the same way once
    `src/learning/` emitted it (P3, ADR-027); only `throughput` stays dashboard-forward until
    `src/optimizer/` (P4) emits it.
