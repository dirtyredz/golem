/**
 * Point events on a time axis — deaths and respawns. Status colours (critical / good) because the
 * marks MEAN something, each paired with a shape and a legend label so colour never carries it
 * alone: a filled dot for `died`, a ring for `respawned`. Each mark's hit target is a 24px band.
 */

import { useState } from "react";

import { ChartTooltip, type TooltipRow } from "./ChartTooltip.js";
import { Legend } from "./Legend.js";
import { niceTicks, scaleLinear, type Domain } from "./scale.js";
import { useMeasuredWidth } from "./use-width.js";

export type TimelineEventKind = "died" | "respawned";

export interface TimelineEvent {
  readonly at: number;
  readonly kind: TimelineEventKind;
  readonly rows: readonly TooltipRow[];
}

const MARGIN = { left: 10, right: 10 };
const COLOR: Record<TimelineEventKind, string> = {
  died: "var(--status-critical)",
  respawned: "var(--status-good)",
};

export function EventTimeline({
  events,
  domain,
  height = 46,
  xFormat = (v: number) => String(v),
  title,
}: {
  readonly events: readonly TimelineEvent[];
  readonly domain: Domain;
  readonly height?: number;
  readonly xFormat?: (x: number) => string;
  readonly title?: string;
}) {
  const [wrapper, width] = useMeasuredWidth<HTMLDivElement>(320);
  const [hover, setHover] = useState<number | null>(null);

  const x = scaleLinear(domain, [MARGIN.left, width - MARGIN.right]);
  const axisY = height - 18;
  const ticks = niceTicks(domain, 4);
  const hovered = hover !== null ? events[hover] : undefined;

  return (
    <div ref={wrapper} className="chart">
      <svg width={width} height={height} role="img" aria-label={title ?? "event timeline"}>
        <line
          x1={MARGIN.left}
          x2={width - MARGIN.right}
          y1={axisY}
          y2={axisY}
          className="chart-axis"
        />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={axisY} y2={axisY + 4} className="chart-axis" />
            <text x={x(t)} y={height - 3} className="chart-tick chart-tick-x">
              {xFormat(t)}
            </text>
          </g>
        ))}
        {events.map((event, i) => (
          <g
            key={i}
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
            className="chart-event"
          >
            <rect x={x(event.at) - 12} y={0} width={24} height={axisY} fill="transparent" />
            {event.kind === "died" ? (
              <circle
                cx={x(event.at)}
                cy={axisY - 10}
                r={5}
                className="chart-dot"
                style={{ fill: COLOR.died }}
              />
            ) : (
              <circle
                cx={x(event.at)}
                cy={axisY - 10}
                r={4}
                className="chart-ring"
                style={{ stroke: COLOR.respawned }}
              />
            )}
          </g>
        ))}
      </svg>
      {hovered ? (
        <ChartTooltip
          x={x(hovered.at)}
          width={width}
          title={xFormat(hovered.at)}
          rows={hovered.rows}
        />
      ) : null}
      <Legend
        items={[
          { name: "died", color: COLOR.died, shape: "dot" },
          { name: "respawned", color: COLOR.respawned, shape: "ring" },
        ]}
      />
    </div>
  );
}
