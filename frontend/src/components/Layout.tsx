import { AnimatePresence, motion, useScroll, useSpring } from "framer-motion";
import { BarChart3, Building2, ChevronDown, FlaskConical, Globe, Info, LogIn, LogOut, Menu, Plane, Route as RouteIcon, Satellite, Sparkles, Tag, User, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import AnimatedBackground from "./AnimatedBackground";
import ChatWidget from "./ChatWidget";
import FeedbackModal from "./FeedbackModal";

const LINKS = [
  { to: "/", label: "Overview", icon: <BarChart3 size={15} />, end: true },
  { to: "/live", label: "Live Map", icon: <Satellite size={15} /> },
  { to: "/routes", label: "Routes", icon: <RouteIcon size={15} /> },
  { to: "/countries", label: "Markets", icon: <Globe size={15} /> },
  { to: "/analytics", label: "Analytics Lab", icon: <FlaskConical size={15} /> },
  { to: "/predict", label: "Fare Predictor", icon: <Tag size={15} /> },
  { to: "/insights", label: "AI Insights", icon: <Sparkles size={15} /> },
  { to: "/project", label: "About", icon: <Info size={15} /> },
];

function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });
  return <motion.div className="scroll-progress" style={{ scaleX }} />;
}

/** Single header control when signed in: your name, opening Account / Sign out. */
function UserMenu({ name, onLogout }: { name: string; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, []);
  const initials = name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="user-menu" ref={ref}>
      <button className="btn btn-sm user-chip" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <span className="avatar" aria-hidden>{initials}</span>
        <span className="user-name">{name}</span>
        <ChevronDown size={14} style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform 0.2s" }} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="glass user-dropdown" role="menu" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.15 }}>
            <Link to="/account" role="menuitem" className="nav-link"><User size={15} />Account & watchlist</Link>
            <button role="menuitem" className="nav-link" onClick={onLogout} style={{ border: 0, background: "none", cursor: "pointer", width: "100%" }}><LogOut size={15} />Sign out</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Nav() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  return (
    <header className="nav">
      <div className="nav-inner">
        <Link to="/" className="brand" aria-label="FLYDemand home">
          <span className="brand-mark"><Plane size={17} /></span>
          <span>FLY<span style={{ color: "var(--gold)" }}>Demand</span></span>
        </Link>
        <nav className={`nav-links ${open ? "open" : ""}`} aria-label="Main">
          {LINKS.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
              {l.icon}{l.label}
            </NavLink>
          ))}
        </nav>
        <div className="nav-right">
          {user ? <UserMenu name={user.name} onLogout={logout} /> : (
            <Link to="/login" className="btn btn-primary btn-sm"><LogIn size={14} />Sign in</Link>
          )}
          <button className="btn btn-ghost icon-btn nav-burger" onClick={() => setOpen((o) => !o)} aria-label="Menu" aria-expanded={open}>
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
    </header>
  );
}

function Footer({ onFeedback }: { onFeedback: () => void }) {
  return (
    <footer className="footer">
      <div className="container row between wrap" style={{ gap: 16 }}>
        <div className="stack" style={{ gap: 4 }}>
          <span className="brand" style={{ fontSize: "1rem" }}><Building2 size={15} /> FLYDemand</span>
          <span>Real data: OurAirports · OpenFlights · World Bank Open Data · OpenSky Network. Fares are modelled.</span>
        </div>
        <div className="row wrap" style={{ gap: 16 }}>
          <a href="http://127.0.0.1:8010/docs" target="_blank" rel="noreferrer">API docs</a>
          <Link to="/about">Data &amp; methods</Link>
          <button className="btn btn-sm" onClick={onFeedback}>Send feedback</button>
        </div>
      </div>
    </footer>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const [fbOpen, setFbOpen] = useState(false);
  const loc = useLocation();
  const fullBleed = loc.pathname === "/live";
  useEffect(() => { window.scrollTo({ top: 0 }); }, [loc.pathname]);
  return (
    <>
      <AnimatedBackground />
      <ScrollProgress />
      <Nav />
      <main id="main">{children}</main>
      {!fullBleed && <Footer onFeedback={() => setFbOpen(true)} />}
      <button className="feedback-tab" onClick={() => setFbOpen(true)}>FEEDBACK</button>
      <ChatWidget />
      <FeedbackModal open={fbOpen} onClose={() => setFbOpen(false)} />
    </>
  );
}
