/**
 * `GET <apiBase>/stream` — Server-Sent Events. On connect: replay every log record after
 * `Last-Event-ID` (all of them for a fresh client), then the source's recent stat samples (the
 * trend window), then live records and samples as they arrive. Framing is `StreamMessage` from `src/dashboard/model/live.ts`.
 */

import type { Request, Response } from "express";

import type { LogRecord } from "../model/envelope.js";
import type { StatSample, StreamMessage } from "../model/live.js";
import type { LogSource, StatSampleSource } from "./sources.js";

export interface StreamRouteDeps {
  readonly log: LogSource;
  readonly stats: StatSampleSource;
  readonly keepAliveMs: number;
}

function writeMessage(res: Response, message: StreamMessage): void {
  const id = message.event === "record" ? `id: ${message.data.seq}\n` : "";
  res.write(`${id}event: ${message.event}\ndata: ${JSON.stringify(message.data)}\n\n`);
}

function lastSeenSeq(req: Request): number {
  const header = req.header("Last-Event-ID");
  const seq = header === undefined ? Number.NaN : Number.parseInt(header, 10);
  return Number.isFinite(seq) ? seq : 0;
}

export function createStreamHandler(deps: StreamRouteDeps) {
  return (req: Request, res: Response): void => {
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const after = lastSeenSeq(req);
    for (const record of deps.log.snapshot()) {
      if (record.seq > after) writeMessage(res, { event: "record", data: record });
    }
    for (const sample of deps.stats.recent()) {
      writeMessage(res, { event: "stat_sample", data: sample });
    }

    const onRecord = (record: LogRecord) => writeMessage(res, { event: "record", data: record });
    const onSample = (sample: StatSample) =>
      writeMessage(res, { event: "stat_sample", data: sample });
    const unsubscribeLog = deps.log.subscribe(onRecord);
    const unsubscribeStats = deps.stats.subscribe(onSample);
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), deps.keepAliveMs);

    req.on("close", () => {
      clearInterval(keepAlive);
      unsubscribeLog();
      unsubscribeStats();
    });
  };
}
