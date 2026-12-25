import type { ReactNode } from "react";

/** Soft pastel categorical order (light frosted surface #ffffff). Color-blind-safe & high contrast. */
export const SERIES = ["#7c6ae6", "#e08b67", "#36a9a0", "#dc6b82"] as const;
/** Single-hue pastel lavender-to-iris ramp for magnitude on light surfaces. */
export const SEQ_PURPLE = ["#e6e1fb", "#c5b9f7", "#a594f9", "#7c6ae6", "#5a49c4"];
export const GRID = "rgba(113, 105, 145, 0.14)";
export const AXIS = "#6c648b";
export const INK2 = "#544d72";
export const SURFACE = "#ffffff";
export const CURSOR_FILL = "rgba(165, 148, 249, 0.12)";

export const axisProps = {
  stroke: AXIS,
  tick: { fill: AXIS, fontSize: 11 },
  tickLine: false,
  axisLine: { stroke: GRID },
} as const;

export const gridProps = { stroke: GRID, strokeDasharray: "0", vertical: false } as const;

interface TipRow { name?: ReactNode; value?: unknown; color?: string; payload?: any; dataKey?: unknown }
interface TipProps { active?: boolean; payload?: readonly TipRow[]; label?: unknown }

/** Pastel frosted-glass tooltip. `fmt` formats values; `title` formats the label. */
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
