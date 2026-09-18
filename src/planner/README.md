# src/planner — LLM planner

The only module that spends tokens. Event-driven (goal reached / skill failed / novel ID / periodic
reflection), never per tick. Assembles a fresh, fixed-budget prompt each call: cached system prompt

- skill signatures, live snapshot from the adapter, current goal + last N failures, top-K retrieved
  skills and lessons from `src/memory/`. Authors and repairs skills against the adapter API; proposes
  (never sets) new reflex rules or param dimensions.

Hard invariant: the LLM client is constructed with **no** web, fetch, filesystem, shell, or
decompile tools. A test must assert the tool list is exactly the skill-authoring set.

Planned files: `triggers.ts`, `prompt.ts` (pure function of snapshot/goal/retrieved → prompt),
`routing.ts` (Haiku/Sonnet default, Opus on hard-moment trigger), `author.ts`, `reflect.ts`.
Lands in ROADMAP P2.
