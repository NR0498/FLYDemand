import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2, MessageSquareHeart, Star, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { post } from "../lib/api";
import { useAuth } from "../lib/auth";

const CATEGORIES = [
  { value: "idea", label: "Idea" }, { value: "bug", label: "Bug" }, { value: "data", label: "Data issue" },
  { value: "praise", label: "Praise" }, { value: "other", label: "Other" },
];

export default function FeedbackModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const loc = useLocation();
  const [category, setCategory] = useState("idea");
  const [rating, setRating] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (open) { setState("idle"); setErr(""); }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState("sending"); setErr("");
    try {
      await post("/feedback", { category, rating, message, name: name || undefined, email: email || undefined, page: loc.pathname, website });
      setState("done"); setMessage(""); setRating(null);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : "Could not send"); setState("error");
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div className="glass modal" role="dialog" aria-modal="true" aria-labelledby="fb-title" style={{ background: "var(--glass-strong)" }}
            initial={{ y: 24, scale: 0.97, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ y: 16, opacity: 0 }}>
            <div className="row between" style={{ marginBottom: 16 }}>
              <h3 id="fb-title" className="row"><MessageSquareHeart size={18} color="var(--gold)" /> Send us feedback</h3>
              <button className="btn btn-ghost icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
            </div>
            {state === "done" ? (
              <div className="stack" style={{ alignItems: "center", textAlign: "center", padding: "20px 0" }}>
                <div className="stat-icon" style={{ width: 52, height: 52, background: "var(--good-bg)", color: "var(--good)", borderColor: "var(--good-border)" }}><Check size={26} /></div>
                <h3>Thank you!</h3>
                <p className="muted">Your feedback went straight to the team.</p>
                <button className="btn" onClick={onClose}>Close</button>
              </div>
            ) : (
              <form className="stack" style={{ gap: 14 }} onSubmit={submit}>
                <div className="field">
                  <label>What's it about?</label>
                  <div className="tag-list">
                    {CATEGORIES.map((c) => (
                      <button type="button" key={c.value} className={`suggestion ${category === c.value ? "on" : ""}`}
                        style={category === c.value ? { borderColor: "var(--purple)", color: "var(--purple-deep)", background: "var(--lavender-soft)" } : undefined}
                        onClick={() => setCategory(c.value)}>{c.label}</button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label>How's your experience? <span className="faint">(optional)</span></label>
                  <div className="stars" role="radiogroup" aria-label="Rating">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button type="button" key={n} className={rating && n <= rating ? "on" : ""} onClick={() => setRating(n === rating ? null : n)} aria-label={`${n} star${n > 1 ? "s" : ""}`} aria-checked={rating === n} role="radio">
                        <Star size={22} fill={rating && n <= rating ? "currentColor" : "none"} />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="fb-msg">Message</label>
                  <textarea id="fb-msg" className="textarea" required minLength={5} maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Tell us what you love, what's broken, or what you'd like to see…" />
                </div>
                {!user && (
                  <div className="grid g-2">
                    <div className="field"><label htmlFor="fb-name">Name <span className="faint">(optional)</span></label><input id="fb-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
                    <div className="field"><label htmlFor="fb-email">Email <span className="faint">(for a reply)</span></label><input id="fb-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} /></div>
                  </div>
                )}
                {user && <p className="faint" style={{ fontSize: "0.8rem" }}>Sending as {user.name} ({user.email})</p>}
                <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} style={{ position: "absolute", left: -9999, width: 1, height: 1 }} />
                {state === "error" && <div className="alert alert-error">{err}</div>}
                <button className="btn btn-gold" disabled={state === "sending" || message.trim().length < 5}>
                  {state === "sending" ? <><Loader2 size={15} className="spin" />Sending…</> : "Send feedback"}
                </button>
              </form>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
