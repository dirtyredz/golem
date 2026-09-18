# ROADMAP — phased plan

Each phase ends with something a human can watch. Minecraft phases (P0–P5) build and calibrate the
agent; P6 is the transfer to EvilEye and is deliberately last. Status as of 2026-09-18: proposal
and scaffold only; no phase started.

## P0 — Body, adapter skeleton, watch

- `src/mc/`: connect to a pinned-version Java server, auto-respawn, reconnect.
- `src/adapter/`: the contract (types), the relabeling table, and `goto` via pathfinder. Even the
  first hello-world walk goes through opaque IDs so the boundary exists from day one.
- `src/watch/`: prismarine-viewer up; open a tab and watch the bot walk to a coordinate.
- **Done when:** `npm run dev` connects, walks somewhere, respawns after `/kill`, and the viewer
  shows it. No LLM involved.

## P1 — Reflex layer and survival invariants

- `src/reflex/`: params schema; flee-at-health, avoid-radius, engage/retreat; the two hard
  invariants (`lethal-contact` blocks impassable, never remove the block underfoot).
- `src/mc/`: `attack` (pvp), `aim` (hawkeye), `dig` / `place` / `use`, full string-channel
  filtering in the adapter.
- `src/memory/` (minimal): hazard/affordance tag store so a damage event can tag `block_142`.
- **Done when:** the bot survives a night in the open on reflexes alone, and its first lava death
  is its last (the tag sticks and the pathfinder routes around it). Unit tests on every invariant.

## P2 — Skill library, planner, retrieval

- `src/skills/`: loader, sandboxed executor with timeout, signature index; `data/skills/` lands.
- `src/planner/`: event triggers, bounded-context prompt assembly to a fixed budget, prompt
  caching, Haiku/Sonnet routing with the Opus trigger, the Voyager author/repair loop. The LLM
  client is constructed with **no tools**; a test asserts the tool list is empty.
- `src/memory/`: episodic outcome log, lessons store, top-K keyword retrieval.
- **Done when:** the bot sets its own goals, writes and reuses skills, and the per-call token
  count is flat across an hour of play. Cost table re-derived from real numbers.

## P3 — Learning loop (the ratchet)

- `src/learning/`: last-good/candidate for skills and param sets; revert-on-regression;
  death-spiral guard raising `rethink`; ratchet state persisted to disk and git.
- **Done when:** an injected bad mutation is reverted automatically within one evaluation epoch, and
  a forced death-spiral triggers exactly one planner rethink.

## P4 — Optimizer, memory compaction, cost hardening

- `src/optimizer/`: fitness function; bandit over discrete candidates; hill-climb.
- `src/memory/`: reflection compaction (raw window → lessons → discard); vector retrieval if
  keyword proves too weak.
- Cost hardening: per-hour token budget with a hard stop; decisions-per-hour trend on the outcome
  log should be flat or declining.
- **Done when:** a 24-hour unattended run stays under the budget and deaths/hour trend down.

## P5 — Calibration probe on Minecraft

- `src/probe/`: score learned lessons against Minecraft ground truth (which hazards, drops,
  recipes, and behaviours were discovered, how fast, how many deaths each cost); emit the first
  learnability / game-feel report from the outcome log.
- **Done when:** the report reads as a plausible playtest write-up from a first-time player, and the
  discovery-rate numbers are stable across two fresh worlds with different label permutations.

## P6 — EvilEye transfer (after all of the above)

- Build the UE 5.8 in-engine observation/action harness in the EvilEye repo (`projects/EvilEye`)
  implementing the adapter wire contract — the gating dependency; UE has no Mineflayer.
- Point golem at it with `src/mc/` swapped for the EvilEye implementation; no changes above the
  adapter.
- Run as a naive-player QA probe; produce the "where the game is lacking" report.
- **Done when:** the report surfaces at least one real design issue the owner did not already know.
