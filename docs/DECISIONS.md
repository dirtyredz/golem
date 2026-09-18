# DECISIONS — architecture decision records (newest first)

Format: context → decision → rationale → rejected alternatives. All are **proposed** as of
2026-09-18; none has been exercised by running code yet.

## ADR-020 — Dashboard charts are hand-rolled inline SVG, no charting dependency

- **Context:** ARCHITECTURE §8a.2 asks the Stats panel for vitals trends, a deaths timeline,
  discovery-rate vs. ground truth, cumulative cost, and throughput per epoch — five small charts
  in one panel of a four-panel grid. The obvious move is a charting library (Recharts, Chart.js,
  visx); the dashboard is a self-contained package (ADR-018), so the dependency would be its own,
  but it would still be the largest thing in the bundle by far.
- **Decision:** Charts are **hand-rolled inline SVG React components** under
  `client/src/charts/` — one mark per file (`Sparkline`, `LineChart`, `ColumnChart`, `BarRow`,
  `EventTimeline`, `StatTile`) over pure `scale` / `hover` helpers and one shared tooltip. Colour is
  a small validated palette (four categorical slots stepped per light/dark surface, a fixed
  status pair) as CSS custom properties in `styles.css`, so charts theme with the app. Every
  plotted chart carries the hover layer (crosshair / per-mark tooltip), a legend for ≥2 series,
  and a table or visible values as the non-hover read. The Stats panel itself is split into one
  section per metric (`client/src/stats/`), composed by `StatsPanel.tsx`.
- **Rationale:** at this grain (≤ ~100 points, five forms) a library buys nothing the ~700 lines
  of primitives do not, and costs a 100–300 kB dependency, its own theming layer to fight, and a
  second opinion on marks. Inline SVG keeps the package lean, the marks exactly to spec (thin
  lines, capped columns, surface rings, recessive hairline grid), and the dual-view `DualId`
  renderable inside tooltips and tile labels — which a library's string-label API would not allow.
- **Revisit when:** a chart needs zoom/brush, >1k points, or a form the primitives do not cover
  (heatmap, scatter). Then add the library to the **dashboard's** `package.json`, never the root.
- **Rejected:** Recharts / Chart.js / visx now — weight and theming friction for five small
  charts; a canvas renderer — no DOM for the dual-view labels in tooltips; drawing charts in the
  Viewport panel's iframe — wrong panel, and it couples stats to the viewer being up.

## ADR-018 — Dashboard framework: React + Vite + zustand SPA over a thin read-only express reader, as a self-contained package

- **Context:** ROADMAP P7 and ARCHITECTURE §8 name the observability dashboard — four panels
  (Viewport, Stats, Decisions, Logs) over what George already emits, with the dual
  opaque-vs-ground-truth view. `docs/BACKLOG.md` left the framework "deferred, a build-phase
  decision," suggesting a light static SPA + SSE reusing the express/socket.io that
  `prismarine-viewer` already pulls in. Building the first cut forced the choice, and also forced a
  packaging choice: the first attempt bolted the browser toolchain (React/Vite/zustand/express) into
  the **agent's root `package.json`**, which bloats the headless agent's install and made two
  sessions collide on one manifest.
- **Decision:**
  1. **Framework = React 19 + Vite + zustand SPA**, served by a **thin read-only express reader**
     that exposes a JSON snapshot (`GET /api/{config,log,groundtruth}`) plus an SSE live lane
     (`GET /api/stream`) over the outcome log and the `stat_sample` lane. GET/HEAD only (405 on
     anything else), no request body ever parsed, no directory traversal, no auth.
  2. **Self-contained as its own package** (`src/dashboard/package.json`, its own `npm install` /
     `node_modules`). The root `golem` `package.json` carries **zero** dashboard/UI dependencies and
     no dashboard scripts — the headless agent installs none of React/Vite/zustand/express. The
     dashboard runs via its own scripts (`dev`, `build`, `start`). Chosen over an npm workspace
     because the root has heavy agent-only deps (mineflayer, prismarine-viewer) and the whole point
     is to decouple the two install graphs; a workspace would re-entangle them for the sake of a
     shared install the two halves do not otherwise need.
  3. **Deployment target is localhost-first** — George runs on the owner's PC and the dashboard
     binds loopback (`127.0.0.1:3008`) with no auth, inheriting the same "local only" posture as the
     viewer (ADR-016 / BACKLOG viewer-auth note). The viewport panel embeds the `src/watch/`
     prismarine-viewer at `:3007`.
  4. **TypeScript stays pinned to 5.x** for the dashboard as for the agent — the toolchain must not
     let an install pull TS 7.x.
- **Rationale:** React + Vite + zustand is the owner's house stack across their other web apps, so
  the dashboard is maintainable with no new context; the four panels are live/interactive (SSE
  updates, the dual-view toggle, per-panel state) from day one, which the light option would have to
  grow into anyway. The self-contained package keeps the agent's runtime install lean and lets the
  dashboard evolve on its own toolchain without touching the agent manifest. The dashboard remains a
  pure reader (ARCHITECTURE §8b, STRUCTURE debt note): it invents no record format and reaches into
  no live agent state.
- **Open question (deferred):** **public deployment.** George runs on the owner's PC and the owner
  does **not** want an inbound tunnel or exposed port. A future "watch from anywhere" option is a
  **push-to-hosted** model (the reader pushes snapshots/events outward to a hosted surface), never an
  inbound hole into the home machine. Design deferred to a later phase; not settled here.
- **Rejected:** a light **vanilla SPA + SSE** with no component framework (BACKLOG's original
  suggestion) — fine for a static log tail, but the panels are interactive and the owner already
  runs React+Vite elsewhere, so it would trade familiarity and headroom for a marginally smaller
  bundle; bolting the UI deps into the **root manifest** (the first cut) — bloats the headless
  agent's install and collides sessions on one file, the very problem this ADR fixes; an **npm
  workspace** sharing one root install — re-entangles the agent and UI install graphs that this
  decision exists to separate.

## ADR-017 — Mortality is discovered, not declared — no life stat is given

- **Context:** ADR-016 fork 6 kept one thing on the "given" side of the framing/answers boundary:
  which `stat_N` is `life` (marked with a `life: true` flag on the stat declaration). The argument
  was that survival is motivation, and a player reads their health bar off the screen in the first
  minute. On review that argument does not hold: a real first-time player is **not** told which bar
  is fatal — they learn it by taking damage and dying. Handing the agent a `life` flag hands it an
  answer the benchmark should be measuring.
- **Decision:** Remove the notion of a pre-declared life stat entirely. `StatDeclaration` carries
  only opaque `id`, `min`, `max` — no field names or implies which stat ends the body. The agent
  **discovers mortality by dying**: it correlates, from its `died` / `respawned` events (the `died`
  event carries `statsAtDeath`), which `stat_N` depleting predicts death, and stores that as a
  learned lesson (`src/memory/`) fed to the reflex/optimizer. Damage remains perceivable from day
  one via the `damaged` event (see the reflex reframe in ADR-015 and `src/reflex/README.md`), so the
  agent is not blind to harm before it learns what is fatal — it just does not know which vital is
  the fatal one until it has died a few times.
- **Rationale:** It keeps the probe honest — "does the game teach the player what will kill them, and
  how fast do they learn it?" is exactly the naive-player QA signal the project exists to produce
  (ADR-014). It is consistent with discoverability as the measured output (ADR-014) and with the
  framing-vs-answers boundary (ADR-012): controls, the objective, and generic damage-reaction stay on
  the fair "framing" side; "which stat is life" moves to the "answers" side, discovered in-game, not
  given. It transfers to EvilEye unchanged, where no stat is labelled anyway. Accepted cost: more
  deaths in early runs before the anchor is learned — itself a measurement, not a defect.
- **Rejected:** keeping the `life: true` flag (what ADR-016 fork 6 had) — hands the agent the one
  answer the survival probe should measure and removes a discovery the benchmark exists to observe;
  telling the agent "avoid the stat that goes down when you take damage" out-of-band — an out-of-band
  mechanic hint, forbidden by ADR-012. See ADR-012 (boundary), ADR-014 (discoverability), ADR-016
  (fork 6, now amended).

## ADR-016 — The adapter contract: shape, relabeling scheme, and the privileged channel

- **Context:** ADR-010/011/012 name the adapter as the clean-room boundary and the EvilEye
  transfer spec. The types now exist (`src/adapter/`, see `docs/ADAPTER.md`); six forks had to be
  settled to write them.
- **Decisions:**
  1. **Opaque ids are minted on first sight from a seeded shuffle**, keyed by `(kind, canonical
key)`, persisted append-only per world. Rejected: a dense first-seen counter (leaks
     commonality — `block_1` would be the ground you spawn on); pre-shuffling a full type registry
     up front (needs a registry EvilEye cannot supply; the shuffle gives the same non-leak without
     it).
  2. **Observation is pull + push.** `observe()` returns a bounded snapshot on demand; `subscribe()`
     pushes transitions for the reflex layer. Bound: axis-aligned local volume, exposed-face
     blocks only, nearest-first caps, truncation flags echoed back. Rejected: push-only (the
     planner would have to keep state — violates "the world is its own memory"); pull-only (a
     damage event polled at planner cadence is far too slow for reflexes); a sphere (no cheaper,
     harder to chunk on the engine side).
  3. **Teaching content is structured, text is capability-gated.** `milestone` / `pattern` /
     `structure` / `demonstration` / `hint` over opaque refs; free text only under
     `teaching.text`, off on the calibration rig, on for EvilEye. Rejected: always passing
     relabeled text (recognisable phrasing leaks priors on Minecraft); never passing text (kills
     the ability to test text hints on a game that has no priors).
  4. **The ground-truth channel is a separate interface, isolated three ways** — unreachable from
     `GameAdapter`, excluded from the agent-facing barrel, and a lint error in the agent layers.
     Implementations return `{ agent, groundTruth }` and the composition root splits them. Rejected:
     a `resolve()` method on the adapter behind a "probe only" comment (a convention, not a
     structure); a separate process for probe/watch (correct but heavy for what is an import rule).
  5. **Action granularity is one level above raw input**, with `navigate` as a single
     deterministic call and `move` as the raw-controls escape hatch; results are observed effects
     with a fixed failure vocabulary. Rejected: raw-input-only (the LLM would steer, ADR-005);
     task-level actions like "gather N of X" (that is a skill — it belongs in `data/skills/`, not
     the contract).
  6. **Capabilities are a data declaration** (`actions[]`, `events[]`, limits, stats as opaque
     `stat_N` with bounds only, `teaching`, `respawn`, `tickRate`) queried at runtime. Rejected:
     per-game interface variants (`MinecraftAdapter extends GameAdapter`) — the layers above would
     branch on the game, which is the leak the contract exists to prevent.
- **Amended by ADR-017:** fork 6 originally marked one stat with a `life: true` flag ("also given,
  deliberately: which stat is life"). That flag was **removed** by owner ruling — mortality is
  discovered, not declared. Stats are now fully opaque; nothing in the declaration says which one is
  fatal. Everything about stats, including which is life, is learned. See ADR-017.
- **Rationale:** each choice keeps the surface implementable by an in-engine harness over a socket
  (plain JSON data, no Mineflayer-only assumption) while making the leak paths fail at lint time.

## ADR-015 — Goals are generated, not given — an intrinsic drive stack

- **Context:** A clean room has no quest list and no scripted objectives (that would be external
  game knowledge, ADR-009/ADR-010). Something still has to make the agent want to do anything, or it
  stands still and discovers nothing.
- **Decision:** Goals come bottom-up from a drive stack: (a) a hardcoded low-level survival appetite
  stated **generically** — avoid the `died` outcome and avoid negative state changes (react to
  `damaged` events and death), **not** "keep the health stat up," because the agent is not told which
  stat is life (ADR-017); "keep `stat_X` up" is a **learned refinement** the agent adds once it has
  discovered, by dying, which vital predicts death. The appetite is a motivation to not-die, never a
  labelled "hunger" or "health"; (b) a curiosity/novelty drive — intrinsic utility for encountering
  new entities, items, or
  state-transitions, which is what makes it explore at all; (c) an LLM-authored capability-expansion
  curriculum — the planner proposes the next goal that is novel-but-achievable given current
  inventory and skills (Voyager-style self-curriculum); (d) an optional owner objective at the top
  ("survive and expand capabilities"; for EvilEye, "make progress").
- **Efficiency / anti-toil drive (a shape of the utility, not a hardcoded goal).** The utility
  rewards **progress-per-effort** (throughput over time), not task completion, so **automation is an
  emergent behaviour rather than a named goal**: hand-gathering the 500th unit scores far worse than
  building a mechanism that produces it passively, driving the agent to "set it up once, harvest
  forever." Three forces produce it: (a) efficiency in the metric — outcomes per unit time/effort;
  (b) novelty decay — the 500th identical action yields zero curiosity reward, so grinding collapses
  and the agent is pushed toward novel actions, including "make this happen without me"; (c)
  resource bottlenecks — ambitious self-curriculum goals outstrip manual labour, and automation is
  the solution to "my ambitions outstrip my hands." The drive to automate is game-agnostic and
  transfers to EvilEye; the mechanics of automation must still be **discovered** (see `docs/GOTCHAS.md`).
- **Guardrail:** the target is progress-per-effort, **not effort-minimization** — a pure
  effort-minimiser degenerates to idleness (do nothing = zero effort). Curiosity and the owner
  objective keep it driven; efficiency only shapes _how_ it pursues goals. Frame the utility as
  maximise (progress × novelty) ÷ (time × effort).
- **Rationale:** It doesn't receive goals, it grows them — and the ceiling of that growth is the
  report. Bottom-up drives transfer to EvilEye unchanged; a quest list would not.
- **Rejected:** an external quest list / scripted goals — no transfer to EvilEye, and it defeats the
  clean room. Hardcoding "build farms" as a goal — that is a mechanic, not a drive; it wouldn't
  transfer and would hand the agent an answer the probe should measure.

## ADR-014 — Discoverability is the measured output; a plateau is a signal, not a failure

- **Context:** The project exists to measure how far and how fast a naive agent uncovers a game's
  real mechanics. What counts as "success" of a run has to be defined, or a stuck agent looks like a
  broken one.
- **Decision:** `src/probe/` measures discovery rate and depth against known ground truth
  (Minecraft). When the agent cannot discover a mechanic — e.g. a multi-block ritual structure
  (Nether portal, iron golem, wither) — that plateau **is the finding**: "undiscoverable from
  in-game information alone."
- **Rationale:** The plateau is exactly the QA signal the project produces. On EvilEye the same
  plateau names a mechanic a real first-time player cannot find on their own.
- **Rejected:** treating "didn't build the wither" as the agent being dumb — that discards the
  measurement the probe exists to make.

## ADR-013 — The fix for a discoverability gap is in-game teaching, and the agent tests whether it works

- **Context:** Given a plateau (ADR-014), how is a gap closed without contaminating the benchmark?
  Minecraft's cryptic mechanics were never found by blind play — the Nether portal, wither, and iron
  golem were disclosed by the devs (dev blogs, snapshot changelogs, Minecon), pulled from game files
  by dataminers, and propagated by the wiki/community; Mojang later added the recipe book and
  advancements (≈1.12) specifically to teach in-game what previously required the wiki. EvilEye has
  no community, wiki, or dev firehose, so anything not teachable in-game is invisible to a fresh
  player.
- **Decision:** A gap is closed by adding an **in-game affordance** the agent perceives through the
  adapter like any player — an advancement/achievement nudge, a demonstrated example structure, a
  hint, an NPC that shows it — never by external docs or out-of-band hints. Whether the agent then
  discovers the mechanic tests whether the teaching actually communicates. Test loop: plateau → add
  in-game affordance → re-run → did discovery happen?
- **Rationale:** The recipe-book/advancements retrofit is the template: teach inside the game what
  otherwise needs the wiki. This is the one sanctioned channel for mechanics (ADR-012).
- **Rejected:** fixing gaps with external documentation or whispered hints — converts a measurement
  into a given and destroys the benchmark.

## ADR-012 — Framing vs. answers — the contamination boundary for what we may tell the agent

- **Context:** Some things must be told to the agent for it to act at all; others would hand it the
  answers the probe is supposed to measure. The line between the two has to be explicit.
- **Decision:** **Fair to tell it** (a real player gets these too): the action vocabulary / controls
  (interface knowledge, not game knowledge — the agent needs its action space defined to act at all);
  the objective/directive (what to want, not how); low-level survival appetites (motivation, not
  method). **Not allowed:** mechanics, recipes, structure patterns, or any answer delivered
  out-of-band — that converts a measurement into a given and destroys the benchmark. In-game
  teaching (ADR-013) is the sanctioned channel for mechanics: it arrives through the adapter as
  perceived game content, exactly where a real player would learn it.
- **Rationale:** One-line rule: tell it the controls and the goal; never tell it the mechanics —
  teach those inside the game.
- **Rejected:** out-of-band recipe/mechanic hints — the fastest way to inflate the calibration score
  and invalidate the EvilEye report.

## ADR-011 — Game-agnostic adapter contract so the same agent retargets to EvilEye

- **Context:** golem exists to become a naive-player QA probe for the owner's UE 5.8 game EvilEye.
  Minecraft is the calibration rig, not the product.
- **Decision:** Everything above `src/adapter/` (planner, skills, reflex, optimizer, memory,
  learning) is written against a game-agnostic observation/action contract. `src/mc/` is one
  implementation of it; an EvilEye in-engine harness will be another. Authored skills target the
  adapter API, so the skill library and lessons transfer too.
- **Rationale:** The whole point is transfer. A Minecraft-specific bot would have to be rewritten,
  and its measured discovery rate would say nothing about the EvilEye run.
- **Rejected:** a Minecraft-specific bot (Mineflayer types leaking into every layer) — fastest to
  write, zero transfer value.

## ADR-010 — Abstraction / relabeling adapter to neutralise pretrained priors

- **Context:** The base model already knows Minecraft (creepers explode, diamonds are under y=16).
  A benchmark on a game the model knows measures recall, not discovery.
- **Decision:** The adapter strips every identifying label before the agent sees the world.
  Entities, blocks, items, chat, death messages, biomes, and recipes become opaque IDs
  (`entity_7`, `block_142`, `item_289`) from a persisted random permutation. The agent must learn
  "entity_7 rushes and explodes" from observation alone. Only `src/probe/` and `src/watch/` may
  un-relabel.
- **Rationale:** Priors have nothing to grab, so Minecraft becomes an honest benchmark. It is also
  exactly the interface EvilEye will present, where every entity is opaque by nature.
- **Rejected:** a "reason only from what you observe" prompt instruction — unverifiable, and models
  demonstrably leak priors under such instructions; also gives a different interface than EvilEye.

## ADR-009 — Clean room: no external-knowledge tools, by construction

- **Context:** An agent that can search the web or read decompiled game code will "discover" the
  game by lookup, which defeats the QA purpose and cannot transfer to an unreleased game.
- **Decision:** The planner's LLM client is constructed with no tools other than skill authoring.
  No web search, fetch, filesystem, shell, or decompiler exists in the process. Inputs are the
  adapter and the agent's own memory stores only. Documented as a hard invariant in
  `docs/GOTCHAS.md`; enforced by simply not providing the tools.
- **Rationale:** A prompt-level rule is a request; an absent tool is a fact.
- **Rejected:** letting it consult a wiki or decompile Minecraft — defeats the purpose, does not
  transfer, and would inflate the calibration score.

## ADR-008 — Planner on Haiku/Sonnet by default, Opus only for hard moments

- **Context:** Cost must stay flat over a long lifetime; most decisions are "pick the next goal,
  pick a skill".
- **Decision:** Route planner calls to Haiku or Sonnet. Opus is reachable only through an explicit
  trigger (repeated failure across N attempts, death-spiral rethink, long-horizon planning).
- **Rationale:** With bounded context and prompt caching, a Sonnet-class model handles routine
  decisions well; Opus per decision would multiply the hourly cost for little gain.
- **Rejected:** Opus everywhere — simpler, several times the cost. Local models — possible later;
  deferred to `docs/BACKLOG.md`.

## ADR-007 — Reflex code immutable at runtime; params tunable

- **Context:** The agent mutates itself. Some mutations must not be possible, or a bad LLM edit
  could delete the rule that keeps it out of lava.
- **Decision:** The reflex layer is split into **invariants** (fixed, tested, version-controlled
  code — never live-mutated; the planner may only propose a diff for human review) and **params**
  (a typed schema of numbers the optimizer and the ratchet may set through the candidate slot).
  Hazard identity is **learned** (a tag in memory), so the invariants stay game-agnostic.
- **Rationale:** Qualitative safety is a code-review concern; quantitative tuning is a search
  problem. Separating them lets the optimizer run unattended with a bounded blast radius.
- **Rejected:** letting the planner rewrite reflex rules freely (a single bad edit kills the run and
  the ratchet cannot detect a missing rule until it dies); freezing params too (no self-improvement).

## ADR-006 — Bounded, externalised memory instead of a growing context

- **Context:** The obvious agent loop appends every observation and decision to one conversation.
  Token cost per call then grows linearly, lifetime cost quadratically.
- **Decision:** Every planner call assembles a fresh prompt to a fixed budget: cached system prompt
  - skill signatures, fresh world snapshot, current goal + last N failures, top-K retrieved skills
    and lessons. Memory lives outside the prompt in three layers — procedural (skills/params),
    episodic (append-only log), semantic (distilled lessons) — and is queried, never loaded.
- **Rationale:** Constant per-call cost; lifetime cost = decisions × flat cost. The live world is
  re-queried instead of remembered, so spatial state never goes stale.
- **Rejected:** growing chat with periodic summarisation — still grows between compactions and
  loses the "world is its own memory" property.

## ADR-005 — Deterministic A\* pathfinding, never LLM route planning

- **Context:** Navigation is the most frequent action and must be reliable and fast.
- **Decision:** `adapter.goto(target)` is a deterministic call into `mineflayer-pathfinder` (A\*)
  inside `src/mc/`. Learned hazard blocks are pushed into the movement-cost table. The LLM only
  names destinations.
- **Rationale:** Route planning is a solved problem; doing it with tokens is slow, expensive, and
  worse. This alone removes the majority of would-be LLM calls.
- **Rejected:** LLM step-by-step movement (per-tick calls, the exact cost bomb ADR-006 avoids);
  vision-based navigation (5–20× the cost, slower, and unnecessary with structured state).

## ADR-004 — Skill library + external memory instead of model-weight fine-tuning

- **Context:** "Self-improving" could mean updating weights or updating what the fixed model has to
  work with.
- **Decision:** Learning is stored as code (skills), numbers (params), and text (lessons), all
  outside the model. The model is a fixed, off-the-shelf API model.
- **Rationale:** Free to store, instant to apply, inspectable and revertible by the ratchet, and it
  makes the skill library the thing that drives decisions-per-hour down over time. Fine-tuning is
  slow, expensive, opaque, and would need a training pipeline the project does not have.
- **Rejected:** RL / fine-tuning on outcome data — kept as a research track in `docs/BACKLOG.md`.

## ADR-003 — Respawn is the reset; no sandbox or simulator

- **Context:** A self-mutating agent needs a safe place to try things.
- **Decision:** Run mutations for real in a non-hardcore world. Death = respawn = a free, reversible
  reset. The **ratchet** (last-good/candidate versions, revert-on-regression, death-spiral guard)
  lives in the Node process and on disk, outside the avatar, so the body resets and the lessons
  survive.
- **Rationale:** A sandbox duplicates what respawn already provides, would be odd to watch, and
  would have to be kept in sync with the real world. Learning in the open is also the point of the
  EvilEye QA run — a naive player dies and retries too.
- **Rejected:** a separate headless simulator per candidate (double infrastructure, drift, nothing
  to watch); hardcore mode (death would be terminal, so no cheap resets).

## ADR-002 — Minecraft Java Edition via Mineflayer for the calibration rig

- **Context:** Need a game with known ground truth, a headless structured-state client, and
  deterministic movement/combat libraries.
- **Decision:** Java Edition, one Mineflayer-supported version pinned per world (see
  `docs/GOTCHAS.md`), with `mineflayer-pathfinder`, `mineflayer-pvp`, `minecrafthawkeye`, and
  `prismarine-viewer`.
- **Rationale:** Mineflayer exposes the entire world as data — no screenshots, no vision cost — and
  its ecosystem covers navigation, combat, aiming, and viewing. Everything a human learns about
  Minecraft is documented, so the probe's discoveries can be scored.
- **Rejected:** Bedrock Edition — far weaker headless tooling, much harder to bot; deferred to
  `docs/BACKLOG.md`. A vision loop on a real client — expensive, slow, and unnecessary.

## ADR-001 — The LLM is the rare brain; everything else is deterministic code

- **Context:** The project must run unattended for long periods at low, flat cost.
- **Decision:** Four layers — LLM planner (rare, event-driven), skill library (executed code),
  reflex (deterministic, ms latency, tunable params), optimizer (no LLM). The LLM decides goals and
  writes skills; it never runs per tick, never steers, never fights.
- **Rationale:** Cost tracks decisions, not play time. Latency-critical behaviour (dodging,
  fleeing) is physically impossible at LLM speed anyway.
- **Rejected:** LLM-in-the-loop per tick (cost and latency both fail); pure scripted bot (no
  learning, no transfer).
