import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Crown, KeyRound, Trash2, User } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Card, Reveal, SectionHead } from "../components/ui";
import { api, get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date, usd, pct } from "../lib/format";
import type { Rec, RouteSummary } from "../lib/types";

export default function Account() {
  const { user, setSession } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState(user?.name ?? "");
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const wl = useQuery({ queryKey: ["watchlist"], queryFn: () => get<{ route: string; created_at: string }[]>("/me/watchlist") });
  const routes = useQuery({ queryKey: ["routes-all", ""], queryFn: () => get<{ items: RouteSummary[] }>("/routes", { limit: 500 }) });
  const byRoute = Object.fromEntries((routes.data?.items ?? []).map((r) => [r.route, r]));
  const remove = useMutation({ mutationFn: (r: string) => api(`/me/watchlist/${r}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["watchlist"] }) });
  const fb = useQuery({ queryKey: ["feedback-admin"], queryFn: () => get<Rec>("/feedback"), enabled: !!user?.is_admin });
  if (!user) return null;

  return (
    <div className="page container">
      <SectionHead eyebrow={<><User size={13} /> Account</>} title={`Hi, ${user.name.split(" ")[0]}`}>
        Member since {date(user.created_at, { month: "long", year: "numeric" })}{user.is_admin && " · administrator"}
      </SectionHead>

      <div className="grid g-3">
        <Reveal className="span-2">
          <Card title="Route watchlist" subtitle="Routes you follow. Add more from any route page." actions={<Bookmark size={16} color="var(--gold)" />}>
            {wl.data?.length ? (
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Route</th><th>Cities</th><th className="num">Median fare</th><th className="num">Best lead</th><th className="num">Book-early saving</th><th></th></tr></thead>
                <tbody>{wl.data.map((w) => { const r = byRoute[w.route]; return (
                  <tr key={w.route}><td><Link to={`/routes/${w.route}`}><b>{w.route}</b></Link></td><td className="muted">{r ? `${r.origin_city} → ${r.destination_city}` : "–"}</td>
                    <td className="num">{usd(r?.median_fare)}</td><td className="num">{r ? `${r.best_lead_days}d` : "–"}</td><td className="num">{pct(r?.savings_vs_last_minute, 0)}</td>
                    <td className="num"><button className="btn btn-ghost icon-btn" onClick={() => remove.mutate(w.route)} aria-label={`Remove ${w.route}`}><Trash2 size={14} /></button></td></tr>); })}</tbody>
              </table></div>
            ) : <div className="empty">No routes yet. <Link to="/routes" style={{ color: "var(--gold)" }}>Browse routes</Link> and hit "Watch route".</div>}
          </Card>
        </Reveal>
        <Reveal delay={0.05}>
          <div className="stack" style={{ gap: 18 }}>
            <Card title="Profile">
              <form className="stack" onSubmit={async (e) => {
                e.preventDefault();
                try { const u = await api<Rec>("/auth/me", { method: "PATCH", body: { name } }); setSession({ token: localStorage.getItem("flydemand.token")!, user: u as any }); setMsg({ ok: true, text: "Profile saved" }); }
                catch (ex) { setMsg({ ok: false, text: (ex as Error).message }); }
              }}>
                <div className="field"><label htmlFor="an">Name</label><input id="an" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></div>
                <div className="field"><label>Email</label><input className="input" value={user.email} disabled /></div>
                <button className="btn btn-sm">Save</button>
              </form>
            </Card>
            <Card title="Change password" actions={<KeyRound size={16} />}>
              <form className="stack" onSubmit={async (e) => {
                e.preventDefault();
                try { const r = await post<Rec>("/auth/change-password", { current_password: cur, new_password: next }); setSession(r as any); setCur(""); setNext(""); setMsg({ ok: true, text: "Password changed. Other sessions were signed out." }); }
                catch (ex) { setMsg({ ok: false, text: (ex as Error).message }); }
              }}>
                <div className="field"><label htmlFor="cp">Current password</label><input id="cp" type="password" className="input" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" required /></div>
                <div className="field"><label htmlFor="np">New password</label><input id="np" type="password" className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required /></div>
                <button className="btn btn-sm">Update password</button>
              </form>
            </Card>
            {msg && <div className={`alert ${msg.ok ? "alert-ok" : "alert-error"}`}>{msg.text}</div>}
          </div>
        </Reveal>
      </div>

      {user.is_admin && (
        <section className="section">
          <SectionHead eyebrow={<><Crown size={13} /> Admin</>} title="Customer feedback">
            {fb.data && (fb.data.email_configured ? "Emails are delivered via Resend." : "Resend is not configured: feedback is stored here only. Set RESEND_API_KEY and FEEDBACK_TO_EMAIL in .env.")}
          </SectionHead>
          <Reveal><div className="glass card"><div className="table-wrap"><table className="data">
            <thead><tr><th>When</th><th>Category</th><th>Rating</th><th>From</th><th>Message</th><th>Emailed</th></tr></thead>
            <tbody>{((fb.data?.items as Rec[]) ?? []).map((f) => (
              <tr key={f.id}><td className="muted">{date(f.created_at + "Z", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td><td><span className="tag">{f.category}</span></td>
                <td>{f.rating ? "★".repeat(f.rating) : "–"}</td><td>{f.name ?? "guest"}<div className="faint" style={{ fontSize: "0.72rem" }}>{f.email}</div></td>
                <td style={{ whiteSpace: "normal", maxWidth: 420 }}>{f.message}</td><td>{f.emailed ? "✓" : <span className="faint" title={f.email_error}>no</span>}</td></tr>))}
              {!fb.data?.items?.length && <tr><td colSpan={6} className="empty">No feedback yet.</td></tr>}</tbody>
          </table></div></div></Reveal>
        </section>
      )}
    </div>
  );
}
