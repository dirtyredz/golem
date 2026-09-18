# src/watch — human observation

Serves a prismarine-viewer page (first- or third-person view of the bot's world) on a local port so
a human can open a tab and peek. Reads from `src/mc/` only, never from the agent loop; a viewer
failure must never take the agent down. The human sees real Minecraft — this is the second of the
two modules allowed to un-relabel opaque IDs. Costs zero tokens.

Alternative that needs no code: join the same server with a normal client and spectate.

Lands in ROADMAP P0.
