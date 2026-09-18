import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { readPidFile, startControlEndpoint } from "../src/runner/control.js";
import { ShutdownRegistry } from "../src/runner/shutdown.js";

const quiet = (): void => undefined;
const TEST_PORT = 3999;

describe("shutdown registry", () => {
  it("runs hooks once, newest first, and survives a failing or hanging hook", async () => {
    const order: string[] = [];
    const registry = new ShutdownRegistry(quiet);
    registry.register("first", () => {
      order.push("first");
    });
    registry.register("throws", () => {
      throw new Error("boom");
    });
    registry.register("hangs", () => new Promise(() => undefined), 20);
    registry.register("last", async () => {
      order.push("last");
    });
    const unregister = registry.register("removed", () => {
      order.push("removed");
    });
    unregister();

    await Promise.all([registry.run("test"), registry.run("again")]);
    assert.deepEqual(order, ["last", "first"]);
    assert.equal(registry.started, true);
  });
});

/** Send one line and collect the reply; `status` replies stay open so the client ends them. */
function ask(port: number, line: string): Promise<{ reply: string; closed: boolean }> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port });
    let reply = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      reply += chunk;
      if (line === "status") socket.end();
    });
    socket.on("close", () => resolve({ reply: reply.trim(), closed: true }));
    socket.on("error", reject);
    socket.on("connect", () => socket.write(`${line}\n`));
  });
}

describe("control endpoint", () => {
  it("writes the pid file, answers status, runs the stop hook once, and cleans up", async () => {
    const dir = await mkdtemp(join(tmpdir(), "golem-runner-"));
    const pidFile = join(dir, "george.pid");
    let stops = 0;
    const endpoint = await startControlEndpoint({
      controlPort: TEST_PORT,
      pidFile,
      log: quiet,
      onStop: async () => {
        stops += 1;
      },
    });
    try {
      assert.equal(await readPidFile(pidFile), process.pid);
      const status = await ask(TEST_PORT, "status");
      assert.equal(status.reply, `running pid=${process.pid}`);
      const stop = await ask(TEST_PORT, "stop");
      assert.equal(stop.reply, "stopping");
      assert.equal(stop.closed, true);
      await ask(TEST_PORT, "stop");
      assert.equal(stops, 1);
    } finally {
      await endpoint.close();
      await assert.rejects(stat(pidFile));
      await rm(dir, { recursive: true, force: true });
    }
  });
});
