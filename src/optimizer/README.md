# src/optimizer — parameter tuning, no LLM

Reads the outcome log from `src/memory/`, scores each param-set epoch with a fitness function
(survival time, deaths/hour, goal progress, resource delta), and searches `src/reflex/params.ts`
values: bandit over discrete candidates first, hill-climb on continuous values, evolutionary only if
the dimension count warrants it. Writes to the **candidate** slot in `src/learning/`, never
directly to live params. The planner proposes new dimensions; this module sets the numbers.

Planned files: `fitness.ts`, `bandit.ts`, `hillclimb.ts`. Lands in ROADMAP P4.
