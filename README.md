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

> Status: **P0 built and smoke-tested live.** `src/mc/` connects as George to a local 1.21.4
> server, walks via the pathfinder, dies and respawns, and `src/watch/` serves the viewer; no
> planner yet — George walks eight voxels and waits to be told what to want.

## Read first

- `STRUCTURE.md` — the code-shape map (what lives where).
- `docs/ARCHITECTURE.md` — how the layers, the learning loop, the bounded-context memory, and the
  cost model fit together.
- `docs/DECISIONS.md` — why each choice was made and what was rejected.
- `docs/ROADMAP.md` — the phases, and what "done" looks like for each.

## Running George

```sh
npm install
cp .env.example .env         # server host/port, pinned MC version, ports
npm run dev                  # connect as George, walk, respawn; viewer on VIEWER_PORT
npm run stop                 # graceful stop (flushes the label table, closes the link)
npm run tray                 # Windows: hidden tray icon with Start / Stop / Restart / Quit
```

`npm start` builds to `dist/` first and runs from there. The process survives death (auto-respawn)
and a dropped link (backoff reconnect); stop it with `npm run stop` or the tray, never with
`taskkill` alone, so the shutdown hooks run.

## Server setup (draft — owner to confirm paths and exact steps)

George joins a **local Minecraft Java Edition 1.21.4 server** (ADR-019; 1.21.1 is the fallback).

1. **Java 21** is required by 1.21.4 servers (`java -version` should say 21).
2. Use **vanilla** `server.jar` for 1.21.4 or a **clean Paper 1.21.4** build — no custom plugins.
   Plugins that add NBT to the login/registry packets trigger a `PartialReadError` in the 1.21.4
   protocol and George cannot log in.
3. In `server.properties`: `online-mode=false` (George has no Mojang account; LAN only — never
   expose this server), `server-port=25565` (or whatever `MC_PORT` says), and accept `eula.txt`.
4. Start the server, wait for "Done", then `npm run dev`. To test respawn, `/kill George` from the
   server console; George respawns and walks again.
5. `.env` keys the runner reads: `MC_HOST`, `MC_PORT`, `MC_VERSION`, `MC_USERNAME`, `VIEWER_PORT`,
   `GEORGE_CONTROL_PORT`, `DATA_RUNTIME_DIR`. Runtime state (the per-world label table, the pid
   file) lands under `DATA_RUNTIME_DIR`.

Exact install paths and the start command for this machine's server are the owner's to fill in.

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
npm test               # node:test suites under test/ (no server needed)
```

Node 22+. See `CLAUDE.md` for the working conventions in this repo.
