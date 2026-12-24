import { AnimatePresence, motion } from "framer-motion";
import { Bot, Database, LogIn, Send, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Link } from "react-router-dom";
import { post } from "../lib/api";
import { useAuth } from "../lib/auth";

interface Msg { role: "user" | "assistant"; content: string; meta?: { source?: string; model?: string | null; tools?: number } }
interface ChatResp { answer: string; source: string; model?: string | null; tool_calls: { tool: string; ok: boolean }[]; error?: string }

const SUGGESTIONS = [
  "Which countries are tourism hotspots right now?",
  "When should I book LHR-JFK to get the cheapest fare?",
  "Compare low-cost vs full-service fares per km",
  "Which airports are the biggest global hubs?",
  "How has India's air travel recovered since 2019?",
];
const STORE = "flydemand.chat";

export function ChatPanel({ compact = true }: { compact?: boolean }) {
  const { user } = useAuth();
  const [msgs, setMsgs] = useState<Msg[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(STORE) || "[]"); } catch { return []; }
  });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-30))); } catch { /* ignore */ }
    body.current?.scrollTo({ top: body.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy]);

  const send = async (q: string) => {
    q = q.trim();
    if (!q || busy) return;
    setErr(null);
    const history = msgs.map(({ role, content }) => ({ role, content }));
    setMsgs((m) => [...m, { role: "user", content: q }]);
    setText("");
    setBusy(true);
    try {
      const r = await post<ChatResp>("/chat", { message: q, history });
      setMsgs((m) => [...m, { role: "assistant", content: r.answer, meta: { source: r.source, model: r.model, tools: r.tool_calls?.length } }]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="chat-body" style={{ justifyContent: "center", alignItems: "center", textAlign: "center", gap: 14 }}>
        <Bot size={34} color="var(--purple)" />
        <h3>Your AI market analyst</h3>
        <p className="muted" style={{ fontSize: "0.88rem", maxWidth: 300 }}>
          Ask anything about routes, fares, demand and forecasts. Copilot queries the live warehouse to answer. Sign in to start (it's free).
        </p>
        <div className="row"><Link to="/login" className="btn btn-primary btn-sm"><LogIn size={14} />Sign in</Link><Link to="/register" className="btn btn-sm">Create account</Link></div>
      </div>
    );
  }

  return (
    <>
      <div className="chat-body" ref={body} style={compact ? undefined : { minHeight: 420 }}>
        {msgs.length === 0 && (
          <div className="stack" style={{ gap: 12 }}>
            <div className="msg bot">Hi {user.name.split(" ")[0]}! I'm Copilot. I answer with numbers pulled straight from the FLYDemand warehouse. Try one of these:</div>
            <div className="suggestions">{SUGGESTIONS.map((s) => <button key={s} className="suggestion" onClick={() => send(s)}>{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => (
          <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`msg ${m.role === "user" ? "user" : "bot"}`}>
            {m.role === "assistant" ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown> : m.content}
            {m.meta && (
              <div className="msg-meta">
                {m.meta.source === "llm" ? <span><Sparkles size={10} /> {m.meta.model}</span> : <span>offline answer</span>}
                {!!m.meta.tools && <span><Database size={10} /> {m.meta.tools} warehouse quer{m.meta.tools > 1 ? "ies" : "y"}</span>}
              </div>
            )}
          </motion.div>
        ))}
        {busy && (
          <div className="msg bot">
            <div className="typing" aria-label="Copilot is thinking"><span /><span /><span /></div>
            <div className="msg-meta">Querying the warehouse… free-tier models can take up to ~30s</div>
          </div>
        )}
        {err && <div className="alert alert-error">{err}</div>}
      </div>
      <form className="chat-foot row" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input className="input" placeholder="Ask about routes, fares, markets…" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} aria-label="Message" />
        <button className="btn btn-primary icon-btn" disabled={busy || !text.trim()} aria-label="Send"><Send size={16} /></button>
        {msgs.length > 0 && <button type="button" className="btn btn-ghost icon-btn" onClick={() => setMsgs([])} title="Clear chat" aria-label="Clear chat"><Trash2 size={15} /></button>}
      </form>
    </>
  );
}

export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div className="glass chat-panel" role="dialog" aria-label="AI Copilot"
            initial={{ opacity: 0, y: 20, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ duration: 0.25 }} style={{ background: "var(--glass-strong)" }}>
            <div className="chat-head">
              <span className="brand-mark" style={{ width: 30, height: 30 }}><Bot size={16} /></span>
              <div style={{ flex: 1 }}><b>FLYDemand Copilot</b><div className="faint" style={{ fontSize: "0.72rem" }}>AI analyst · answers from live data</div></div>
              <button className="btn btn-ghost icon-btn" onClick={() => setOpen(false)} aria-label="Close chat"><X size={16} /></button>
            </div>
            <ChatPanel />
          </motion.div>
        )}
      </AnimatePresence>
      <motion.button className="chat-fab" onClick={() => setOpen((o) => !o)} aria-label={open ? "Close AI Copilot" : "Open AI Copilot"}
        whileHover={{ scale: 1.06 }} whileTap={{ scale: 0.95 }}>
        {open ? <X size={22} /> : <Sparkles size={22} />}
      </motion.button>
    </>
  );
}
