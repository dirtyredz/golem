# golem

An autonomous, self-improving, **headless** game-playing agent that **knows nothing about the
game**. An LLM is called rarely to set goals and write skills; deterministic code does the
navigating, fighting, and surviving; the agent learns live, in the open world, using respawn as
its reset. Everything it sees is label-stripped (`entity_7`, `block_142`), and it has no web,
wiki, or decompile tools, so it must discover the game the way a first-time player does.

**Why:** Minecraft (Java Edition, via Mineflayer) is the calibration rig — its ground truth is
known, so we can measure how fast and how well the agent discovers reality. The target is the
owner's unreleased UE 5.8 game **EvilEye**, where the same agent runs as a naive-player QA probe and
reports where the game is lacking: confusing mechanics, dead-ends, missing feedback, difficulty
spikes, exploits, "couldn't figure out how to progress."

> Status: **proposal + scaffold.** The design is written up in full; the code is a placeholder.
> Nothing here connects to a server yet.

## Read first

- `STRUCTURE.md` — the code-shape map (what lives where).
- `docs/ARCHITECTURE.md` — how the layers, the learning loop, the bounded-context memory, and the
  cost model fit together.
- `docs/DECISIONS.md` — why each choice was made and what was rejected.
- `docs/ROADMAP.md` — the phases, and what "done" looks like for each.

## Running (eventually)

```sh
npm install
cp .env.example .env         # server host/port, pinned MC version, API key
npm run dev                  # tsx src/index.ts — today prints "golem: not yet implemented"
```

Once P0 lands, `npm run dev` will connect to the configured Java Edition server at the pinned
version, and the agent runs unattended from there.

## Watching

Observation is decoupled from the agent — it costs nothing and never blocks the loop.

- **Browser:** the `src/watch/` module serves a prismarine-viewer page (first- or third-person view
  of the bot's world) on a local port. Open a tab to peek, close it when done. You see real
  Minecraft; the agent only ever sees opaque IDs.
- **In-game:** join the same server with a normal client and spectate.

## Development

```sh
npm run typecheck      # tsc --noEmit
npm run lint           # oxlint
npm run format         # prettier --write .
npm run format:check
npm run build          # tsc → dist/
```

Node 22+. See `CLAUDE.md` for the working conventions in this repo.
