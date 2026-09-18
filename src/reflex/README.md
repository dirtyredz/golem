# src/reflex — deterministic reflex layer

Millisecond-latency survival and combat rules over adapter events (`damaged`, `health`, tick-rate
threat scan). No LLM, no Minecraft vocabulary. Two kinds of content, kept in separate folders:

- `params.ts` — one typed schema of tunable numbers (flee threshold, avoid radius, hazard path-cost
  penalty, jump-vs-around bias). Only `src/optimizer/` and `src/learning/` set them.
- `rules/` — one reactive rule per file (flee-at-health, avoid-radius, engage/retreat).
- `invariants/` — hard survival rules: never path through a block tagged `lethal-contact`, never
  remove the block underfoot. Fixed, tested, version-controlled; the agent may propose a diff but
  no runtime path can overwrite them.

Hazard identity is learned (a tag in `src/memory/` set from the first damage event), so the rules
stay game-agnostic. Lands in ROADMAP P1.
