# src/skills — skill library runtime

Loads, indexes, and executes the JS skills the planner authors into `data/skills/`. A skill is a
plain ESM module (`<id>.mjs`) exporting `{ signature, run }`, where `run` is
`async (world, ctx, args) => { status, detail }` written against the **adapter** API (never
Mineflayer, never a game name). Only the signature (id, args, description, preconditions) enters the
planner's prompt; the body is executed, not read. **Built in P2.**

| File           | Responsibility                                                                                                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signature.ts` | The skill contract (`SkillModule`, `SkillContext`, `SkillResult`, `SkillSignature`) and the `SignatureIndex` (register / look up / list signatures / expose retrievables). `signatureLine` renders the cached prompt block.                       |
| `loader.ts`    | `loadSkills(dir)` imports every `*.mjs` into an index (validates shape); `writeSkill(dir, id, code, index)` writes an authored skill and imports it back (cache-busted, so a repair rewrite is re-read); `readSkillSource` for the repair prompt. |
| `executor.ts`  | `executeSkill(module, opts)` — the sandbox: a HARD timeout + external-cancel signal + catch-all, handing the skill only the adapter and a small `ctx`. Reports `done` / `failed` / `cancelled` with a reason and `durationMs`.                    |
| `retry.ts`     | `runWithRepair(...)` — the Voyager loop's mechanics: run → on failure package `{previousCode, outcome, freshSnapshot}` and call an injected `repair` callback for new code → rewrite → retry up to a bound. Surfaces each attempt via `onRun`.    |

## The sandbox is not VM isolation

A skill must call the live, in-process adapter, so it cannot run behind an IPC/worker boundary. The
executor bounds it three ways: it receives only the adapter + `ctx` (log, abort signal, abortable
`sleep`) — no fs, no require, no clock; a hard timeout aborts a cooperative skill (one that awaits and
checks `ctx.signal`) and abandons an uncooperative one; and the adapter it is handed is the **guarded**
one (`reflex/invariants/guard.ts`), which is the real safety boundary — a rogue skill still cannot
break underfoot or path into a lethal voxel. True worker/VM isolation is a BACKLOG item.

## Authoring and the repair loop

The planner authors skills via its `author_skill` tool; `loop.ts` writes the code with `writeSkill`
and runs it under `runWithRepair`. On failure the planner's `repairSkill` (an LLM call using the same
clean tool set) produces corrected code, which is rewritten to the same id and retried. Authored
skills land in `data/skills/` (version-controlled, one file per skill), distinct from `data/runtime/`.

`data/skills/wander.mjs` is a hand-written **bootstrap** skill (interface-level only — no game
knowledge, ADR-012): observe, pick a reachable open spot ahead, navigate. It is the seed the planner
can select on turn one and the shape it authors against.
