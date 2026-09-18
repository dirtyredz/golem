# src/mc — Minecraft body (Mineflayer implementation of the adapter)

The only module that imports `mineflayer`, `mineflayer-pathfinder`, `mineflayer-pvp`, and
`minecrafthawkeye`, and the only place Minecraft vocabulary exists. Implements the
`src/adapter/` contract and is the only module that holds a `LabelMinter`: every real name is
minted at the edge (`perception.ts`) before it appears in a snapshot, event, or result.

One file per responsibility:

| File                    | Responsibility                                                                                                                                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `config.ts`             | The `MC_*` / `DATA_RUNTIME_DIR` env keys → `McConfig`. Version is passed explicitly, never auto-detected.                                                                                                                                                                                                          |
| `session.ts`            | Connect as George at the pinned version, load the three plugins, reconnect on `end`/`kicked` (5 s → 60 s backoff), auto-respawn. Owns "is there a body right now".                                                                                                                                                 |
| `world-id.ts`           | `worldId = sha256(host:port:version:hashedSeed:dimension)[0..16]` from the login packet; the label table is keyed by it.                                                                                                                                                                                           |
| `handles.ts`            | Session-scoped `e<N>` entity handles (never the game's entity ids).                                                                                                                                                                                                                                                |
| `perception.ts`         | Game state → opaque readings: the three vitals (health/food/oxygen as bounded `stat_N`, none marked life), entity/self/block attrs, item stacks, equipment.                                                                                                                                                        |
| `observe.ts`            | The bounded `Snapshot`: 16×8×16 half-extent default (24×12×24 max), ≤32 entities, ≤512 exposed-face blocks, nearest first.                                                                                                                                                                                         |
| `events.ts`             | Bot events → `session`, `died`/`respawned`, `damaged` (from `damage_event`: attacking entity, else the solid/occupied CONTACT block, else unattributed), `stat_changed` (coalesced), `entity_appeared`/`entity_left`, `block_changed`, `inventory_changed`, `action_result`. Runs the string audit on every event. |
| `string-filter.ts`      | The string channel's last line of defence: `findRawStrings` (audit of anything crossing the boundary — logged as `STRING LEAK`) and `relabelText` (for `teaching.text`, off on the rig).                                                                                                                           |
| `capabilities.ts`       | The declaration: supported actions/events, opaque stats, `teaching.text: false`.                                                                                                                                                                                                                                   |
| `mineflayer-adapter.ts` | Composition: the `GameAdapter` class (incl. `setNavigationCosts`) and `createMineflayerBundle()` → `{ agent, groundTruth, body, labels }`. `body` is the privileged hook `src/watch/` attaches the viewer through.                                                                                                 |
| `actions/dispatcher.ts` | One action at a time; queue / `preempt` / `stop`; observed-effects window; per-kind default timeouts. Dispatches to the modules below; anything else `failed/unsupported`.                                                                                                                                         |
| `actions/cancel.ts`     | `CancelSignal`, `Cancelled` / `Failed`, cancellable `sleep` — shared by the dispatcher and the action modules.                                                                                                                                                                                                     |
| `actions/navigation.ts` | The pathfinder `Movements` table: locomotion only, **no built-in hazard avoidance** (see below), and `applyCosts` — where the agent's opaque `NavigationCosts` become registry ids in `blocksToAvoid` / a step-penalty map. Also handed to pvp.                                                                    |
| `actions/combat.ts`     | `attack`: melee via `mineflayer-pvp` (resolves when the target is gone), ranged via `minecrafthawkeye` `oneShot` (falls back to melee with no launcher in the inventory).                                                                                                                                          |
| `actions/manipulate.ts` | `break` (dig), `place` (against a face, optional slot), `interact` (block / entity), `use_held` (hold use for a duration), `select` (hotbar switch or move-to-hand). Reach-checked.                                                                                                                                |

Still unsupported: `combine`, `equip`, `drop`, `transfer`, `collect`, `close` (containers and
combine surfaces in the HUD), and structured teaching.

## Instinct list

Hand-coded Minecraft-specific hazards the agent is spared from learning. Each entry weakens the
benchmark and will not transfer to EvilEye.

- (none)

Note: `mineflayer-pathfinder` ships its `Movements` with fire, cobweb, and lava in `blocksToAvoid`
by default. That would be an entry on this list, so `actions/navigation.ts` **clears the set**;
`mineflayer-pvp`'s own default `Movements` (which would restore it on every `attack`) is replaced
with ours. The pathfinder's `liquids` / `gravityBlocks` sets remain — those are physics
(swimming, sand falls), not hazards.
