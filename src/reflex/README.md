# src/reflex — deterministic reflex layer

Millisecond-latency survival and combat rules over adapter events (`damaged`, `stat_changed`,
`died`) and a periodic threat scan. No LLM, no Minecraft vocabulary (lint-enforced), opaque ids
only. Built in P1. Three kinds of content, kept in separate files/folders:

- `params.ts` — ONE typed schema of tunable numbers (`ReflexParams`, `REFLEX_PARAM_SCHEMA` with
  bounds and steps). `applyParamPatch` validates and clamps; `ReflexParamStore` is the mutable
  holder the optimizer (P4) and the ratchet (P3) will set through. Nothing else mutates a param.
- `rules/` — one reactive rule per file, each a small state machine returning an INTENT (an action
  request + priority + hold), never acting itself:
  - `flee-under-damage` — the day-one reflex: a heavy hit, or enough damage inside the sliding
    window, → run away from the attributed source (backwards otherwise).
  - `flee-low-vital` — the LEARNED refinement: inert until the mortality anchor is confident, then
    flees when that `stat_N` drops low (ADR-017).
  - `avoid-radius` — on scan, step away from entity types tagged `threat`.
  - `engage-retreat` — on scan, attack a lone tagged threat while damage taken is under budget;
    retreat when over budget or outnumbered.
  - Priorities (`rule.ts`): flee 40 > retreat 30 > engage 20 > avoid 10. Engage must outrank avoid
    or it can never fire (a threat close enough to engage is inside the avoid radius too).
- `invariants/` — the two HARD survival rules, fixed and unit-tested (ADR-007):
  - `lethal-contact` — a block type tagged `lethal-contact` is impassable, `harmful-contact` costs
    extra. Derived into `NavigationCosts` and pushed into the body's pathfinder on every tag change.
  - `underfoot` — never `break` the voxel the body stands on.
  - `guard` — a frozen `GameAdapter` decorator that refuses the forbidden requests before they reach
    the body. The composition root hands everything above the body the GUARDED adapter.
- `reflex-layer.ts` — the wiring: learns from every event (memory), pushes the cost table,
  arbitrates intents (highest priority wins; a running intent keeps the body for its hold), and
  dispatches with `preempt: true` without ever awaiting inside the listener.
- `flee-point.ts` — pure geometry shared by the rules (where to run, the damage window).

## No day-one mortality anchor

The agent is **not** told which `stat_N` is its life (ADR-017). So the flee rule cannot start out
watching a known health bar. Instead it reacts to the **`damaged` event itself** — damage is
perceivable like pain, even without knowing which stat is fatal. The anchor — **which `stat_N`
depleting means death** — is learned by `src/memory/mortality.ts` from `statsAtDeath` across deaths
and only then consulted by `flee-low-vital`. Early runs lack it; expect more early deaths.

Hazard identity is learned the same way (`src/memory/hazard-learning.ts`), so the invariants stay
game-agnostic: nothing here knows what `block_142` is, only that it killed us.
