# src/skills — skill library runtime

Loads, indexes, and executes the JS skills the planner authors into `data/skills/`. A skill is
`async (world, ctx, args) => Outcome`, written against the **adapter** API (never Mineflayer), plus
reflex primitives. Only the signature (name, args, description, preconditions) enters the prompt;
the body is executed, not read. Runs each skill in a sandbox with a timeout while the reflex layer
stays live; on failure returns the error + a fresh snapshot for the Voyager rewrite loop.

Planned files: `loader.ts`, `executor.ts`, `signatures.ts`, `retry.ts`. Lands in ROADMAP P2.
