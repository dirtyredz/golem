# GOTCHAS — traps, footguns, environment quirks

Read before touching the corresponding module. Each one is a rule that was cheap to write down and
expensive to rediscover.

## Benchmark honesty (the reason the project exists)

- **The agent must be starved of external knowledge BY CONSTRUCTION.** The planner's LLM client is
  built with no web search, fetch, filesystem, shell, or decompile tool. Never add one "just for
  debugging" — a single lookup tool turns discovery into recall and invalidates every number the
  probe produces. Debug from the outcome log instead. A test in `src/planner/` must assert the tool
  list is exactly the skill-authoring set.
- **Minecraft-as-benchmark is only valid with labels stripped.** The base model already knows
  Minecraft (pretrained-knowledge contamination). Any real name — `creeper`, `diamond_ore`,
  `crafting_table`, a death message, a biome, a chat line — that reaches the planner, a skill, or
  memory poisons the run. If a new Mineflayer field is exposed through the adapter, it goes through
  the relabeling table or the string filter first. Grep the prompt assembly for Minecraft vocabulary
  in CI.
- **Un-relabeling is allowed only in the privileged human/QA consumers:** `src/probe/` (offline
  scoring), `src/watch/` (the human's viewer), and `src/dashboard/` (the human window; ADR-016 fork
  4). Nothing else may import the label table. The import rule
  exists: the `no-restricted-imports` override in `.oxlintrc.json` blocks
  `src/adapter/groundtruth.ts` and `src/adapter/labels.ts` from the agent layers. If you add a
  new agent-layer directory, add it to that override's `files` list or the rule silently does not
  cover it.
- **The forward minter leaks too.** `LabelMinter.mint(kind, realKey)` takes a real name as input;
  a holder that can guess names ("creeper"?) reads the mapping straight back. Only `src/mc/` holds
  a minter. Never pass one into a skill context, a planner tool, or memory.
- **Opaque ids must not be first-seen counters.** The things seen first are the common things;
  `block_1` = "the ground at spawn" is a hint. Draw the number from the seeded shuffle
  (`src/adapter/labels.ts` header) and never reuse the game's own numeric id.
- **Teaching text is a leak on the rig.** `capabilities.teaching.text` must be false for
  Minecraft runs: even with names replaced, recognisable phrasing ("Acquire item_31") is a prior
  the model can grab. It is meant for EvilEye, where there are no priors to leak.
- **Hand-coded instincts weaken the benchmark.** Any Minecraft-specific hazard the agent is spared
  from learning goes on the documented list in `src/mc/README.md`. Default empty; every entry is a
  thing the EvilEye run will also not learn on its own.
- **The "just tell it one thing" trap.** When the agent gets stuck there is a strong pull to whisper
  it the answer out-of-band so it can reach later content. Every time you do, you bury a QA finding
  as a hidden assumption and contaminate the benchmark — the plateau _was_ the result (ADR-014). If
  you must unblock it to test downstream content, add the unblock as an **in-game affordance** (so
  even the unblock is being tested), never as an out-of-band hint. Fair to tell it: controls and the
  objective. Never fair: mechanics, recipes, structure patterns. See `docs/DECISIONS.md` ADR-012/013.
- **No day-one mortality anchor — the agent is not told which stat is life.** `StatDeclaration`
  carries only `id`/`min`/`max`; nothing marks a stat as health/life (ADR-017). The reflex flee rule
  therefore cannot start out watching a known health bar — it reacts to the **`damaged` event
  itself** (damage is perceivable like pain). "Which `stat_N` depleting means death" is a **learned**
  parameter, discovered by correlating stat depletion with the `died` event (`statsAtDeath` names the
  vitals at each death) and fed back to the reflex/optimizer as a lesson. **Expect more deaths in
  early runs** before that anchor is learned — this is accepted and is itself a QA signal (does the
  game teach mortality, and how fast?). Do NOT re-add a `life` flag or whisper the fatal stat to
  unblock a run — that buries the exact measurement the probe exists to make (see the "just tell it
  one thing" trap above, and ADR-012/014/017).
- **The drive to automate is not the ability to automate.** The agent is driven to automate
  (progress-per-effort utility, ADR-015), but automation mechanics (redstone, hoppers, farms) must
  be **discovered** through in-game affordances like any other mechanic — never hardcoded. Keep the
  _drive_ game-agnostic and let the _mechanics_ be discovered: "build farms" as a goal wouldn't
  transfer to EvilEye and would hand the agent an answer. "Wants to automate but can't discover how"
  is a first-class probe finding, not a bug.

## Cost bombs

- **NEVER call the LLM per tick.** Planner calls are event-driven (goal reached / failed / novel /
  periodic reflection). A tick loop that "just asks the model what to do" is 20 calls/second.
- **NEVER append run history to a growing prompt.** Context is assembled fresh to a fixed budget on
  every call (cached system + fresh snapshot + goal/failures + top-K retrieved). A growing
  conversation is O(n²) tokens over the lifetime and is the single fastest way to make an
  unattended run expensive.
- **The world is its own memory.** Do not cache spatial state in the prompt or in lessons; re-query
  the adapter. Stale positions cause pathing into things that moved.
- **Reflection compacts and discards.** If the episodic log is ever loaded wholesale into a prompt,
  the bounded-context guarantee is gone.

## Learning loop

- **NEVER let the LLM live-overwrite the ratchet or the hard invariants.** The planner may write
  skills and set candidate params. It may only _propose_ a diff to `reflex/invariants/` or
  `src/learning/`; those are version-controlled code a human merges.
- **Watch for death spirals.** A candidate that is worse than last-good will keep dying until the
  epoch ends. The guard (K net-negative respawns → force revert + `rethink`) is what stops an
  unattended run from burning the night and the token budget; test it with an injected bad
  mutation before trusting a long run.
- **Combat and dodging are reflex-speed, not LLM-speed.** A creeper fuse is ~1.5 s; an LLM round
  trip is longer than that. Anything that must happen in milliseconds lives in `src/reflex/` /
  `src/mc/`, never in a planner decision.
- **Respawn is the reset, but the process is not.** The Node process must survive death; a crash
  on the `death` event loses the candidate epoch. Handle `kicked` / `end` with reconnect, and
  persist ratchet state before every mutation, not after.

## Minecraft / Mineflayer

- **Java Edition only.** Bedrock is out of scope (ADR-002).
- **Pin ONE Minecraft version per world and pass it explicitly** (`MC_VERSION` in `.env`).
  Mineflayer 4.39 tests 1.8.8 through 1.21.11 and 26.1, but the plugins lag: pathfinder, pvp, and
  hawkeye are only known-good on older releases. **Proposed rig version: 1.21.4** — verify all
  three plugins on it in P0 before writing anything against them. Never let Mineflayer auto-detect
  the version on a modded or very new server; `minecraft-data` falls back silently and breaks
  block/entity IDs — which the relabeling table then persists.
- **Package name is `minecrafthawkeye`, not `mineflayer-hawkeye`.** The latter does not exist on
  npm.
- **Mineflayer and its plugins are CommonJS.** This package is `"type": "module"`; import them as
  default imports (`import mineflayer from "mineflayer"`) and expect some plugin typings to need a
  `createRequire` or a local `.d.ts` shim.
- **`prismarine-viewer` pins `three@0.128.0`** and pulls express + socket.io. It is a dev/observer
  tool; keep it in `src/watch/` only so a viewer breakage never takes the agent down.
- **The relabeling table must be stable across sessions AND regenerated per world.** Same world,
  same IDs, or lessons lose meaning. New world, new permutation, or the calibration run inherits
  the previous run's tags.

## Tooling

- **TypeScript is pinned to 5.x** (`^5.9`). npm `latest` is now the 7.x native port; `tsc` flags
  and `tsconfig` semantics differ. Upgrade deliberately, not by `npm update`.
- **`@types/node` is pinned to 22.x** to match the `engines` field and the machine's Node 22.
- **Lint/format:** `oxlint` (typescript + oxc plugins) and Prettier run from `npm run lint` /
  `npm run format:check`; the global Stop hook runs the same tools every turn. `data/runtime/` is
  ignored by both — do not put code there.
