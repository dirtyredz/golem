# src/reflex — deterministic reflex layer

Millisecond-latency survival and combat rules over adapter events (`damaged`, `stat_changed`,
tick-rate threat scan). No LLM, no Minecraft vocabulary. Two kinds of content, kept in separate
folders:

- `params.ts` — one typed schema of tunable numbers (flee threshold, avoid radius, hazard path-cost
  penalty, jump-vs-around bias). Only `src/optimizer/` and `src/learning/` set them.
- `rules/` — one reactive rule per file (flee-under-damage, avoid-radius, engage/retreat).
- `invariants/` — hard survival rules: never path through a block tagged `lethal-contact`, never
  remove the block underfoot. Fixed, tested, version-controlled; the agent may propose a diff but
  no runtime path can overwrite them.

## No day-one mortality anchor

The agent is **not** told which `stat_N` is its life (ADR-017). So the flee rule cannot start out
watching a known health bar. Instead it reacts to the **`damaged` event itself** — damage is
perceivable like pain, even without knowing which stat is fatal: repeated or heavy `damaged` events
→ retreat. That gives the reflex something to act on from day one.

The specific anchor — **which `stat_N` depleting means death** — is a **learned parameter**,
discovered by correlating stat depletion with the `died` event (`statsAtDeath` names the vitals at
each death) and supplied back to the reflex/optimizer as a lesson (fits the `src/memory/` +
`src/optimizer/` model). Early runs lack this anchor, so expect more early deaths — that is accepted
and is itself a small QA signal: does the game teach mortality?

Hazard identity is learned the same way (a tag in `src/memory/` set from the first damage event), so
the rules stay game-agnostic. Lands in ROADMAP P1.
