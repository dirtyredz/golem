# src/adapter — world-abstraction / label-stripping adapter

The game-agnostic contract everything above it is written against, and the boundary that makes
Minecraft an honest benchmark. Defines:

- **Observations** — snapshot types with opaque IDs only (`entity_7`, `block_142`, `item_289`),
  plus the numbers a human player sees (health, hunger, coordinates, light, time of day).
- **Actions** — primitives: `goto`, `attack`, `aim`, `dig`, `place`, `use`, inventory ops.
- **Events** — `damaged`, `health`, `death`, `respawn`, entity/block appear/vanish.
- **Relabeling table** — a random permutation persisted per world in `data/runtime/`, stable across
  sessions and deaths. Every string channel (names, chat, death messages, toasts, biomes, recipes)
  is filtered or relabeled here.

`src/mc/` implements this contract today; an EvilEye in-engine harness implements it later, and
the wire format is specified here (BACKLOG). Only `src/probe/` and `src/watch/` may resolve an
opaque ID back to a real name. Lands in ROADMAP P0.
