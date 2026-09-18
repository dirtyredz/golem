# STRUCTURE — golem code-shape map

Status: **P0, P1, and P2 built** (`adapter/` types + label table + navigation costs, `mc/` body with
the P1 actions, `reflex/` rules + invariants + layer, `memory/` tags + mortality + episodic outcome
log + lessons + retrieval, `skills/` loader/executor/signatures/repair, `planner/` client/prompt/
routing/loop, `watch/` viewport, `runner/` lifecycle, `dashboard/` first cut); `learning/`,
`optimizer/`, `probe/` are still README stubs. This file is the intended shape;
`docs/ARCHITECTURE.md` explains how the pieces work together and why.

Last full review: never

## What golem is, in one line

A clean-room naive-player agent: an LLM that is called rarely, sees a game only through an opaque,
label-stripped observation/action contract, and learns the game from scratch. Minecraft is the
calibration rig (known ground truth); the target is the owner's unreleased UE 5.8 game EvilEye,
where the same agent runs as a "where is the game lacking?" QA probe.

## The modules

Calls go **down** the stack (planner → skills → reflex → adapter → game); feedback (events,
outcomes, failures) flows **up**. Everything above the adapter is game-agnostic by construction.

| Layer            | Folder                                                | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                            | Speed / cost                   |
| ---------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1. Planner       | `src/planner/`                                        | Decide goals, author/repair skills, reflect on failures. Assembles a bounded-context prompt each call. The **only** module with an LLM client; it has no web, filesystem, or decompile tools — only skill authoring. **Built (P2, ADR-022/023).**                                                                                                                                                                         | Rare, event-driven, LLM tokens |
| 2. Skill library | `src/skills/` (runtime) and `data/skills/` (authored) | Reusable JS code the planner writes **against the adapter API**; executed under a sandbox+timeout, not reasoned about. Loader / signature index / executor / Voyager repair loop. **Built (P2).**                                                                                                                                                                                                                         | Seconds, free                  |
| 3. Reflex        | `src/reflex/`                                         | Deterministic survival & combat rules over adapter events and a periodic threat scan — flee reacts to damage, not a known health bar (mortality is learned, ADR-017); rules return intents, the layer arbitrates by priority and dispatches with `preempt`; driven by one typed param schema and two immutable hard invariants enforced as a guard over the adapter + the pushed cost table. **Built (P1, ADR-020/021).** | Milliseconds, free             |
| 4. Optimizer     | `src/optimizer/`                                      | Tunes reflex params against a fitness function (bandit / hill-climb / evolutionary). No LLM.                                                                                                                                                                                                                                                                                                                              | Background, free               |
| Adapter          | `src/adapter/`                                        | The game-agnostic contract (`GameAdapter`): bounded pull snapshot + push events over opaque ids, the action vocabulary (`navigate`, `break`, `place`, `interact`, `attack`, `combine`, …), the pushed navigation cost table, capability declaration, and the relabeling table. **See `docs/ADAPTER.md`.**                                                                                                                 | —                              |
| Minecraft body   | `src/mc/`                                             | The Mineflayer implementation of the adapter: connection/reconnect/respawn, the relabeled snapshot, the actions (locomotion, combat, manipulation) with the learned-hazard cost table on the pathfinder, the event bridge, the string audit. The only place Minecraft vocabulary exists. **Built (P0 + P1); one file per responsibility, see `src/mc/README.md`.**                                                        | —                              |

Cross-cutting support modules:

| Folder           | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/memory/`    | External memory: learned hazard/threat tags with evidence + the mortality learner, persisted per world (**built, P1**); the append-only episodic outcome log (the dashboard's contract, ADR-024), semantic lessons, and top-K keyword retrieval (**built, P2**). Never loaded wholesale into a prompt.                                                                                                        |
| `src/learning/`  | The ratchet: last-good vs. candidate versions of mutable skills/params, revert-on-regression, death-spiral guard. Lives outside the avatar; survives death.                                                                                                                                                                                                                                                   |
| `src/probe/`     | What the project produces: discovery-rate scoring of learned lessons against Minecraft ground truth (calibration), and the learnability / game-feel QA report (dead-ends, missing feedback, difficulty spikes, exploits, "couldn't progress").                                                                                                                                                                |
| `src/watch/`     | prismarine-viewer viewport so a human can peek at the bot. Lazy-loaded and failure-isolated; never blocks or crashes the agent loop. Viewport only — the dashboard frames it. **Built (P0).**                                                                                                                                                                                                                 |
| `src/runner/`    | George's process lifecycle: the `ShutdownRegistry` (the flush seam memory/learning register into), the loopback control endpoint + pid file behind `npm run stop`, signal handling. (The P0 stand-in walk was deleted at P2, replaced by the planner's agent loop.) Game-agnostic; never imports `mc/`. **Built.**                                                                                            |
| `scripts/`       | Operator scripts outside the Node process: `george-tray.ps1`, the Windows tray on/off toggle (`npm run tray`).                                                                                                                                                                                                                                                                                                |
| `src/dashboard/` | The human window: a read-only web surface (viewport + stats + decisions + logs) over the agent's existing emissions. Reads `memory/`, `learning/`, `probe/`, embeds `watch/`, and holds the ground-truth view. Pure reader — nothing depends on it. **First cut built (ADR-018): React + Vite + zustand client over a thin express reader; renders all four panels from stub data until the emissions land.** |
| `src/index.ts`   | Composition root: env → runner → body (`groundTruth` + body hook only to watch) → memory (per world) → the invariant guard over `agent` → the reflex layer → the episodic outcome log + the planner's agent loop (when `ANTHROPIC_API_KEY` is set; else reflex-only). Everything above the body gets the GUARDED adapter. Wiring only.                                                                        |

## Dependency direction

```
index.ts
  ├─ planner ──▶ memory (retrieve), skills (author/run), adapter (snapshot types only)
  ├─ skills ──▶ adapter (actions + observations), reflex (primitives: flee/engage)
  ├─ reflex ──▶ adapter (events + actions + navigation costs), memory (tags, mortality, hazard learning)
  ├─ optimizer ──▶ reflex (params only), memory (fitness inputs)
  ├─ learning ──▶ memory, skills, reflex (candidate/last-good swap)
  ├─ probe ──▶ memory (lessons), adapter (label table — un-relabel privileged, with watch + dashboard)
  ├─ watch ──▶ mc (the body hook, read-only), adapter (ground-truth view)
  ├─ dashboard ──▶ memory + learning + probe (read outputs), watch (embed viewport), adapter (ground-truth view)
  ├─ runner ──▶ adapter (barrel types only) — never mc
  ├─ index.ts ──▶ planner (the agent loop), skills (load), memory (outcome log) — wiring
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
  the outcome log for a human to review); no runtime path lets it be overwritten live. It is
  enforced as a frozen decorator over the adapter (`guard.ts`) — the composition root hands the
  guarded adapter to everything above the body — plus the `NavigationCosts` pushed into the body.
- Numeric params live in one typed schema in `reflex/params.ts`; `optimizer/` and `learning/`
  mutate values through `ReflexParamStore.set` / `applyParamPatch` only (unknown keys are errors,
  values clamp to the schema).
- `memory/` tags are earned from the agent's own events (`hazard-learning.ts`) and never written
  from a name; the body resolves opaque→real for the cost table only, inside `mc/`.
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

- `src/planner/` — LLM planner (the only Anthropic-SDK importer), one file per responsibility: `client` (the clean skill-authoring tool set + SDK client), `pricing` (per-call token→cost), `prompt` (the PURE bounded-context assembly), `triggers` (novelty + hard-moment), `planner` (`decide` / `repairSkill`), `loop` (the event-driven agent control loop that replaced the P0 walk). No external-knowledge tools by construction (ADR-022)
- `src/skills/` — skill library runtime, one file per responsibility: `signature` (the skill contract + `SignatureIndex`), `loader` (load/write `data/skills/*.mjs`), `executor` (sandbox + hard timeout), `retry` (the Voyager author/repair loop)
- `src/reflex/` — deterministic reflex layer: `params` (the one typed schema + store), `rule` (intent / rule types + priorities), `flee-point` (shared geometry), `reflex-layer` (subscribe, scan, learn, push costs, arbitrate, dispatch). Sub-homes, one responsibility each:
  - `src/reflex/rules/` — one reactive rule per file (`flee-under-damage`, `flee-low-vital`, `avoid-radius`, `engage-retreat`); each returns an intent, never acts
  - `src/reflex/invariants/` — the hard invariants as fixed code: `lethal-contact` (tags → `NavigationCosts`), `underfoot` (pure geometry), `guard` (the frozen adapter decorator that enforces both)
- `src/optimizer/` — parameter tuning against a fitness function (bandit / hill-climb / evolutionary); no LLM
- `src/memory/` — external memory, opaque ids only: `tags` (hazard/threat tag store + read face), `hazard-learning` (event → tag with the evidence rule), `mortality` (the learned fatal-stat anchor), `store` (per-world `memory.json`, tags + mortality + lessons), `outcome-log` (append-only episodic JSONL, the dashboard contract), `lessons` (semantic lessons store), `retrieval` (top-K keyword retrieval)
- `src/learning/` — the ratchet: last-good/candidate versioning, revert-on-regression, death-spiral guard
- `src/adapter/` — world-abstraction / label-stripping adapter: the game-agnostic observation+action contract and relabeling table (Mineflayer today, EvilEye harness later). One file per face: `ids`, `geometry`, `observation`, `teaching`, `actions`, `events`, `capabilities`, `navigation` (the pushed cost table), `adapter`, barrel `index`; privileged `labels` (minter type), `groundtruth` (reverse view type) and `label-table` (the shared minter + reverse-view implementation, game-agnostic, persisted per world) outside the barrel. **Deliberately flat at 13 files:** each is one face of a single contract and the EvilEye harness reads it as one page; a sub-folder per face would be nesting without a responsibility
- `src/mc/` — Mineflayer implementation of the adapter, one file per responsibility: `config` (env), `session` (connect / reconnect / respawn / plugin load), `world-id`, `handles` (session-scoped entity handles), `perception` (game state → opaque readings), `observe` (snapshot builder), `events` (bot events → adapter events, contact attribution, the string audit), `string-filter` (the audit + `relabelText`), `capabilities`, `mineflayer-adapter` (the `GameAdapter` composition + bundle factory). Sub-home:
  - `src/mc/actions/` — the controls: `dispatcher` (serialization, preempt, effects window), `cancel` (the cancel vocabulary), `navigation` (the pathfinder `Movements` table with the plugin instincts cleared + `applyCosts`), `combat` (pvp melee, hawkeye ranged), `manipulate` (`break` / `place` / `interact` / `use_held` / `select`)
- `src/probe/` — learnability probe: discovery-rate scoring against ground truth (calibration) and the game-feel / QA report
- `src/watch/` — prismarine-viewer viewport for human observation: lazy-loaded, failure-isolated, viewport only (the dashboard frames it)
- `src/runner/` — George's process lifecycle: the shutdown-hook registry (the seam memory/learning flush into), the loopback control endpoint + pid file behind `npm run stop`, signal handling. Game-agnostic: never imports `mc/`. (The P0 stand-in walk was deleted at P2.)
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

Small so far. Watch for these as the phases land (see `docs/ROADMAP.md`):

- `reflex/` is the module most likely to accrete (every "the bot died because…" fix wants to land
  there). Rules are one-per-file under `reflex/rules/` and invariants under `reflex/invariants/`;
  `reflex-layer.ts` (~190 lines) holds learn + push + arbitrate + scan — if a fifth job arrives
  (say, outcome-log emission), extract the arbiter first.
- `mc/events.ts` now carries vitals coalescing, damage attribution, entity/block/inventory bridging,
  and the audit call (~280 lines). The next event kind (`attr_changed`, `teaching`, `signal`)
  should go in a sibling file that the bridge composes, not in the switch.
- `reflex/invariants/guard.ts` probes the body with `observe`/`inspect` per guarded request (one
  cheap snapshot per `break`, two inspects per `navigate`). Fine at reflex cadence; if skills issue
  hundreds of `break`s a minute, cache the last scan's self position from the layer instead.
- `mc/` is where Minecraft knowledge will try to leak upward ("just check if it's a creeper"). The
  adapter boundary is the benchmark; a leak is a correctness bug, not a style issue.
- `planner/` prompt assembly must stay a pure function of (snapshot, goal, retrieved) → prompt, or
  the bounded-context guarantee quietly erodes.
- **[P2, from the P2 push review — abstraction lens]** three small DRY seams in `planner/` worth a
  cheap extraction before they drift: the cached-system-prefix build is inlined twice in
  `planner/prompt.ts` (`assemblePrompt` / `assembleRepairPrompt`) and the cache-breakpoint
  translation twice in `planner/planner.ts` (`decide` / `repairSkill`) — factor a
  `cachedSystemBlocks(signatures)` / `toCachedSystemParam(system)` helper; and the `skill_run`
  outcome-log record (the dashboard contract, ADR-024) is constructed twice in `planner/loop.ts`
  (the `use_skill` path and the `runWithRepair` `onRun` callback) — extract one `logSkillRun(...)`
  closure so a new field can't be added to one site and forgotten in the other. Also `src/index.ts`
  header comment still says "P1 wiring … layers plug in as phases land" — stale now that P2 is wired;
  update to describe the current planner/agent-loop wiring. All cosmetic/DRY, no behaviour change.
- `dashboard/` must stay a pure **reader** of the outcome log / ratchet / probe output. The moment it
  needs a datum the log does not carry, the fix is to make the owning module emit it (recorded in
  `docs/BACKLOG.md`), never to have the dashboard reach into the live agent or invent a parallel
  format. It is also a web surface with four panels — keep each panel and the ground-truth join as
  separate files so it does not become a second God-module beside `watch/`. Today
  `dashboard/model/` is a **mirror** of a schema `memory/` has not yet written; when the real
  outcome-log types land, the mirror is reconciled to them (or replaced by an import), never the
  reverse.
