import { motion, useReducedMotion, type HTMLMotionProps } from "framer-motion";
import { AlertTriangle, Database, FlaskConical, Info, Loader2, Radio, Sparkles } from "lucide-react";
import clsx from "clsx";
import type { ReactNode } from "react";

/* ------------------------------------------------------------ scroll reveal */
export function Reveal({ children, delay = 0, y = 28, className, ...rest }:
  { children: ReactNode; delay?: number; y?: number; className?: string } & Omit<HTMLMotionProps<"div">, "children">) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y, filter: "blur(6px)" }}
      whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

/** Children reveal one after another as the group scrolls into view. */
export function Stagger({ children, className, gap = 0.08 }: { children: ReactNode; className?: string; gap?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.div className={className} initial={reduce ? false : "hidden"} whileInView="show" viewport={{ once: true, margin: "-60px" }}
      variants={{ hidden: {}, show: { transition: { staggerChildren: gap } } }}>
      {children}
    </motion.div>
  );
}
export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} variants={{
      hidden: { opacity: 0, y: 22, scale: 0.98 },
      show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } },
    }}>
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------ glass card */
export function Card({ title, subtitle, actions, children, className, badge }:
  { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; badge?: ReactNode }) {
  return (
    <div className={clsx("glass card", className)}>
      {(title || actions) && (
        <div className="card-head">
          <div>
            <div className="row wrap" style={{ gap: 8 }}>{title && <h3>{title}</h3>}{badge}</div>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

export function Stat({ label, value, sub, icon, accent }:
  { label: ReactNode; value: ReactNode; sub?: ReactNode; icon?: ReactNode; accent?: "gold" | "red" | "teal" }) {
  const bg = accent === "gold" ? "var(--peach-soft)" : accent === "red" ? "var(--rose-soft)" : accent === "teal" ? "var(--mint-soft)" : undefined;
  const fg = accent === "gold" ? "var(--gold-deep)" : accent === "red" ? "var(--red)" : accent === "teal" ? "var(--teal)" : undefined;
  const bd = accent === "gold" ? "rgba(224,139,103,0.34)" : accent === "red" ? "rgba(212,93,117,0.32)" : accent === "teal" ? "rgba(54,169,160,0.32)" : undefined;
  return (
    <div className="glass stat hover-lift">
      <div className="row between">
        <div className="stat-label">{label}</div>
        {icon && <div className="stat-icon" style={{ background: bg, color: fg, borderColor: bd }}>{icon}</div>}
      </div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

/* ------------------------------------------------------------ provenance badges */
export function DataBadge({ kind }: { kind: "real" | "simulated" | "ai" | "live" | "model" }) {
  if (kind === "real") return <span className="badge badge-real" title="Real open data (World Bank, OpenFlights, OurAirports)"><Database size={11} />Real data</span>;
  if (kind === "simulated") return <span className="badge badge-sim" title="Fares are modelled on the real route network"><FlaskConical size={11} />Modelled fares</span>;
  if (kind === "ai") return <span className="badge badge-ai"><Sparkles size={11} />AI</span>;
  if (kind === "live") return <span className="badge badge-live"><Radio size={11} />Live</span>;
  return <span className="badge badge-ai"><FlaskConical size={11} />ML model</span>;
}

export function TierBadge({ tier }: { tier?: string | null }) {
  if (!tier) return null;
  return <span className={`badge badge-tier-${tier}`}>{tier}</span>;
}

/* ------------------------------------------------------------ states */
export function Loading({ height = 220, label }: { height?: number; label?: string }) {
  return (
    <div className="shimmer" style={{ height, display: "grid", placeItems: "center" }} role="status" aria-live="polite">
      <span className="faint row" style={{ fontSize: "0.8rem" }}><Loader2 size={14} className="spin" />{label ?? "Loading"}</span>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <div className="error-box">
      <div className="row" style={{ justifyContent: "center" }}><AlertTriangle size={16} /> {msg}</div>
      {onRetry && <button className="btn btn-sm" style={{ marginTop: 12 }} onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <div className="alert alert-info"><Info size={15} style={{ flexShrink: 0, marginTop: 2 }} /><div>{children}</div></div>;
}

export function SectionHead({ eyebrow, title, children, actions }:
  { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <Reveal className="section-head">
      <div className="stack" style={{ gap: 8 }}>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2>{title}</h2>
        {children && <p className="muted">{children}</p>}
      </div>
      {actions}
    </Reveal>
  );
}

export function Segmented<T extends string>({ value, options, onChange }:
  { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
