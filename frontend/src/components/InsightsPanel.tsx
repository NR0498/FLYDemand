import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, Plane, RefreshCw, Sparkles, User } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { get } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { InsightsPayload } from "../lib/types";
import ErrorBoundary from "./ErrorBoundary";
import { Loading, ErrorState, Stagger, StaggerItem } from "./ui";

/** AI output is untrusted shape-wise: always render it as plain text. */
const txt = (v: unknown): string => (v == null ? "" : typeof v === "string" ? v : typeof v === "object" ? Object.values(v as object).map(txt).filter(Boolean).join(" - ") : String(v));

const AUDIENCE_ICON: Record<string, ReactNode> = {
  travellers: <User size={15} />, hospitality: <Building2 size={15} />, airlines: <Plane size={15} />,
};

function InsightsPanelInner({ scope = "global", keyId, compact = false }:
  { scope?: "global" | "country" | "route"; keyId?: string; compact?: boolean }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const qk = ["insights", scope, keyId];
  const q = useQuery({
    queryKey: qk,
    queryFn: () => get<InsightsPayload>("/insights", { scope, key: keyId }),
    staleTime: 10 * 60_000,
  });

  const regenerate = async () => {
    setRefreshing(true);
    try {
      const fresh = await get<InsightsPayload>("/insights", { scope, key: keyId, refresh: true });
      qc.setQueryData(qk, fresh);
    } finally { setRefreshing(false); }
  };

  if (q.isLoading) return <Loading height={compact ? 200 : 320} label="AI is analysing the data… (free models can take ~20s)" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;
  const all = Array.isArray(d.insights) ? d.insights : [];
  const items = compact ? all.slice(0, 4) : all;
  const recs = Array.isArray(d.recommendations) ? d.recommendations : [];
  const watch = Array.isArray(d.watch_outs) ? d.watch_outs : [];

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row between wrap" style={{ gap: 10 }}>
        <div className="stack" style={{ gap: 6, maxWidth: 820 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <span className="badge badge-ai"><Sparkles size={11} />{d.source === "llm" ? `AI · ${d.model ?? d.provider}` : "Rule-based analysis"}</span>
            {d.cached && <span className="badge badge-tier-Emerging">cached</span>}
          </div>
          <h3 style={{ fontSize: compact ? "1.15rem" : "1.4rem" }}>{txt(d.headline)}</h3>
          <p className="muted">{txt(d.summary)}</p>
        </div>
        {!compact && (user
          ? <button className="btn btn-sm" onClick={regenerate} disabled={refreshing}><RefreshCw size={13} className={refreshing ? "spin" : ""} />{refreshing ? "Regenerating…" : "Regenerate"}</button>
          : <Link to="/login" className="btn btn-sm">Sign in to regenerate</Link>)}
      </div>
      {d.source === "rules" && d.fallback_reason && !compact && (
        <div className="alert alert-info" style={{ fontSize: "0.8rem" }}>Showing computed insights: the AI provider is unavailable right now ({d.fallback_reason}).</div>
      )}
      <Stagger className={`grid ${compact ? "g-2" : "g-3"}`}>
        {items.map((i, k) => (
          <StaggerItem key={k}>
            <div className="insight" style={{ height: "100%" }}>
              <div className="row between"><span className="tag">{txt(i.category)}</span><span className="faint" style={{ fontSize: "0.72rem" }}>{txt(i.confidence)} confidence</span></div>
              <div className="metric" style={{ marginTop: 8 }}>{txt(i.metric)}</div>
              <h4>{txt(i.title)}</h4>
              <p>{txt(i.detail)}</p>
            </div>
          </StaggerItem>
        ))}
      </Stagger>
      {!compact && recs.length > 0 && (
        <div className="grid g-2">
          <div className="glass card">
            <h3 style={{ marginBottom: 6 }}>Recommendations</h3>
            {recs.map((r, k) => (
              <div className="rec" key={k}>
                <div className="stat-icon" style={{ flexShrink: 0 }}>{AUDIENCE_ICON[r.audience] ?? <Sparkles size={15} />}</div>
                <div><div className="faint" style={{ fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.08em" }}>{txt(r.audience)}</div>
                  <b style={{ fontSize: "0.92rem" }}>{txt(r.action)}</b><p className="muted" style={{ fontSize: "0.84rem" }}>{txt(r.rationale)}</p></div>
              </div>
            ))}
          </div>
          {watch.length > 0 && (
            <div className="glass card">
              <h3 style={{ marginBottom: 10 }}>Watch-outs</h3>
              <div className="stack">{watch.map((w, k) => (
                <div key={k} className="row" style={{ alignItems: "start", fontSize: "0.88rem" }}><AlertTriangle size={15} color="var(--warning)" style={{ flexShrink: 0, marginTop: 3 }} /><span className="muted">{txt(w)}</span></div>
              ))}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function InsightsPanel(props: { scope?: "global" | "country" | "route"; keyId?: string; compact?: boolean }) {
  return <ErrorBoundary compact><InsightsPanelInner {...props} /></ErrorBoundary>;
}
