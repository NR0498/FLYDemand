import type { ReactNode } from "react";

/** Validated categorical order (dark surface #15111d). Red is 4th and never adjacent to gold. */
export const SERIES = ["#8b6cf0", "#b8841a", "#1f9ea6", "#e0464b"] as const;
/** Single-hue purple ramp for magnitude (light -> dark on a dark surface = low -> high reads as dim -> bright). */
export const SEQ_PURPLE = ["#3b2a7a", "#5b3fd6", "#7a5cf0", "#a68cff", "#d2c4ff"];
export const GRID = "rgba(255,255,255,0.07)";
export const AXIS = "#6f6785";
export const INK2 = "#bdb4d1";

export const axisProps = {
  stroke: AXIS,
  tick: { fill: AXIS, fontSize: 11 },
  tickLine: false,
  axisLine: { stroke: GRID },
} as const;

export const gridProps = { stroke: GRID, strokeDasharray: "0", vertical: false } as const;

interface TipRow { name?: ReactNode; value?: unknown; color?: string; payload?: any; dataKey?: unknown }
interface TipProps { active?: boolean; payload?: readonly TipRow[]; label?: unknown }

/** Glass tooltip. `fmt` formats values; `title` formats the label. */
export function ChartTooltip({ fmt = (v) => String(v), title, names }:
  { fmt?: (v: any, row?: TipRow) => ReactNode; title?: (label: any, payload?: any) => ReactNode; names?: Record<string, string> }) {
  return function Tip({ active, payload, label }: TipProps) {
    if (!active || !payload?.length) return null;
    return (
      <div className="viz-tooltip">
        <div className="t-title">{title ? title(label, payload[0]?.payload) : String(label ?? "")}</div>
        {payload.filter((p) => p.value !== null && p.value !== undefined).map((p, i) => (
          <div key={i} className="t-row">
            <span><span className="sw" style={{ background: p.color }} />{names?.[String(p.dataKey)] ?? p.name}</span>
            <b>{fmt(p.value, p)}</b>
          </div>
        ))}
      </div>
    );
  };
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="legend" aria-label="Legend">
      {items.map((i) => (
        <span key={i.label}>
          <i style={{ background: i.dashed ? "transparent" : i.color, border: i.dashed ? `2px dashed ${i.color}` : undefined }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}
