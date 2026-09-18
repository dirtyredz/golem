/**
 * Serves the built React client. Locked to the one directory: `express.static` refuses `..`
 * traversal and dotfiles, there is no directory listing, and the SPA fallback returns only
 * `index.html`. When the client has not been built, a plain placeholder says so (no paths).
 */

import { existsSync } from "node:fs";
import { join } from "node:path";

import express, { type Router } from "express";

const NOT_BUILT_HTML = `<!doctype html><meta charset="utf-8"><title>golem dashboard</title>
<body style="font-family:system-ui;margin:3rem;color:#333">
<h1>golem dashboard</h1>
<p>The client has not been built. Run <code>npm run dashboard:build</code>, then reload.</p>
<p>The read-only API is up: <a href="./api/log">/api/log</a>, <a href="./api/stream">/api/stream</a>.</p>
</body>`;

export function createStaticClientRouter(clientDir: string): Router {
  const router = express.Router();
  const indexFile = join(clientDir, "index.html");

  if (!existsSync(indexFile)) {
    router.get("/{*splat}", (_req, res) => {
      res.status(503).type("html").send(NOT_BUILT_HTML);
    });
    return router;
  }

  router.use(
    express.static(clientDir, {
      dotfiles: "ignore",
      index: "index.html",
      redirect: false,
      fallthrough: true,
    }),
  );
  // SPA fallback: any other GET path renders the app shell.
  router.get("/{*splat}", (_req, res) => {
    res.sendFile(indexFile);
  });
  return router;
}
