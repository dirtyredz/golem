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
  the bounded-context guarantee is gone. P4 ships the mechanism (`src/memory/compaction.ts` distils a
  raw window into lessons; `OutcomeLog.prune` drops the flushed raw records from memory — the on-disk
  JSONL is append-only and untouched). **Only prune BEHIND any active fitness window** (the ratchet's
  `seqAtCandidate`, the optimizer's `seqAtProposal`) or you cut the window a live epoch is scoring.
- **Prompt caching is a NO-OP below the model's minimum cacheable prefix — and Haiku 4.5's floor is
  4096 tokens (ADR-028).** golem's whole point is a ~1.7K-token bounded prompt (ADR-006), which is far
  below that floor, so on the default `PLANNER_MODEL=claude-haiku-4-5` the `cache_control` breakpoint
  is silently ignored (`cache_creation_input_tokens: 0`; a live run showed `cached: 56` of ~1772).
  This is **not** a bug in the breakpoint placement (`planner/caching.ts` marks the stable prefix
  correctly). Do NOT "fix" it by padding the prompt to 4096 tokens — that defeats the bounded-context
  cost win and inflates every call. Caching engages on its own on a lower-floor model (Sonnet 5 =
  1024, Opus 5 = 512 tokens); whether to switch is an owner model-choice/cost tradeoff. On Haiku, the
  cost valve is the per-hour hard stop (`PLANNER_HOURLY_BUDGET_USD`), not caching. When touching
  anything Anthropic/caching, verify the per-model floor against the SDK docs — the minimum is not
  monotonic across generations.

## Planner, skills, and the outcome log (P2)

- **The clean-room tool set is code, not a prompt — keep it that way.** `src/planner/client.ts`
  exports one frozen set `SKILL_AUTHORING_TOOLS` (`use_skill`, `author_skill`) and is the ONLY
  importer of the Anthropic SDK. `createPlannerClient` asserts the set at construction and every call
  passes exactly it. `test/planner-tools.test.ts` fails the build if the set ever gains a
  web/fetch/code-execution/bash/editor/computer/memory/mcp/file/search/browser tool, or drifts from
  those two names — including the tools the planner actually sends on a real `decide()` call. Never
  add a lookup tool "just for debugging" (ADR-009/ADR-022): a single one turns discovery into recall
  and voids the probe. Debug from the outcome log.
- **The prompt is a PURE, bounded function — do not give it history.** `src/planner/prompt.ts`
  `assemblePrompt` caps every input (entities, block types, inventory, last N failures, top-K lessons,
  capped+sorted skill signatures in the cached prefix). There is no run-history parameter and there
  must never be one — appending history is the O(n²) cost bomb. `test/planner-prompt.test.ts` feeds it
  exploding inputs and asserts the prompt does not grow. The signature block is the stable cached
  prefix (changes only when a skill is authored); lessons are the fresh retrieved block.
- **An org-scoped API key 400s without a workspace id.** If `ANTHROPIC_API_KEY` is scoped to the org
  rather than a workspace, every request returns `400 invalid_request_error` ("must include the
  anthropic-workspace-id header"). Set `ANTHROPIC_WORKSPACE_ID` in `.env` (passed as a default header
  in `client.ts`) or use a workspace-scoped key. The 400 happens before any generation, so it costs
  nothing — but the planner does nothing until it is fixed.
- **The skill executor is capability-limiting + a hard timeout, NOT VM isolation.** A skill must call
  the live, in-process adapter, so it cannot be moved behind an IPC/worker boundary. `executor.ts`
  bounds a skill by (1) handing it only the adapter and a small `ctx` (log, abort signal, abortable
  sleep), (2) a hard timeout that aborts a cooperative skill and abandons an uncooperative one — a
  synchronous infinite loop with no `await` cannot be interrupted in-process, and (3) the GUARDED
  adapter, which is the real safety boundary: even a rogue skill cannot break underfoot or path into
  a lethal voxel. Do not "fix" the timeout by reaching for `vm` — it is not a security boundary either
  (worker/VM isolation is a BACKLOG item).
- **Authored skills persist to `data/skills/` (git-tracked), not `data/runtime/`.** A skill the
  planner writes is a real file the loader will pick up next run; a repair overwrites it (cache-busted
  re-import). A bad authored skill therefore sticks around — that is intended (the library is
  procedural memory), but a run whose numbers matter should start from a known `data/skills/` set.
- **The loop is event-driven with a floor interval, never per tick.** `src/planner/loop.ts` runs one
  decision cycle at a time (observe → decide → run skill → chain), paced by `minDecisionIntervalMs`
  and triggered by connect/respawn/novelty/periodic events. Do not wire a decision to a game tick or a
  scan — that is the 20-calls-per-second cost bomb. Death aborts the running skill; respawn starts a
  fresh cycle.

## Learning loop

- **NEVER let the LLM live-overwrite the ratchet or the hard invariants.** The planner may write
  skills and set candidate params. It may only _propose_ a diff to `reflex/invariants/` or
  `src/learning/`; those are version-controlled code a human merges.
- **Watch for death spirals.** A candidate that is worse than last-good will keep dying until the
  epoch ends. The guard (K net-negative respawns → force revert + `rethink`) is what stops an
  unattended run from burning the night and the token budget; test it with an injected bad
  mutation before trusting a long run.
- **The ratchet owns the `died`/`respawned` log records, NOT the planner loop.** Moved there in P3
  so the death-spiral guard protects a reflex-only run (no API key → no loop). Do not re-add those
  `outcomeLog.append` calls to `planner/loop.ts` — you would double-log. The loop still reacts to the
  events (abort the running skill on death; request a fresh cycle on respawn), it just doesn't record
  them.
- **`ratchet.json` is a real memory from a test run, like `memory.json`.** Under
  `data/runtime/<worldId>/`, it persists last-good/candidate versions and the epoch counter across
  restarts on purpose. A test run that injected a bad param candidate, or that was mid-epoch when
  stopped, leaves that state on disk and it reloads (the live config is restored to the _candidate_).
  Delete it (or use a fresh world) before a run whose numbers matter.
- **The no-progress detector's "progress" is a CHANGE of goal, not a skill's "done".** A skill can
  run `done` while the goal is nowhere near reached, so `stuck.ts` counts consecutive identical goal
  strings (and repeated authoring of one skill id). A genuinely long single goal will trip a
  `rethink` after `STUCK_SAME_GOAL_RUN` decisions — that is intended (a rethink is cheap and the
  planner may re-pick the goal); raise the constant rather than feeding it a skill-outcome signal.
- **Revert-on-regression is param-set-only in P3; the spiral guard reverts both.** A regressing
  epoch rolls back the reflex param candidate (the measurable knob). Authored skills are versioned by
  source snapshot and rolled back only by the death-spiral force-revert; a brand-new candidate skill
  has no last-good to restore to (reverting to "absent" = deleting is out of scope), so the thrash of
  re-authoring new skill ids is handled by the stuck→`rethink` path, not by skill revert.
- **Combat and dodging are reflex-speed, not LLM-speed.** A creeper fuse is ~1.5 s; an LLM round
  trip is longer than that. Anything that must happen in milliseconds lives in `src/reflex/` /
  `src/mc/`, never in a planner decision. The reflex listener never awaits: rules are synchronous
  and return intents; the dispatch is fire-and-forget (`reflex-layer.ts`).
- **Engage must outrank avoid, or it never fires.** A threat inside `engageDistance` is inside
  `avoidRadius` too, so with avoid above engage the agent only ever kites (seen live: 90 s of
  `avoid-radius` steps, zero attacks). Priorities live in one place, `reflex/rule.ts`.
- **A one-shot death must not tag the ground.** `lethal-contact` requires that the block already
  hurt the agent on an earlier tick; otherwise the plant the agent stood in when a zombie landed
  the fatal blow becomes impassable. `memory/hazard-learning.ts`; the first live run tagged a vine
  lethal before this rule existed (with the off-by-one below feeding it).
- **Runtime memory from a test run is a real lesson to George.** `data/runtime/<worldId>/memory.json`
  survives restarts on purpose. RCON-induced lava, obsidian, and water contact during P1 testing
  left tags that would have shaped the acceptance run; the file was deleted afterwards. Delete it
  (or use a fresh world) before a run whose numbers matter.
- **Respawn is the reset, but the process is not.** The Node process must survive death; a crash
  on the `death` event loses the candidate epoch. `src/mc/session.ts` handles `kicked` / `end` with
  a backoff reconnect and auto-respawns; `src/runner/signals.ts` logs unhandled rejections instead
  of dying. Persist ratchet state before every mutation, not after.
- **The initial connect retries too — a missing server is not fatal.** A server that isn't up yet
  at startup (still booting, or a blip) sends George's first connect down the **same** backoff path
  as a mid-run drop (`session.ts` `handleLost`): he waits it out, retrying indefinitely at the
  capped 5 s→60 s backoff, rather than exiting 1 and leaning on the tray's 15 s relaunch. So
  `createMineflayerBundle()` (and `main`) stay pending until George actually spawns. Consequence for
  shutdown: `session.start()` rejects **only** if `close()` is called before the first spawn, and an
  external stop (`npm run stop` / a signal) must be able to exit while `main` is still waiting on
  that first connect — `index.ts` runs the shutdown hooks then `process.exit(0)` from the stop path
  itself, exactly as the signal handler already does, instead of relying on `main` reaching
  `whenComplete`.
- **Stopping George is a message, not a signal.** Windows delivers no SIGTERM to a detached Node
  process and `taskkill /F` skips every shutdown hook. `npm run stop` (and the tray) talk to the
  loopback control endpoint (`src/runner/control.ts`, `GEORGE_CONTROL_PORT`) which runs the
  `ShutdownRegistry` — label-table flush, adapter close, and whatever `memory/` / `learning/`
  register later. Anything with state to flush **registers a hook**; nothing relies on `exit`.
- **A stop client must drain the control socket, or Windows never sees the close.** `npm run stop`
  (`src/runner/stop.ts`) sends `stop`, then waits for the socket to close to know the shutdown ran.
  On Windows a socket left with **unread** inbound data (the endpoint's `stopping\n` reply) does not
  surface the peer's close as an `end`/`close` event, so the client must `socket.resume()` (or read
  the reply) after sending — otherwise every stop silently times out on the 20 s grace and falls
  through to the `taskkill` hard-kill, skipping the point of a graceful stop. The control-endpoint
  test drains for the same reason.

## Minecraft / Mineflayer

- **Java Edition only.** Bedrock is out of scope (ADR-002).
- **Pin ONE Minecraft version per world and pass it explicitly** (`MC_VERSION` in `.env`).
  **The rig is 1.21.4 (ADR-019); 1.21.1 is the fallback.** The ceiling is `prismarine-viewer`
  1.33.0, whose supported-versions list ends at 1.21.4 — a newer server connects fine but the
  viewer renders wrong blocks silently. Never let Mineflayer auto-detect the version on a modded or
  very new server; `minecraft-data` falls back silently and breaks block/entity IDs — which the
  relabeling table then persists. `src/mc/config.ts` always passes `version`.
- **The server must be vanilla or a CLEAN Paper 1.21.4 (Java 21).** Custom plugins that add NBT
  to login/registry packets trigger a `PartialReadError` in the 1.21.4 protocol on login. Offline
  mode on the LAN; George has no Mojang account.
- **Package name is `minecrafthawkeye`, not `mineflayer-hawkeye`.** The latter does not exist on
  npm.
- **Mineflayer and its plugins are CommonJS.** This package is `"type": "module"`; import them as
  default imports and destructure: `import pf from "mineflayer-pathfinder"; const { pathfinder,
Movements, goals } = pf;` — `mineflayer-pvp` exposes `.plugin`, `minecrafthawkeye` exposes
  `.default` (its `export default` under CJS interop). All three type-check against their bundled
  `.d.ts` with `esModuleInterop`; no shim was needed in P0. Load each with `bot.loadPlugin(...)`
  **after** `spawn`, and reload them on every reconnect — a reconnect is a new `Bot` object.
- **`damage_event.sourceCauseId` / `sourceDirectId` are the entity id PLUS ONE; 0 means none.**
  P0 indexed `bot.entities[sourceCauseId]` directly, so every hit was attributed to an unrelated
  entity (a tropical fish became a "threat") or fell through to the block-contact fallback (a vine
  became "lethal"). `src/mc/events.ts` subtracts one, as mineflayer's own `entityHurt` does.
- **`mineflayer-pathfinder`'s `Movements` ships with fire, cobweb, and lava in `blocksToAvoid`,
  and `mineflayer-pvp` builds its OWN `Movements`** (same defaults, `canDig: true`) and installs it
  on every `attack()`. Both are hand-coded instincts. `src/mc/actions/navigation.ts` clears the
  set and hands the same table to `bot.pvp.movements`; do not "fix" a lava death by putting them
  back (ADR-020, `src/mc/README.md` instinct list).
- **`minecrafthawkeye` is module-global, single-bot state.** `oneShot(target, weapon)` equips the
  launcher from the inventory BY NAME, fires, and signals completion only through the bot's
  `auto_shot_stopped` event — it returns nothing and never rejects. Its `Weapons` enum is not
  exported at runtime (the `.d.ts` says it is); `src/mc/actions/combat.ts` mirrors the names.
  **Verified on 1.21.4:** a bow shot at a stationary target 6 voxels away hit (20 → 10 HP), one
  arrow consumed. Moving targets and longer ranges are unverified; if aim misbehaves, document it
  here rather than fighting the plugin.
- **A standing bot does not sink when the block under it becomes lava.** RCON
  `execute at George run setblock ~ ~-1 ~ lava` left George at y=63.0 on top of the lava with no
  damage — Mineflayer's client-side physics kept him "on ground". Induce contact with
  `setblock ~ ~ ~ lava` (the voxel his feet are in). And lava placed into a river turns to
  obsidian around him: the resulting `damaged` events are suffocation, correctly attributed to the
  solid block he is inside — which is why contact attribution prefers a solid occupied voxel.
- **`bot.entity.isInWater` / `isInLava` are untyped.** Mineflayer's physics plugin sets them; the
  `prismarine-entity` typings do not declare them. `src/mc/perception.ts` casts; do not "fix" the
  cast by importing internals.
- **`damage_event.sourceTypeId` is a registry INDEX, not a name.** It indexes the
  `minecraft:damage_type` registry the server sends in the configuration phase at login. Neither
  minecraft-data 1.21.4 nor prismarine-registry stores that registry (prismarine-registry decodes
  only chat/dimension/biome codecs), so the name must be captured from the raw `registry_data`
  packet. `src/mc/damage-types.ts` binds it at **bot creation** (`session.ts`) — binding post-spawn
  (e.g. in `EventBridge.attach`) misses the packet, which precedes the play login. The captured name
  is the real key behind the opaque `cause_N`; the agent still only ever sees `cause_N` (clean-room
  intact). An unresolved id falls back to `damage_type:<n>`. Entities/blocks/items already mint under
  their registry NAME (`entity.name`, `block.name`, `item.name`), so only the damage cause needed
  this; keep prefix-stripping (`minecraft:`) consistent if you name any other registry ref.
- **The label table records NEW mints only.** Changing a real key (as the damage-cause naming does)
  changes the opaque id it mints to, so it applies to causes seen AFTER the change; entries already
  in a world's `labels.json` keep their old `damage_type:<n>` key. Start a fresh world to have every
  cause read as a name.
- **`prismarine-viewer` pins `three@0.128.0`** and pulls express + socket.io. It is an observer
  tool; keep it in `src/watch/` only so a viewer breakage never takes the agent down.
- **The stock viewer camera does not follow in third-person.** prismarine-viewer 1.33.0's web client
  (`viewer/lib/index.js`) frames the bot only ONCE with `firstPerson: false` — first position update
  sets the OrbitControls target on the bot and parks the camera ~20 blocks up/out, then only the
  follow-mesh tracks the bot; the camera stays put and there is no over-the-shoulder offset knob in
  the `mineflayer()` entry. `firstPerson: true` (`VIEWER_FIRST_PERSON=1`) is the only stock mode whose
  camera stays on George and follows continuously (at his eyes). True over-the-shoulder third-person
  following needs a patched/custom viewer client (BACKLOG).
- **The viewer is optional at runtime and must NEVER crash the bot.** `src/watch/viewport.ts`
  loads `prismarine-viewer` with a lazy `import()` in a try/catch and treats a missing module, a
  failed native build, or a busy port as "run headless, log a warning". **`prismarine-viewer`
  hard-requires the native `canvas` package even for the web viewer** (`viewer/lib/entities.js`)
  but lists it only as a devDependency, so it is a direct dependency here (`canvas` ^3, which ships
  a prebuilt binary for Windows x64 / Node 22 — no node-gyp build was needed). If a future
  `npm install` has to compile it and fails, the bot still runs; the log says "running headless".
  Keep the isolation: no code path from `watch/` may reject into `index.ts`. `viewer.mineflayer()`
  also calls `http.listen(port)` with no error handler, so an `EADDRINUSE` would be an uncaught
  exception — `viewport.ts` probes the port first. Its bundled `index.d.ts` `versions` type is
  stale (ends at 1.18.1); do not type against it.
- **`spawn` fires before the chunks arrive.** A snapshot taken on the `spawn` event sees zero
  blocks. `src/mc/session.ts` waits for `bot.waitForChunksToLoad()` (bounded to 10 s) before
  announcing a body or a respawn, so `session: connected` / `respawned` mean "the ground is there".
- **A plugin still listens to the deprecated `physicTick`.** Mineflayer prints one warning per
  bot about it at spawn; it is one of the three plugins, not our code. Harmless.
- **The label table is only as honest as `worldId`.** It is derived from the login packet's
  `worldState.hashedSeed` (`src/mc/world-id.ts`); a server that omits it degrades the id to
  host/port/version and a regenerated world would inherit the old permutation. The log warns.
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

## Dashboard

- **Never make the dashboard depend on SSE alone.** Reverse proxies buffer `text/event-stream` —
  a Cloudflare quick tunnel delivers nothing on `GET /api/stream` while the plain-JSON `GET /api/log`
  snapshot passes fine, so a client that only hydrates from SSE shows all-zero panels through the
  tunnel. The client (`client/src/api/bootstrap.ts`) hydrates panels from the `/log` snapshot on
  mount, treats SSE as a low-latency enhancement, and polls `/log` as a fallback if no SSE `record`
  arrives within a grace window or SSE errors. Dedup is strict by `seq` in the store's
  `mergeRecords`/`appendRecord`, so SSE and the poll can never double-count.

## Known issues (moved from the old BACKLOG.md, 2026-10-05)

- **P0 live-verified in two ~40 s runs against the local 1.21.4 server** (2026-09-18): connect,
  spawn, label table persisted and reloaded, `navigate done`, `died` (attributed) → auto
  `respawned` → walked again, viewer HTTP 200, `npm run stop` ran every hook. **Still unverified:**
  respawn after a console `/kill`, reconnect after a kick, the viewer actually rendering in a
  browser (only the HTTP page was probed), and the tray on the desktop.
- **Initial connect now retries with backoff instead of failing fast** (2026-09-18): a server that
  isn't reachable at startup no longer exits George 1 (which had leaned on the tray's 15 s relaunch);
  he retries indefinitely on the same 5 s→60 s backoff as a mid-run drop and connects once the
  server comes up. Live-verified against the local server: pointed at a closed port (`MC_PORT=25599`)
  George logged repeated `attempt 1/2/3…` with 5 s→10 s→20 s backoff and no process exit; `npm run
stop` mid-retry stopped him gracefully in ~1.8 s (ran every hook, self-exited, no hard-kill); the
  normal port (25565) still connects and spawns on attempt 1. This also fixed a pre-existing
  `stop.ts` bug where the stop client never drained the control socket, so on Windows every graceful
  stop silently timed out on the 20 s grace and fell through to `taskkill` (see `docs/GOTCHAS.md`).
- **Entity events are unbounded by volume.** `entity_appeared` / `entity_left` fire for every entity
  the server tracks (its view distance), while `block_changed` is bounded to the max observation
  volume. Decide in P1 whether reflex wants the same bound on entities (needs a per-tick in/out
  scan) or keeps the wider "heard it coming" range.
- **Spawn is hostile at night.** George died twice within 15 s of respawning during the P0 smoke
  run. With the P1 reflex layer (2026-09-18) he kited a zombie for 90 s with zero deaths and, once
  engage outranked avoid, killed one. The full night-survival acceptance run is still to be done.
- **P1 live runs (2026-09-18, three ~2–5 min sessions + a second-bot probe):** flee fired on RCON
  `damage 9` and on lava contact; lava → `harmful-contact` ×3 → death → `lethal-contact` →
  `navigation costs applied: 1 block types` on the pathfinder, memory persisted and reloaded;
  zombie → `threat` → avoid / engage / kill; mortality anchor reported after the second death
  (confidence 0.67); no crash across four deaths and respawns; zero `STRING LEAK` lines; graceful
  stop ran every hook including the memory flush. The P0 `damage_event` off-by-one was found and
  fixed in the process (GOTCHAS). The test-run `memory.json` was deleted afterwards.
- `test/` uses `node:test` via `npm test` (added in P0, ahead of the ROADMAP P1 "test runner"
  note); no coverage of `src/mc/` beyond `world-id` because everything else needs a live bot.
- **Dashboard real-data wiring live-verified (2026-09-18, ADR-026):** a short George run against the
  local 1.21.4 server (workspace-scoped key, real Haiku calls) wrote
  `data/runtime/25bf77081890afec/outcome-log.jsonl` (8 `decision` + 7 `skill_run` records, real
  goals/skills/token cost) and a 62-entry `labels.json`. The dashboard auto-discovered that world and
  served it: `GET /api/log` returned the 15 real records, `GET /api/groundtruth` the 62-entry legend
  (`stat_4527 = health`), the SSE stream replayed records + the derived cost `stat_sample` lane
  (cumulative `costUsd`), the client shell served, and non-GET returned 405. **Not yet exercised
  live:** the Vitals panel with real vitals (needs the George `stat_sample` emission above), the
  Decisions/Logs `revert` panel with real reverts (the emitter is now built in P3 but no live run has
  produced a revert yet), and the Stats `discovery`/`throughput` panels (probe/optimizer emitters
  unbuilt — they render empty). No unit tests in the dashboard package yet (no test runner there).
