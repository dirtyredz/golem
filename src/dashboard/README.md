# src/dashboard — the human window

A read-only web surface over what George already emits: **Viewport** (embeds `src/watch/`),
**Stats**, **Decisions**, **Logs**, with the dual opaque-vs-ground-truth view (`entity_7 = creeper`)
on every id. Pure reader: nothing in the agent path imports this. ARCHITECTURE §8, ADR-018.

## Self-contained package

The dashboard is **its own npm package** (this directory's `package.json` / `node_modules`), so the
agent's root `golem` install carries **zero** dashboard/UI deps (React, Vite, zustand, express) —
ADR-018. It has its own toolchain (TypeScript pinned to 5.x, oxlint, prettier, tsx) and its own
scripts. Run everything from **this directory** (`src/dashboard/`), never from the repo root.

## Run

```
cd src/dashboard
npm install          # once — installs the dashboard's own deps under src/dashboard/node_modules

npm run build        # vite → <repo>/dist/dashboard-client (the built SPA the server serves)
npm start            # express reader on http://127.0.0.1:3008 (API under /api), George's real
                      # on-disk data (world auto-discovered under data/runtime/, or pinned via
                      # DASHBOARD_WORLD_ID)
npm run dev          # same server, watch mode (tsx)
npm run dev:client   # vite dev server for the client, /api proxied to a running `npm start`

npm run typecheck    # server tsconfig + client tsconfig
npm run lint         # oxlint
npm run format:check # prettier
```

Build the client first (`npm run build`) so `npm start` serves the SPA; until then the reader shows a
"client not built" placeholder while the API stays up.

Localhost on the machine George runs on, no auth (ADR-018). Env (all optional, see the repo-root
`.env.example`): `DASHBOARD_HOST`, `DASHBOARD_PORT` (default 3008), `DASHBOARD_VIEWPORT_URL` (default
`http://localhost:${VIEWER_PORT:-3007}` — the `src/watch/` viewer), `DASHBOARD_API_BASE`,
`DASHBOARD_CLIENT_DIR`, `DATA_RUNTIME_DIR` (default `data/runtime`), `DASHBOARD_WORLD_ID` (pins the
world dir under `DATA_RUNTIME_DIR`; otherwise the newest world is auto-discovered). If no world data
is found yet, the dashboard serves empty and logs a warning — start George first, or point
`DASHBOARD_WORLD_ID` at an existing run. Build-time for the client: `VITE_DASHBOARD_API_BASE` (must
match the server's base).

## Shape

- `model/` — the outcome-log envelope + `kind` union, per-kind payloads, the live lane, the API
  contract. A **mirror** of what the agent modules will emit; reconciled to `src/memory/`, never
  the reverse.
- `groundtruth/` — the join primitives: `opaque-text` (shared) and the `GroundTruthView`, with
  `real-groundtruth` (loads the persisted label table's reverse view — the one `main.ts` wires)
  alongside the unused `stub-groundtruth`.
- `sample/` — stub data conforming to `model/`, the only place real names appear; an inert compiling
  stub with zero importers on the real path (`docs/BACKLOG.md`).
- `server/` — thin read-only express: config, sources, JSON routes, SSE, static client, app, main.
- `client/` — React 19 + Vite + zustand SPA; one file per panel under `src/panels/`, the dual view
  under `src/groundtruth/`, one store under `src/store/`, the Stats panel's sections + selectors
  under `src/stats/`, and the inline-SVG chart primitives (no charting dep, ADR-020) under
  `src/charts/`.
