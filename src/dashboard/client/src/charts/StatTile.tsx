/**
 * The stat-tile contract: label (sentence case) · value (semibold, proportional figures) ·
 * optional delta (signed, vs a named period, coloured by direction × whether up is good) ·
 * optional trend (a sparkline in the slot below). Text wears text tokens only.
 */

import type { ReactNode } from "react";

export interface TileDelta {
  readonly text: string;
  /** How the change should read — status colour with the sign as its "icon". */
  readonly tone: "good" | "bad" | "neutral";
}

export function StatTile({
  label,
  value,
  note,
  delta,
  trend,
}: {
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly note?: ReactNode;
  readonly delta?: TileDelta | undefined;
  readonly trend?: ReactNode;
}) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className="tile-row">
        <div className="tile-value">{value}</div>
        {delta ? <div className={`tile-delta tile-delta-${delta.tone}`}>{delta.text}</div> : null}
      </div>
      {note !== undefined ? <div className="tile-note">{note}</div> : null}
      {trend !== undefined ? <div className="tile-trend">{trend}</div> : null}
    </div>
  );
}
