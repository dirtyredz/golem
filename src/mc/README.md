# src/mc — Minecraft body (Mineflayer implementation of the adapter)

The only module that imports `mineflayer`, `mineflayer-pathfinder`, `mineflayer-pvp`, and
`minecrafthawkeye`, and the only place Minecraft vocabulary exists. Implements the
`src/adapter/` contract: connection and reconnect at a pinned version, auto-respawn, world queries
feeding the relabeled snapshot, and the action primitives — `goto` via pathfinder (A\*; learned
hazard blocks pushed into the movement-cost table), `attack` via pvp, `aim` via hawkeye, plus
dig/place/use/inventory.

## Instinct list

Hand-coded Minecraft-specific hazards the agent is spared from learning. Each entry weakens the
benchmark and will not transfer to EvilEye.

- (none)

Lands in ROADMAP P0–P1.
