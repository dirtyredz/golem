# STRUCTURE — golem code-shape map

Status: **proposal / scaffold**. Every module below exists as a folder with a README stub; none has
logic yet. This file is the intended shape; `docs/ARCHITECTURE.md` explains how the pieces work
together and why.

Last full review: never

## What golem is, in one line

A clean-room naive-player agent: an LLM that is called rarely, sees a game only through an opaque,
label-stripped observation/action contract, and learns the game from scratch. Minecraft is the
calibration rig (known ground truth); the target is the owner's unreleased UE 5.8 game EvilEye,
where the same agent runs as a "where is the game lacking?" QA probe.

## The modules

Calls go **down** the stack (planner → skills → reflex → adapter → game); feedback (events,
outcomes, failures) flows **up**. Everything above the adapter is game-agnostic by construction.

| Layer            | Folder                                                | Responsibility                                                                                                                                                                                                                                                                | Speed / cost                   |
| ---------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1. Planner       | `src/planner/`                                        | Decide goals, author/repair skills, reflect on failures. Assembles a bounded-context prompt each call. The **only** module with an LLM client; it has no web, filesystem, or decompile tools.                                                                                 | Rare, event-driven, LLM tokens |
| 2. Skill library | `src/skills/` (runtime) and `data/skills/` (authored) | Reusable JS code the planner writes **against the adapter API**; executed, not reasoned about.                                                                                                                                                                                | Seconds, free                  |
| 3. Reflex        | `src/reflex/`                                         | Deterministic survival & combat rules over adapter observations (health, damage events, hazard tags, threat scan), driven by tunable numeric params and immutable hard invariants.                                                                                            | Milliseconds, free             |
| 4. Optimizer     | `src/optimizer/`                                      | Tunes reflex params against a fitness function (bandit / hill-climb / evolutionary). No LLM.                                                                                                                                                                                  | Background, free               |
| Adapter          | `src/adapter/`                                        | The game-agnostic contract: opaque-ID observations (`entity_7`, `block_142`, `item_289`), primitive actions (`goto`, `attack`, `aim`, `dig`, `place`, `use`), event stream, and the relabeling table. Strips every identifying label before anything above it sees the world. | —                              |
| Minecraft body   | `src/mc/`                                             | The Mineflayer implementation of the adapter: connection, respawn, world queries, and the pathfinder / pvp / hawkeye wiring that realises `goto` / `attack` / `aim`. The only place Minecraft vocabulary exists.                                                              | —                              |

Cross-cutting support modules:

| Folder          | Responsibility                                                                                                                                                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/memory/`   | External memory: episodic outcome log (append-only, on disk), semantic lessons (distilled by reflection), learned hazard/affordance tags, top-K retrieval. Never loaded wholesale into a prompt.                                               |
| `src/learning/` | The ratchet: last-good vs. candidate versions of mutable skills/params, revert-on-regression, death-spiral guard. Lives outside the avatar; survives death.                                                                                    |
| `src/probe/`    | What the project produces: discovery-rate scoring of learned lessons against Minecraft ground truth (calibration), and the learnability / game-feel QA report (dead-ends, missing feedback, difficulty spikes, exploits, "couldn't progress"). |
| `src/watch/`    | prismarine-viewer web server so a human can peek at the bot. Never blocks the agent loop.                                                                                                                                                      |
| `src/index.ts`  | Composition root: wires the modules together and starts the loop. Placeholder today.                                                                                                                                                           |

## Dependency direction

```
index.ts
  ├─ planner ──▶ memory (retrieve), skills (author/run), adapter (snapshot types only)
  ├─ skills ──▶ adapter (actions + observations), reflex (primitives: flee/engage)
  ├─ reflex ──▶ adapter (events + actions), memory (hazard tags)
  ├─ optimizer ──▶ reflex (params only), memory (fitness inputs)
  ├─ learning ──▶ memory, skills, reflex (candidate/last-good swap)
  ├─ probe ──▶ memory (lessons), adapter (label table — the ONLY consumer allowed to un-relabel)
  ├─ watch ──▶ mc (read-only)
  └─ adapter ◀── mc (implements the contract)
```

Rules that keep the shape honest:

- `mc/` is the only importer of `mineflayer`, `mineflayer-pathfinder`, `mineflayer-pvp`,
  `minecrafthawkeye`. Nothing above the adapter may import them or mention a Minecraft name.
- `adapter/` owns the relabeling table. Only `probe/` (offline scoring) and `watch/` (the human's
  view) may resolve an opaque ID back to a real name; the planner, skills, reflex, and memory never
  can.
- `planner/` is the only importer of the LLM SDK, and it constructs the client with **no tools**
  beyond skill-authoring. No web search, no fetch, no filesystem, no shell. This is a code-level
  invariant, not a prompt instruction.
- `reflex/invariants/` is fixed, tested code the planner may **propose** changes to (as a diff in
  the outcome log for a human to review); no runtime path lets it be overwritten live.
- Numeric params live in one typed schema in `reflex/params.ts`; `optimizer/` and `learning/`
  mutate values through that schema only.
- Any hand-coded game-specific "instinct" in `mc/` (a hazard the agent is spared from learning)
  goes on a documented list in `src/mc/README.md`. Default: empty. Each entry weakens the benchmark.

## External dependencies

| Package                 | Used by    | Why                                                                                                               |
| ----------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------- |
| `mineflayer`            | `mc/`      | Headless Java Edition client; structured world state, no screenshots.                                             |
| `mineflayer-pathfinder` | `mc/`      | A\* navigation behind `adapter.goto`; its movement cost table is where learned hazard blocks are made impassable. |
| `mineflayer-pvp`        | `mc/`      | Melee engage loop behind `adapter.attack`.                                                                        |
| `minecrafthawkeye`      | `mc/`      | Ranged aiming behind `adapter.aim`.                                                                               |
| `prismarine-viewer`     | `watch/`   | Browser view of the bot's world.                                                                                  |
| Anthropic SDK (P2)      | `planner/` | The only token spender; prompt caching on system prompt + skill signatures.                                       |

## Layout

- `src/planner/` — LLM planner: event triggers, bounded-context prompt assembly, skill authoring/repair, reflection; no external-knowledge tools by construction
- `src/skills/` — skill library runtime: loader, sandboxed executor, signature index, Voyager-style retry loop
- `src/reflex/` — deterministic reflex layer: reactive rules over adapter events, tunable params, hard survival invariants
- `src/optimizer/` — parameter tuning against a fitness function (bandit / hill-climb / evolutionary); no LLM
- `src/memory/` — episodic outcome log, semantic lessons, learned hazard/affordance tags, top-K retrieval
- `src/learning/` — the ratchet: last-good/candidate versioning, revert-on-regression, death-spiral guard
- `src/adapter/` — world-abstraction / label-stripping adapter: the game-agnostic observation+action contract and relabeling table (Mineflayer today, EvilEye harness later)
- `src/mc/` — Mineflayer implementation of the adapter: connection, respawn handling, world queries, pathfinder/pvp/hawkeye wiring
- `src/probe/` — learnability probe: discovery-rate scoring against ground truth (calibration) and the game-feel / QA report
- `src/watch/` — prismarine-viewer server for human observation
- `data/skills/` — LLM-authored skills (generated code against the adapter API, version-controlled, one file per skill)

`src/index.ts` is the composition root. `data/runtime/` (outcome logs, param history, the
relabeling table) is git-ignored runtime state, not code.

## Structural debt

None yet — nothing is built. Watch for these as the phases land (see `docs/ROADMAP.md`):

- `reflex/` is the module most likely to accrete (every "the bot died because…" fix wants to land
  there). Keep rules one-per-file under `reflex/rules/` and invariants under `reflex/invariants/`.
- `mc/` is where Minecraft knowledge will try to leak upward ("just check if it's a creeper"). The
  adapter boundary is the benchmark; a leak is a correctness bug, not a style issue.
- `planner/` prompt assembly must stay a pure function of (snapshot, goal, retrieved) → prompt, or
  the bounded-context guarantee quietly erodes.
