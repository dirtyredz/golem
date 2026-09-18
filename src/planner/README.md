# src/planner — LLM planner

The only module that spends tokens, and the only importer of the Anthropic SDK. Event-driven (goal
reached / skill failed / novel id / periodic reflection), **never per tick**. Each call assembles a
fresh, fixed-budget prompt: cached system frame + skill signatures, a live snapshot, the current goal

- last N failures, and top-K retrieved lessons from `src/memory/`. It authors and selects skills
  against the adapter API and accounts for what every call cost. **Built in P2.**

| File          | Responsibility                                                                                                                                                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client.ts`   | The Anthropic client and the **closed, frozen skill-authoring tool set** (`use_skill`, `author_skill`) — no external-knowledge tools, asserted at construction (ADR-009/ADR-022). The benchmark invariant lives here. Optional `anthropic-workspace-id` header for org-scoped keys. |
| `prompt.ts`   | `assemblePrompt` / `assembleRepairPrompt` — **PURE, bounded** functions of (snapshot, goal, retrieved, signatures) → prompt (ADR-006). Every input is capped; there is no history parameter. Must stay pure.                                                                        |
| `pricing.ts`  | Model-id → per-MTok rates; `computeCost(model, usage)` → the `{input, output, cached}` + `costUsd` on every `decision` record. Unknown model → conservative over-estimate, flagged.                                                                                                 |
| `triggers.ts` | Novelty tracking (`NoveltyTracker`) and hard-moment classification (`isHardMoment`, ≥3 consecutive failures); the reflection cadence constant. The loop owns the timers.                                                                                                            |
| `planner.ts`  | `Planner.decide()` — assemble → route model (default/hard) → call the LLM with exactly the clean tool set (`tool_choice: any`) → parse the one tool call → produce a `decision` payload. `repairSkill()` is the Voyager repair call.                                                |
| `loop.ts`     | The event-driven agent control loop that replaced the P0 walk: observe → decide → run the skill (with the Voyager repair loop for authored skills) → emit records → chain the next cycle. Death aborts the running skill; respawn restarts.                                         |

## Hard invariants

- **The LLM client is constructed with no external-knowledge tools** — only skill authoring. Enforced
  in code and by `test/planner-tools.test.ts` (ADR-022, `docs/GOTCHAS.md`). A prompt-level rule is a
  request; an absent tool is a fact.
- **The prompt is a pure, bounded function.** No run history is appended, ever (ADR-006). Context per
  call is ~constant regardless of how long George has been alive.

## Model routing (ADR-008/ADR-023)

Default `PLANNER_MODEL` (env; `claude-haiku-4-5-20251001`) for routine decisions; escalate to
`PLANNER_HARD_MODEL` (env; `claude-sonnet-5`) on a hard moment (repeated failure). Both read from env
at composition — never hard-coded. Prompt caching on the stable system+signatures prefix keeps
per-call cost flat.
