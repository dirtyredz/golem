---
id: dk-d1c33cd8
type: bug
created: 2026-09-22
status: todo
since: 2026-09-22
area: lint
priority: P1
rank: n
parent:
fixes: []
blocked_by: []
relates: []
---
# Lint rule must also block relative imports into src/mc

From docs/BACKLOG.md (Structural review — P1/P2 findings (2026-09-22 baseline))

- **[P1, Codex] `.oxlintrc.json:35`** — the restricted-import rule blocks Minecraft packages but
  NOT relative imports into `src/mc/`, so `../mc/perception.js` passes enforcement advertised as
  preventing access to the body. **Direction:** add restricted patterns for local `src/mc` paths,
  and cover generated-skill validation separately.
