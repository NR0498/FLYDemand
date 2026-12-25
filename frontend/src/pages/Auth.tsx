import { motion } from "framer-motion";
import { Eye, EyeOff, Loader2, Lock, Mail, Plane, User } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";

function PasswordField({ value, onChange, label = "Password", autoComplete, id }: { value: string; onChange: (v: string) => void; label?: string; autoComplete: string; id: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="row" style={{ position: "relative" }}>
        <Lock size={14} style={{ position: "absolute", left: 10, color: "var(--text-3)" }} />
        <input id={id} className="input" style={{ paddingLeft: 30, paddingRight: 36 }} type={show ? "text" : "password"} required value={value}
          onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} minLength={autoComplete === "new-password" ? 8 : undefined} maxLength={128} />
        <button type="button" className="btn btn-ghost icon-btn" style={{ position: "absolute", right: 2, padding: 6 }} onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}>
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    </div>
  );
}

function strength(pw: string) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(s, 4);
}

function Shell({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="auth-shell">
      <motion.div className="glass auth-card" initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
        <div className="stack" style={{ alignItems: "center", textAlign: "center", marginBottom: 22, gap: 10 }}>
          <span className="brand-mark" style={{ width: 46, height: 46, borderRadius: 14 }}><Plane size={22} /></span>
          <h2>{title}</h2>
          <p className="muted" style={{ fontSize: "0.9rem" }}>{sub}</p>
        </div>
        {children}
      </motion.div>
    </div>
  );
}

export function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Welcome back" sub="Sign in to chat with Copilot, regenerate AI insights and keep a route watchlist.">
      <form className="stack" style={{ gap: 14 }} onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        try { await login(email, password); nav(loc.state?.from ?? "/", { replace: true }); } catch (ex) { setErr(ex instanceof Error ? ex.message : "Sign-in failed"); } finally { setBusy(false); }
      }}>
        <div className="field"><label htmlFor="le">Email</label>
          <div className="row" style={{ position: "relative" }}><Mail size={14} style={{ position: "absolute", left: 10, color: "var(--text-3)" }} />
            <input id="le" className="input" style={{ paddingLeft: 30 }} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div></div>
        <PasswordField id="lp" value={password} onChange={setPassword} autoComplete="current-password" />
        {err && <div className="alert alert-error" role="alert">{err}</div>}
        <button className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : null}Sign in</button>
        <p className="faint" style={{ textAlign: "center", fontSize: "0.85rem" }}>New here? <Link to="/register" style={{ color: "var(--gold)" }}>Create a free account</Link></p>
      </form>
    </Shell>
  );
}

export function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const s = strength(password);
  const colors = ["var(--critical)", "var(--critical)", "var(--warning)", "var(--gold)", "var(--good)"];
  return (
    <Shell title="Create your account" sub="Free. Unlocks the AI Copilot, insight regeneration and route watchlists.">
      <form className="stack" style={{ gap: 14 }} onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        try { await register(name, email, password); nav("/", { replace: true }); } catch (ex) { setErr(ex instanceof Error ? ex.message : "Registration failed"); } finally { setBusy(false); }
      }}>
        <div className="field"><label htmlFor="rn">Name</label>
          <div className="row" style={{ position: "relative" }}><User size={14} style={{ position: "absolute", left: 10, color: "var(--text-3)" }} />
            <input id="rn" className="input" style={{ paddingLeft: 30 }} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div></div>
        <div className="field"><label htmlFor="re">Email</label>
          <div className="row" style={{ position: "relative" }}><Mail size={14} style={{ position: "absolute", left: 10, color: "var(--text-3)" }} />
            <input id="re" className="input" style={{ paddingLeft: 30 }} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div></div>
        <PasswordField id="rp" value={password} onChange={setPassword} autoComplete="new-password" />
        {password && (
          <div className="stack" style={{ gap: 4 }}>
            <div className="row" style={{ gap: 4 }}>{[0, 1, 2, 3].map((i) => <span key={i} style={{ flex: 1, height: 4, borderRadius: 999, background: i < s ? colors[s] : "rgba(148,134,214,0.20)" }} />)}</div>
            <span className="faint" style={{ fontSize: "0.75rem" }}>{["Too weak", "Weak", "Okay", "Good", "Strong"][s]}: 8+ characters mixing letters and numbers or symbols</span>
          </div>
        )}
        {err && <div className="alert alert-error" role="alert">{err}</div>}
        <button className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : null}Create account</button>
        <p className="faint" style={{ textAlign: "center", fontSize: "0.85rem" }}>Already have one? <Link to="/login" style={{ color: "var(--gold)" }}>Sign in</Link></p>
      </form>
    </Shell>
  );
}
