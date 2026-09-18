/**
 * A meter row: label · a single-hue fill against a track (the unfilled track is a lighter step of
 * the same surface) · the value as text. For "a ratio against a limit" — discovered / total, a
 * vital / its ceiling. The value is always visible, so no hover layer is needed.
 */

import type { ReactNode } from "react";

export function BarRow({
  label,
  value,
  max,
  text,
  color = "var(--series-1)",
}: {
  readonly label: ReactNode;
  readonly value: number;
  readonly max: number;
  readonly text: ReactNode;
  readonly color?: string;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="bar-row">
      <div className="bar-label">{label}</div>
      <div className="bar-track" aria-hidden="true">
        <div className="bar-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <div className="bar-text">{text}</div>
    </div>
  );
}
