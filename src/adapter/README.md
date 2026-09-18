# src/adapter — world-abstraction / label-stripping adapter

The game-agnostic contract everything above it is written against, and the boundary that makes
Minecraft an honest benchmark. **Types defined; no implementation yet.** The full map is
`docs/ADAPTER.md`; the decisions behind it are ADR-016.

- `adapter.ts` — `GameAdapter`: `capabilities`, `observe`, `inspect`, `act`, `subscribe`,
  `isAlive`, `close`. The agent's only I/O channel.
- `ids.ts`, `geometry.ts` — opaque id namespaces and plain-JSON geometry.
- `observation.ts` — bounded pull `Snapshot`; `teaching.ts` — structured in-game teaching;
  `actions.ts` — the controls and observed results; `events.ts` — push transitions;
  `capabilities.ts` — what an implementation declares it supports.
- `index.ts` — the agent-facing barrel. Layers above the adapter import from here only.
- `labels.ts` (forward minter, `mc/` only) and `groundtruth.ts` (reverse view, `probe/` and
  `watch/` only) — **privileged**, outside the barrel, lint-blocked from the agent layers.

`src/mc/` implements this contract (stub: `src/mc/mineflayer-adapter.ts`); an EvilEye in-engine
harness implements it later over a socket. Lands in ROADMAP P0.
