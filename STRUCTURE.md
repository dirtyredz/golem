# STRUCTURE — golem code-shape map

Status: **P0 built** (`adapter/` types + label table, `mc/` body, `watch/` viewport, `runner/`
lifecycle, `dashboard/` first cut); the agent layers above the adapter are still README stubs.
This file is the intended shape; `docs/ARCHITECTURE.md` explains how the pieces work together and
why.

Last full review: never

## What golem is, in one line

A clean-room naive-player agent: an LLM that is called rarely, sees a game only through an opaque,
label-stripped observation/action contract, and learns the game from scratch. Minecraft is the
calibration rig (known ground truth); the target is the owner's unreleased UE 5.8 game EvilEye,
where the same agent runs as a "where is the game lacking?" QA probe.

## The modules

Calls go **down** the stack (planner → skills → reflex → adapter → game); feedback (events,
outcomes, failures) flows **up**. Everything above the adapter is game-agnostic by construction.

| Layer            | Folder                                                | Responsibility                                                                                                                                                                                                                                                                                | Speed / cost                   |
| ---------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1. Planner       | `src/planner/`                                        | Decide goals, author/repair skills, reflect on failures. Assembles a bounded-context prompt each call. The **only** module with an LLM client; it has no web, filesystem, or decompile tools.                                                                                                 | Rare, event-driven, LLM tokens |
| 2. Skill library | `src/skills/` (runtime) and `data/skills/` (authored) | Reusable JS code the planner writes **against the adapter API**; executed, not reasoned about.                                                                                                                                                                                                | Seconds, free                  |
| 3. Reflex        | `src/reflex/`                                         | Deterministic survival & combat rules over adapter events (damage events, stat changes, hazard tags, threat scan) — flee reacts to damage, not a known health bar (mortality is learned, ADR-017); driven by tunable numeric params and immutable hard invariants.                            | Milliseconds, free             |
| 4. Optimizer     | `src/optimizer/`                                      | Tunes reflex params against a fitness function (bandit / hill-climb / evolutionary). No LLM.                                                                                                                                                                                                  | Background, free               |
| Adapter          | `src/adapter/`                                        | The game-agnostic contract (`GameAdapter`): bounded pull snapshot + push events over opaque ids, the action vocabulary (`navigate`, `break`, `place`, `interact`, `attack`, `combine`, …), capability declaration, and the relabeling table. **Contract types exist; see `docs/ADAPTER.md`.** | —                              |
| Minecraft body   | `src/mc/`                                             | The Mineflayer implementation of the adapter: connection/reconnect/respawn, the relabeled snapshot, the P0 actions behind the pathfinder, the event bridge. The only place Minecraft vocabulary exists. **Built (P0 subset); one file per responsibility, see `src/mc/README.md`.**           | —                              |

Cross-cutting support modules:

| Folder           | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/memory/`    | External memory: episodic outcome log (append-only, on disk), semantic lessons (distilled by reflection), learned hazard/affordance tags, top-K retrieval. Never loaded wholesale into a prompt.                                                                                                                                                                                                              |
| `src/learning/`  | The ratchet: last-good vs. candidate versions of mutable skills/params, revert-on-regression, death-spiral guard. Lives outside the avatar; survives death.                                                                                                                                                                                                                                                   |
| `src/probe/`     | What the project produces: discovery-rate scoring of learned lessons against Minecraft ground truth (calibration), and the learnability / game-feel QA report (dead-ends, missing feedback, difficulty spikes, exploits, "couldn't progress").                                                                                                                                                                |
| `src/watch/`     | prismarine-viewer viewport so a human can peek at the bot. Lazy-loaded and failure-isolated; never blocks or crashes the agent loop. Viewport only — the dashboard frames it. **Built (P0).**                                                                                                                                                                                                                 |
| `src/runner/`    | George's process lifecycle: the `ShutdownRegistry` (the flush seam memory/learning register into), the loopback control endpoint + pid file behind `npm run stop`, signal handling, and the P0 stand-in walk. Game-agnostic; never imports `mc/`. **Built.**                                                                                                                                                  |
| `scripts/`       | Operator scripts outside the Node process: `george-tray.ps1`, the Windows tray on/off toggle (`npm run tray`).                                                                                                                                                                                                                                                                                                |
| `src/dashboard/` | The human window: a read-only web surface (viewport + stats + decisions + logs) over the agent's existing emissions. Reads `memory/`, `learning/`, `probe/`, embeds `watch/`, and holds the ground-truth view. Pure reader — nothing depends on it. **First cut built (ADR-018): React + Vite + zustand client over a thin express reader; renders all four panels from stub data until the emissions land.** |
| `src/index.ts`   | Composition root: env → runner → body (`agent` down the stack, `groundTruth` + body hook only to watch) → the P0 walk. Wiring only.                                                                                                                                                                                                                                                                           |

## Dependency direction

```
index.ts
  ├─ planner ──▶ memory (retrieve), skills (author/run), adapter (snapshot types only)
  ├─ skills ──▶ adapter (actions + observations), reflex (primitives: flee/engage)
  ├─ reflex ──▶ adapter (events + actions), memory (hazard tags)
  ├─ optimizer ──▶ reflex (params only), memory (fitness inputs)
  ├─ learning ──▶ memory, skills, reflex (candidate/last-good swap)
  ├─ probe ──▶ memory (lessons), adapter (label table — un-relabel privileged, with watch + dashboard)
  ├─ watch ──▶ mc (the body hook, read-only), adapter (ground-truth view)
  ├─ dashboard ──▶ memory + learning + probe (read outputs), watch (embed viewport), adapter (ground-truth view)
  ├─ runner ──▶ adapter (barrel types only; the P0 walk) — never mc
  └─ adapter ◀── mc (implements the contract; holds the label-table minter)
```

Rules that keep the shape honest:

- `mc/` is the only importer of `mineflayer`, `mineflayer-pathfinder`, `mineflayer-pvp`,
  `minecrafthawkeye`. Nothing above the adapter may import them or mention a Minecraft name.
- `adapter/` owns the relabeling table. Only `probe/` (offline scoring), `watch/` (the human's
  view), and `dashboard/` (the human window that frames the view) may resolve an opaque ID back to a
  real name; the planner, skills, reflex, and memory never can. Structurally: the agent layers import
  `src/adapter/index.js` (the barrel) only; the privileged `adapter/groundtruth.ts` and
  `adapter/labels.ts` are excluded from it and an `.oxlintrc.json` override makes importing them from
  the agent layers a lint error. `dashboard/` is a privileged consumer, not an agent layer, so it is
  outside that override (add it there only if it ever gains an agent-facing sub-module).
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

| Package                              | Used by             | Why                                                                                                                                                |
| ------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mineflayer`                         | `mc/`               | Headless Java Edition client; structured world state, no screenshots.                                                                              |
| `mineflayer-pathfinder`              | `mc/`               | A\* navigation behind `adapter.goto`; its movement cost table is where learned hazard blocks are made impassable.                                  |
| `mineflayer-pvp`                     | `mc/`               | Melee engage loop behind `adapter.attack`.                                                                                                         |
| `minecrafthawkeye`                   | `mc/`               | Ranged aiming behind `adapter.aim`.                                                                                                                |
| `prismarine-viewer`                  | `watch/`            | Browser view of the bot's world.                                                                                                                   |
| `canvas`                             | `watch/`            | Native 2D canvas `prismarine-viewer` hard-requires but only lists as a devDependency; prebuilt binary on Windows x64 / Node 22 (ADR-019, GOTCHAS). |
| `express` (5)                        | `dashboard/server/` | The read-only reader: JSON snapshot + SSE + static client. A direct dependency; the copy `prismarine-viewer` nests is its own.                     |
| `react` 19, `zustand`                | `dashboard/client/` | The four-panel SPA and its one store (ADR-018).                                                                                                    |
| `vite`, `@vitejs/plugin-react` (dev) | `dashboard/client/` | Client build (`npm run dashboard:build`) and dev server. TypeScript stays on golem's pinned 5.x.                                                   |
| Anthropic SDK (P2)                   | `planner/`          | The only token spender; prompt caching on system prompt + skill signatures.                                                                        |

## Layout

- `src/planner/` — LLM planner: event triggers, bounded-context prompt assembly, skill authoring/repair, reflection; no external-knowledge tools by construction
- `src/skills/` — skill library runtime: loader, sandboxed executor, signature index, Voyager-style retry loop
- `src/reflex/` — deterministic reflex layer: reactive rules over adapter events, tunable params, hard survival invariants
- `src/optimizer/` — parameter tuning against a fitness function (bandit / hill-climb / evolutionary); no LLM
- `src/memory/` — episodic outcome log, semantic lessons, learned hazard/affordance tags, top-K retrieval
- `src/learning/` — the ratchet: last-good/candidate versioning, revert-on-regression, death-spiral guard
- `src/adapter/` — world-abstraction / label-stripping adapter: the game-agnostic observation+action contract and relabeling table (Mineflayer today, EvilEye harness later). One file per face: `ids`, `geometry`, `observation`, `teaching`, `actions`, `events`, `capabilities`, `adapter`, barrel `index`; privileged `labels` (minter type), `groundtruth` (reverse view type) and `label-table` (the shared minter + reverse-view implementation, game-agnostic, persisted per world) outside the barrel
- `src/mc/` — Mineflayer implementation of the adapter, one file per responsibility: `config` (env), `session` (connect / reconnect / respawn), `world-id`, `handles` (session-scoped entity handles), `perception` (game state → opaque readings), `observe` (snapshot builder), `actions` (dispatch + serialization), `events` (bot events → adapter events), `capabilities`, `mineflayer-adapter` (the `GameAdapter` composition + bundle factory)
- `src/probe/` — learnability probe: discovery-rate scoring against ground truth (calibration) and the game-feel / QA report
- `src/watch/` — prismarine-viewer viewport for human observation: lazy-loaded, failure-isolated, viewport only (the dashboard frames it)
- `src/runner/` — George's process lifecycle: the shutdown-hook registry (the seam memory/learning flush into later), the loopback control endpoint + pid file behind `npm run stop`, signal handling, and the P0 stand-in behaviour that runs until a planner exists. Game-agnostic: never imports `mc/`
- `scripts/` — operator scripts outside the Node process: the Windows tray toggle (`george-tray.ps1`)
- `test/` — `node:test` suites run by `npm test` (`node --import tsx --test`), one file per module under test; no live server needed
- `src/dashboard/` — read-only observability web surface (viewport + stats + decisions + logs) over the agent's existing emissions; privileged un-relabel consumer, nothing depends on it (ADR-018). Sub-homes, one responsibility each:
  - `src/dashboard/model/` — the reader data-model: the outcome-log `envelope` + `kind` union, per-kind `payloads`, the `live` lane (`stat_sample`, SSE framing), and the `api` route contract. Pure types; the contract mirror of what the agent modules will emit
  - `src/dashboard/groundtruth/` — the dual-view join primitives: `opaque-text` (find ids in text, shared server/client) and `stub-groundtruth` (an in-memory `GroundTruthView` until the persisted label table is wired)
  - `src/dashboard/sample/` — stub data conforming to `model/`: the sample `log`, the sample `labels` (the only file naming real things, and only as the stub view's backing table), drifting `stat-samples`, and the timer-driven sample `sources`
  - `src/dashboard/server/` — the thin read-only express app: `config` (env), `sources` (what it reads from), `api-routes` (JSON snapshots), `stream-route` (SSE), `static-client` (built SPA, locked to one dir), `app` (read-only guard + wiring), `main` (entry)
  - `src/dashboard/client/` — the React 19 + Vite + zustand SPA (own `tsconfig.json`, DOM lib; excluded from the root tsc): `src/api/` (endpoints, SSE, bootstrap), `src/store/` (the one zustand store), `src/groundtruth/` (`DualId`, `DualText`, `use-dual-view` — the join, rendered), `src/stats/` (Stats derivations), `src/panels/` (one file per panel + `PanelFrame`), `App.tsx` (the 2×2 shell)
- `data/skills/` — LLM-authored skills (generated code against the adapter API, version-controlled, one file per skill)

`src/index.ts` is the composition root. `data/runtime/` (outcome logs, param history, the
relabeling table) is git-ignored runtime state, not code.

## Structural debt

None yet — only the adapter contract types exist. Watch for these as the phases land (see
`docs/ROADMAP.md`):

- `reflex/` is the module most likely to accrete (every "the bot died because…" fix wants to land
  there). Keep rules one-per-file under `reflex/rules/` and invariants under `reflex/invariants/`.
- `mc/` is where Minecraft knowledge will try to leak upward ("just check if it's a creeper"). The
  adapter boundary is the benchmark; a leak is a correctness bug, not a style issue.
- `planner/` prompt assembly must stay a pure function of (snapshot, goal, retrieved) → prompt, or
  the bounded-context guarantee quietly erodes.
- `dashboard/` must stay a pure **reader** of the outcome log / ratchet / probe output. The moment it
  needs a datum the log does not carry, the fix is to make the owning module emit it (recorded in
  `docs/BACKLOG.md`), never to have the dashboard reach into the live agent or invent a parallel
  format. It is also a web surface with four panels — keep each panel and the ground-truth join as
  separate files so it does not become a second God-module beside `watch/`. Today
  `dashboard/model/` is a **mirror** of a schema `memory/` has not yet written; when the real
  outcome-log types land, the mirror is reconciled to them (or replaced by an import), never the
  reverse.
