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

| Layer            | Folder                                                | Responsibility                                                                                                                                                                                                                                                                                | Speed / cost                   |
| ---------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1. Planner       | `src/planner/`                                        | Decide goals, author/repair skills, reflect on failures. Assembles a bounded-context prompt each call. The **only** module with an LLM client; it has no web, filesystem, or decompile tools.                                                                                                 | Rare, event-driven, LLM tokens |
| 2. Skill library | `src/skills/` (runtime) and `data/skills/` (authored) | Reusable JS code the planner writes **against the adapter API**; executed, not reasoned about.                                                                                                                                                                                                | Seconds, free                  |
| 3. Reflex        | `src/reflex/`                                         | Deterministic survival & combat rules over adapter events (damage events, stat changes, hazard tags, threat scan) — flee reacts to damage, not a known health bar (mortality is learned, ADR-017); driven by tunable numeric params and immutable hard invariants.                            | Milliseconds, free             |
| 4. Optimizer     | `src/optimizer/`                                      | Tunes reflex params against a fitness function (bandit / hill-climb / evolutionary). No LLM.                                                                                                                                                                                                  | Background, free               |
| Adapter          | `src/adapter/`                                        | The game-agnostic contract (`GameAdapter`): bounded pull snapshot + push events over opaque ids, the action vocabulary (`navigate`, `break`, `place`, `interact`, `attack`, `combine`, …), capability declaration, and the relabeling table. **Contract types exist; see `docs/ADAPTER.md`.** | —                              |
| Minecraft body   | `src/mc/`                                             | The Mineflayer implementation of the adapter: connection, respawn, world queries, and the pathfinder / pvp / hawkeye wiring behind `navigate` / `attack`. The only place Minecraft vocabulary exists. Today: `mineflayer-adapter.ts` signature stub.                                          | —                              |

Cross-cutting support modules:

| Folder           | Responsibility                                                                                                                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/memory/`    | External memory: episodic outcome log (append-only, on disk), semantic lessons (distilled by reflection), learned hazard/affordance tags, top-K retrieval. Never loaded wholesale into a prompt.                                                              |
| `src/learning/`  | The ratchet: last-good vs. candidate versions of mutable skills/params, revert-on-regression, death-spiral guard. Lives outside the avatar; survives death.                                                                                                   |
| `src/probe/`     | What the project produces: discovery-rate scoring of learned lessons against Minecraft ground truth (calibration), and the learnability / game-feel QA report (dead-ends, missing feedback, difficulty spikes, exploits, "couldn't progress").                |
| `src/watch/`     | prismarine-viewer web server so a human can peek at the bot. Never blocks the agent loop.                                                                                                                                                                     |
| `src/dashboard/` | The human window: a read-only web surface (viewport + stats + decisions + logs) over the agent's existing emissions. Reads `memory/`, `learning/`, `probe/`, embeds `watch/`, and holds the ground-truth view. Pure reader — nothing depends on it. Proposed. |
| `src/index.ts`   | Composition root: wires the modules together and starts the loop. Placeholder today.                                                                                                                                                                          |

## Dependency direction

```
index.ts
  ├─ planner ──▶ memory (retrieve), skills (author/run), adapter (snapshot types only)
  ├─ skills ──▶ adapter (actions + observations), reflex (primitives: flee/engage)
  ├─ reflex ──▶ adapter (events + actions), memory (hazard tags)
  ├─ optimizer ──▶ reflex (params only), memory (fitness inputs)
  ├─ learning ──▶ memory, skills, reflex (candidate/last-good swap)
  ├─ probe ──▶ memory (lessons), adapter (label table — un-relabel privileged, with watch + dashboard)
  ├─ watch ──▶ mc (read-only)
  ├─ dashboard ──▶ memory + learning + probe (read outputs), watch (embed viewport), adapter (ground-truth view)
  └─ adapter ◀── mc (implements the contract)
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
- `src/adapter/` — world-abstraction / label-stripping adapter: the game-agnostic observation+action contract and relabeling table (Mineflayer today, EvilEye harness later). One file per face: `ids`, `geometry`, `observation`, `teaching`, `actions`, `events`, `capabilities`, `adapter`, barrel `index`; privileged `labels` (minter) and `groundtruth` (reverse view) outside the barrel
- `src/mc/` — Mineflayer implementation of the adapter: connection, respawn handling, world queries, pathfinder/pvp/hawkeye wiring
- `src/probe/` — learnability probe: discovery-rate scoring against ground truth (calibration) and the game-feel / QA report
- `src/watch/` — prismarine-viewer server for human observation
- `src/dashboard/` — read-only observability web surface (viewport + stats + decisions + logs) over the agent's existing emissions; reads memory/learning/probe outputs, embeds the watch viewport, holds the ground-truth view; privileged un-relabel consumer, nothing depends on it. **A self-contained package** (own `package.json` / `node_modules`, own `tsconfig.json`; ADR-018) so the agent's root install carries no dashboard/UI deps. Sub-homes:
  - `src/dashboard/model/` — the outcome-log envelope + `kind` union, per-kind payloads, the live lane, the API contract (a documented mirror of what the agent modules will emit)
  - `src/dashboard/groundtruth/` — the dual-view join primitives: `opaque-text` (shared id-finder) and the stub `GroundTruthView` implementing `src/adapter/groundtruth.ts`
  - `src/dashboard/sample/` — stub data conforming to `model/`; the only place real names appear (the stub view's backing table)
  - `src/dashboard/server/` — the thin read-only express reader: config, sources, JSON routes, SSE, static-client, app, main (GET/HEAD only)
  - `src/dashboard/client/` — the React 19 + Vite + zustand SPA (one file per panel under `client/src/panels/`, the dual view under `client/src/groundtruth/`, one store under `client/src/store/`; `vite.config.ts` + client `tsconfig.json` live here). Panels split their rendering into small readers: Logs uses `panels/LogSummary.tsx` for the per-kind line; Decisions uses `panels/DecisionCard.tsx` for the decision/revert cards — each panel file holds only filter/search/collapse state
    - `src/dashboard/client/src/controls/` — reusable panel controls, data-agnostic: `FilterChips` (generic multi-select chip row with per-value counts + all/none) and `SearchBox` (controlled text input with clear). Shared by Logs (kind filter) and Decisions (trigger filter); neither knows a record kind
    - `src/dashboard/client/src/groundtruth/` also carries `record-search.ts` — the dual-aware search matcher: a record's opaque ids are expanded with their legend label + learned lessons so a text query matches ground-truth names (`entity_7` matches "creeper")
    - `src/dashboard/client/src/charts/` — chart primitives, one mark per file, hand-rolled inline SVG (ADR-020): `StatTile`, `Sparkline`, `LineChart`, `ColumnChart`, `BarRow`, `EventTimeline`, `Legend`, `ChartTooltip`, plus the pure `scale` / `hover` / `palette` helpers, the `use-width` measure hook, and `charts.css`. Data-agnostic — nothing here knows a record kind
    - `src/dashboard/client/src/stats/` — the Stats panel's content: selectors (`summary` totals, `series` time series, `format`) and one section component per metric area (`VitalsSection`, `DeathsSection`, `DiscoverySection`, `CostSection`, `ThroughputSection`, framed by `StatSection`); `panels/StatsPanel.tsx` only composes them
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
  separate files so it does not become a second God-module beside `watch/`. The Stats panel is the
  one most likely to swell (every new metric wants a tile): it is split into `client/src/stats/`
  (one section per metric, selectors beside them) over `client/src/charts/` (data-agnostic marks);
  a new metric is a new section file plus, at most, a new mark — never a bigger `StatsPanel.tsx`.
- `dashboard/` owns its own `package.json` / `node_modules` (ADR-018); the agent's root manifest must
  stay free of dashboard/UI deps. Its only compile-time reach into the agent is the privileged
  `import type` of `src/adapter/groundtruth.ts` (a sanctioned un-relabel consumer, ADR-016 fork 4) —
  keep it type-only; never let it grow a runtime dependency on an agent module.
