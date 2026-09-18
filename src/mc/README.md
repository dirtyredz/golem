# src/mc — Minecraft body (Mineflayer implementation of the adapter)

The only module that imports `mineflayer`, `mineflayer-pathfinder`, `mineflayer-pvp`, and
`minecrafthawkeye`, and the only place Minecraft vocabulary exists. Implements the
`src/adapter/` contract and is the only module that holds a `LabelMinter`: every real name is
minted at the edge (`perception.ts`) before it appears in a snapshot, event, or result.

One file per responsibility (P0):

| File                    | Responsibility                                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.ts`             | The `MC_*` / `DATA_RUNTIME_DIR` env keys → `McConfig`. Version is passed explicitly, never auto-detected.                                                                             |
| `session.ts`            | Connect as George at the pinned version, load the three plugins, reconnect on `end`/`kicked` (5 s → 60 s backoff), auto-respawn. Owns "is there a body right now".                    |
| `world-id.ts`           | `worldId = sha256(host:port:version:hashedSeed:dimension)[0..16]` from the login packet; the label table is keyed by it.                                                              |
| `handles.ts`            | Session-scoped `e<N>` entity handles (never the game's entity ids).                                                                                                                   |
| `perception.ts`         | Game state → opaque readings: the three vitals (health/food/oxygen as bounded `stat_N`, none marked life), entity/self/block attrs, item stacks, equipment.                           |
| `observe.ts`            | The bounded `Snapshot`: 16×8×16 half-extent default (24×12×24 max), ≤32 entities, ≤512 exposed-face blocks, nearest first.                                                            |
| `actions.ts`            | `navigate` (pathfinder, locomotion only — no digging/scaffolding), `move`, `look`, `wait`, `stop`, `respawn`; everything else `failed/unsupported`. One action at a time; preempt.    |
| `events.ts`             | Bot events → `session`, `died`/`respawned`, `damaged` (from `damage_event`), `stat_changed` (coalesced per tick), `entity_appeared`/`entity_left`, `block_changed`, `action_result`.  |
| `capabilities.ts`       | The declaration: P0 actions/events only, opaque stats, `teaching.text: false`.                                                                                                        |
| `mineflayer-adapter.ts` | Composition: the `GameAdapter` class and `createMineflayerBundle()` → `{ agent, groundTruth, body, labels }`. `body` is the privileged hook `src/watch/` attaches the viewer through. |

P1 adds `attack` (pvp), ranged `attack` (hawkeye), `break` / `place` / `interact` / inventory
actions, containers and combine surfaces in the HUD, structured teaching, and the learned-hazard
cost table on the pathfinder's `Movements`.

## Instinct list

Hand-coded Minecraft-specific hazards the agent is spared from learning. Each entry weakens the
benchmark and will not transfer to EvilEye.

- (none)
