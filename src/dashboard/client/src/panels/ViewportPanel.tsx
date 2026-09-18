/**
 * Viewport: embeds the `src/watch/` prismarine-viewer feed (ARCHITECTURE §8a.1). The dashboard
 * frames the view; it does not re-implement it. The URL comes from the server's runtime config.
 * A cross-origin iframe cannot report a refused connection, so reachability is probed with an
 * opaque (`no-cors`) fetch and the placeholder shows until the viewer answers.
 */

import { useEffect, useState } from "react";

import { useDashboardStore } from "../store/dashboard-store.js";
import { PanelFrame } from "./PanelFrame.js";

const PROBE_INTERVAL_MS = 10000;

type Reachability = "probing" | "up" | "down";

function useReachability(url: string | undefined): Reachability {
  const [state, setState] = useState<Reachability>("probing");
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const probe = async () => {
      try {
        await fetch(url, { mode: "no-cors", cache: "no-store" });
        if (!cancelled) setState("up");
      } catch {
        if (!cancelled) setState("down");
      }
    };
    void probe();
    const timer = setInterval(() => void probe(), PROBE_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [url]);
  return state;
}

export function ViewportPanel() {
  const url = useDashboardStore((s) => s.config?.viewportUrl);
  const reachable = useReachability(url);

  return (
    <PanelFrame
      title="Viewport"
      aside={
        url ? (
          <a href={url} target="_blank" rel="noreferrer">
            open viewer
          </a>
        ) : null
      }
    >
      {url && reachable === "up" ? (
        <iframe className="viewport-frame" src={url} title="George's world (prismarine-viewer)" />
      ) : (
        <div className="placeholder">
          <p>
            {reachable === "probing" || !url
              ? "Looking for the viewer…"
              : "The viewer is not running."}
          </p>
          {url ? (
            <p className="muted">
              Expected at <code>{url}</code>. Start the watch server and this panel picks it up.
            </p>
          ) : null}
        </div>
      )}
    </PanelFrame>
  );
}
