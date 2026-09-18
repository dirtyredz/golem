# src/watch — human observation (the viewport)

`viewport.ts` serves a prismarine-viewer page (third-person by default) on `VIEWER_PORT` so a
human can open a tab and peek. It is **viewport only**: the dashboard (`src/dashboard/`) frames it
with stats, decisions and logs; nothing of that lives here.

- Attaches through the body hook `src/mc/` exposes (`bundle.body.onBot`), re-attaching to each
  reconnected bot and closing the previous server first.
- Lazy-loads `prismarine-viewer` inside a try/catch. A missing module, a broken native build, or a
  busy port degrades to a logged warning while the bot keeps running headless — a viewer failure
  can never take the agent down (docs/GOTCHAS.md).
- Receives the `GroundTruthView` as a privileged consumer and only carries it for the dashboard's
  legend. The human sees real Minecraft; the agent only ever sees opaque IDs.
- Localhost, no auth (docs/BACKLOG.md "Viewer auth").

Alternative that needs no code: join the same server with a normal client and spectate.
