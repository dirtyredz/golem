/**
 * The shell: a header with connection state and the four panels in a 2×2 grid. Panels are
 * independent files (STRUCTURE.md); this file only arranges them.
 */

import { useDashboardBootstrap } from "./api/bootstrap.js";
import { DecisionsPanel } from "./panels/DecisionsPanel.js";
import { LogsPanel } from "./panels/LogsPanel.js";
import { StatsPanel } from "./panels/StatsPanel.js";
import { ViewportPanel } from "./panels/ViewportPanel.js";
import { useDashboardStore } from "./store/dashboard-store.js";

export function App() {
  useDashboardBootstrap();
  const connection = useDashboardStore((s) => s.connection);
  const worldId = useDashboardStore((s) => s.config?.worldId);

  return (
    <div className="app">
      <header className="app-header">
        <h1>
          golem <span className="muted">/ George</span>
        </h1>
        <div className="app-status">
          {worldId ? <span className="muted">world {worldId}</span> : null}
          <span className={`conn conn-${connection}`}>{connection}</span>
        </div>
      </header>
      <main className="grid">
        <ViewportPanel />
        <StatsPanel />
        <DecisionsPanel />
        <LogsPanel />
      </main>
    </div>
  );
}
