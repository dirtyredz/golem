/**
 * The one tooltip every chart shares: a floating readout at the hovered x with a title and rows
 * of (series key, label, value). Values lead and wear the primary text token; the series colour
 * lives only in the key stroke beside the label. Flips to the left past the chart's midline.
 */

import type { ReactNode } from "react";

export interface TooltipRow {
  readonly label: ReactNode;
  readonly value: ReactNode;
  /** A CSS colour (normally `var(--series-N)`); omitted for a keyless row. */
  readonly color?: string;
}

export function ChartTooltip({
  x,
  width,
  title,
  rows,
}: {
  readonly x: number;
  readonly width: number;
  readonly title?: ReactNode;
  readonly rows: readonly TooltipRow[];
}) {
  const flip = x > width * 0.55;
  const style = flip ? { right: `${width - x + 8}px` } : { left: `${x + 8}px` };
  return (
    <div className="chart-tooltip" style={style} role="status">
      {title !== undefined ? <div className="chart-tooltip-title">{title}</div> : null}
      {rows.map((row, index) => (
        <div key={index} className="chart-tooltip-row">
          {row.color ? <span className="chart-key" style={{ background: row.color }} /> : null}
          <span className="chart-tooltip-label">{row.label}</span>
          <span className="chart-tooltip-value">{row.value}</span>
        </div>
      ))}
    </div>
  );
}
