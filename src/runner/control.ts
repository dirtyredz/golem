/**
 * The loopback control endpoint and pid file — how `npm run stop` (and the tray) reach a running
 * George without a signal. Windows delivers no SIGTERM to a detached Node process and `taskkill /F`
 * skips every shutdown hook, so a stop is a line of text on a localhost TCP socket instead.
 *
 * Protocol (one line per request, newline-terminated, plain text):
 *   `status` → `running pid=<n>`
 *   `stop`   → `stopping` then the socket closes once shutdown has run
 * Anything else → `unknown`. Bound to 127.0.0.1 only.
 */

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { dirname, join } from "node:path";

export interface RunnerConfig {
  readonly controlPort: number;
  readonly pidFile: string;
}

const DEFAULT_CONTROL_PORT = 3009;

export function loadRunnerConfig(env: NodeJS.ProcessEnv = process.env): RunnerConfig {
  const port = Number(env["GEORGE_CONTROL_PORT"] ?? DEFAULT_CONTROL_PORT);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`GEORGE_CONTROL_PORT must be a TCP port, got ${env["GEORGE_CONTROL_PORT"]}`);
  }
  return {
    controlPort: port,
    pidFile: join(env["DATA_RUNTIME_DIR"] || "data/runtime", "george.pid"),
  };
}

export interface ControlEndpoint {
  close(): Promise<void>;
}

export interface ControlOptions extends RunnerConfig {
  /** Called once when a `stop` arrives; the endpoint keeps the socket open until it resolves. */
  readonly onStop: () => Promise<void>;
  readonly log: (line: string) => void;
}

export async function readPidFile(pidFile: string): Promise<number | null> {
  try {
    const pid = Number((await readFile(pidFile, "utf8")).trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

export async function startControlEndpoint(options: ControlOptions): Promise<ControlEndpoint> {
  const sockets = new Set<Socket>();
  let stopping: Promise<void> | null = null;

  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding("utf8");
    let buffer = "";
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        handle(line, socket);
        newline = buffer.indexOf("\n");
      }
    });
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => sockets.delete(socket));
  });

  const handle = (line: string, socket: Socket): void => {
    switch (line) {
      case "status":
        socket.write(`running pid=${process.pid}\n`);
        break;
      case "stop":
        socket.write("stopping\n");
        stopping ??= options.onStop();
        void stopping.finally(() => socket.end());
        break;
      default:
        socket.write("unknown\n");
    }
  };

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.controlPort, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  server.on("error", (error) => options.log(`control endpoint error: ${error.message}`));

  await mkdir(dirname(options.pidFile), { recursive: true });
  await writeFile(options.pidFile, `${process.pid}\n`, "utf8");
  options.log(`control endpoint on 127.0.0.1:${options.controlPort}, pid ${process.pid}`);

  return {
    close: async () => {
      await rm(options.pidFile, { force: true });
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const socket of sockets) socket.destroy();
      });
    },
  };
}
