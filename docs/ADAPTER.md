# ADAPTER — the game-agnostic contract

The single interface `src/mc/` implements today and the EvilEye in-engine harness implements later.
Types live in `src/adapter/`; this page is the map of what they mean and why. Status: **contract
defined, no implementation** (ROADMAP P0 builds the Mineflayer side).

## What it is, in one line

`GameAdapter` is the agent's only input and output: controls in, relabeled observations and events
out, nothing else. It is where ADR-009/010/012 stop being prose and become a type.

## Files

| File              | Holds                                                                                  | Who imports it                 |
| ----------------- | -------------------------------------------------------------------------------------- | ------------------------------ |
| `ids.ts`          | opaque id namespaces (`entity_N`, `block_N`, `item_N`, `stat_N`, `attr_N`, …), handles | everything                     |
| `geometry.ts`     | `Vec3`, `Orientation`, `BlockFace`, `LocalVolume`                                      | everything                     |
| `observation.ts`  | `Snapshot` and its parts; `ObservationQuery`; `Inspection`                             | agent layers, `mc/`            |
| `teaching.ts`     | structured in-game teaching content                                                    | agent layers, `mc/`            |
| `actions.ts`      | `ActionRequest` union, `ActionResult`, `ObservedEffect`, `FailureReason`               | agent layers, `mc/`            |
| `events.ts`       | `AdapterEvent` union, listener types                                                   | agent layers, `mc/`            |
| `capabilities.ts` | `CapabilityDeclaration`                                                                | agent layers, `mc/`            |
| `adapter.ts`      | the `GameAdapter` interface                                                            | agent layers, `mc/`            |
| `index.ts`        | agent-facing barrel — the ONLY import path for layers above the adapter                | agent layers                   |
| `labels.ts`       | **privileged** forward minter (`LabelMinter`), on-disk table shape                     | `mc/` (and the table impl)     |
| `groundtruth.ts`  | **privileged** reverse view (`GroundTruthView`) and `AdapterBundle`                    | `probe/`, `watch/`, `index.ts` |

## The four faces of the contract

**Observation (pull).** `observe(query)` returns a `Snapshot`: `self` (position, orientation,
velocity, `stat_N` readings, `attr_N` states, held stack, equipment), nearby `entities` (handle,
`entity_N` type, absolute + relative position, velocity, attrs), nearby `blocks` (`block_N` at a
position, attrs; non-empty and exposed faces only — absence is empty space), `inventory`, `hud`
(day phase, timed effects, open container, current combine surface), `teaching`, and `bounds` (the
volume and caps actually applied, with truncation flags). `inspect(target)` is the closer look at
one block / entity / slot. Nothing in a snapshot is a string from the game.

**Actions (the controls).** One `act(request)` with a discriminated union: `navigate` (deterministic
pathing behind the adapter — the agent names a destination, never a route), `move` (raw controls
for what pathing cannot express), `look`, `break`, `place`, `interact`, `use_held`, `attack`
(melee or `ranged` with a held launcher), `combine` (arrange items on the visible surface, take
what results — not a recipe lookup), `equip`, `select`, `drop`, `transfer`, `collect`, `close`,
`wait`, `stop`, `respawn`. One action runs at a time; `preempt` (reserved for reflex) cancels the
running one. A result is `done | failed | cancelled` plus a fixed-vocabulary `reason` and the list
of `ObservedEffect`s seen in the action's window — what changed, never what it "means".

**Events (push).** `subscribe(listener)` streams `damaged` (stat, delta, on-screen `cause_N`,
attributed source), `stat_changed`, `entity_appeared` / `entity_left`, `block_changed`,
`attr_changed`, `inventory_changed`, `action_result`, `died` / `respawned`, `teaching`, `signal`
(a nameless cue such as a sound), and `session` (link state — the process must survive `lost`).

**Capabilities (negotiation).** `capabilities` declares which `actions` and `events` this
implementation supports, observation limits (`defaultVolume`, `maxVolume`, `maxEntities`,
`maxBlocks`, whether light / day phase / inspect exist), the `stats` as opaque `stat_N` with bounds
only (**no stat is marked as life** — mortality is discovered, not declared; ADR-017), the equipment
slots, inventory capacity, `teaching: { structured, text }`, whether `respawn` exists, and
`tickRate`. It carries no game name or version — only an opaque `sessionId`. Layers above check
`capabilities.actions.includes("combine")` instead of assuming.

## The clean-room boundary is here

- `GameAdapter` has no member that returns a real name, a recipe, or the label table. The
  vocabulary above is the complete agent-facing surface.
- The **privileged reverse channel** (`GroundTruthView`: opaque id → real key, `unrelabel(text)`)
  is a separate interface in `groundtruth.ts`. An implementation returns an `AdapterBundle` with
  two faces, `agent` and `groundTruth`; the composition root hands `agent` down the stack and
  `groundTruth` only to `probe/` and `watch/`. Three things make that structural rather than a
  convention: the type is
  unreachable from `GameAdapter`; `index.ts` does not re-export it; `.oxlintrc.json` fails the
  build if `planner/`, `skills/`, `reflex/`, `memory/`, `learning/`, or `optimizer/` import it.
- The **forward minter** (`LabelMinter.mint(kind, realKey)`) is privileged too — it takes real names
  as input, so a holder could probe the mapping. Same isolation; only `mc/` holds it.
- The same lint override forbids the agent layers from importing the Minecraft packages at all.

## Opaque ids

- Namespaces: `entity`, `block`, `item`, `stat`, `attr`, `slot`, `cause`, `signal`, `teach`. Each is
  its own permutation.
- Minting: keyed by `(kind, canonical game key)`. On first sight the number is drawn from a seeded
  shuffle of `[1, space]` — not a first-seen counter (the things seen first are the common things,
  which is a hint) and never the game's own numeric id.
- Persistence: append-only per world in `data/runtime/<worldId>/`; survives death and restart;
  reproducible from `(seed, first-seen order)`. New world, new seed, empty table.
- Instance handles (`e12`, `c3`, `a41`) are session-scoped and not relabeled; they must not be the
  game's own instance ids.

## Teaching content

Structured first: `milestone` (refs), `pattern` (item grid → result — an unlocked example, not a
registry), `structure` (a block layout shown assembled), `demonstration` (an entity showing
something), `hint` (a placed pointer at some refs). Every ref is an opaque id. Free `text` rides
along only under `capabilities.teaching.text`, with every game name replaced by its id: **off on
the calibration rig** (phrasing leaks priors), **on for EvilEye** (text hints are what needs
testing there). The flag is part of the run record so the probe can weigh discoveries.

## Bounds and cost

A snapshot is bounded by an axis-aligned local volume (implementation default, e.g. 16 voxels
half-extent horizontally, less vertically) and by nearest-first caps on entities and blocks. Blocks
are exposed-face only, which turns a 33³ raw volume into a few thousand candidates before the cap.
The result is a ~constant-size observation regardless of world age — the input the bounded-context
cost model (ADR-006) depends on. Reflex scans pass `includeBlocks: false` for a cheap threat sweep.

## Wire plausibility

Every argument and return type is plain JSON (positions, numbers, booleans, opaque-id strings,
discriminated unions). The interface is therefore the in-process API for Mineflayer and the
message schema for a socket to an in-engine harness, unchanged. The framing (JSON over WebSocket,
request ids, event fan-out) is BACKLOG P2 and does not change these types.

## Deferred to implementation (P0/P1)

The label table implementation and its file I/O; the string filter that backs `teaching.text`; the
exact default volume and caps; how `mc/` derives `worldId`; per-tick coalescing of `stat_changed`;
the reflex-preempt scheduling inside the body.
