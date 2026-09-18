/**
 * Vite config for the dashboard client. Root is this directory; the build lands in
 * `dist/dashboard-client` at the repo root, where the express server serves it. In dev,
 * `vite dev` proxies the API to a running `npm run dashboard` server.
 */

import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));
const outDir = fileURLToPath(new URL("../../../dist/dashboard-client", import.meta.url));

export default defineConfig({
  root: here,
  plugins: [react()],
  build: { outDir, emptyOutDir: true },
  server: {
    proxy: {
      [process.env.DASHBOARD_API_BASE ?? "/api"]: {
        target: `http://127.0.0.1:${process.env.DASHBOARD_PORT ?? "3008"}`,
      },
    },
  },
});
