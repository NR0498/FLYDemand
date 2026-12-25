import { useEffect, useRef } from "react";

/**
 * Full-viewport animated soft-pastel backdrop: drifting watercolor sky clouds
 * (lavender / sky / peach / mint / rose), gentle sunlit shimmer motes and
 * pastel flight contrails arcing across the sky.
 * Pauses when the tab is hidden; renders one static frame for reduced-motion users.
 */
interface Trail { x0: number; y0: number; x1: number; y1: number; cx: number; cy: number; t: number; speed: number; hue: string }

const BLOBS = [
  { c: [201, 184, 255], r: 0.56, x: 0.18, y: 0.22, sx: 0.00007, sy: 0.00005, a: 0.42 }, // pastel lavender
  { c: [179, 221, 252], r: 0.50, x: 0.82, y: 0.18, sx: 0.00005, sy: 0.00008, a: 0.40 }, // pastel sky
  { c: [255, 209, 184], r: 0.44, x: 0.78, y: 0.78, sx: 0.00006, sy: 0.00004, a: 0.36 }, // pastel peach
  { c: [184, 237, 227], r: 0.38, x: 0.16, y: 0.82, sx: 0.00004, sy: 0.00007, a: 0.32 }, // pastel mint
  { c: [251, 196, 212], r: 0.34, x: 0.52, y: 0.48, sx: 0.00005, sy: 0.00006, a: 0.22 }, // pastel blush rose
];

export default function AnimatedBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, raf = 0, last = 0, running = true;
    let motes: { x: number; y: number; r: number; p: number; tint: string }[] = [];
    const trails: Trail[] = [];

    const MOTE_TINTS = ["124,106,230", "224,139,103", "54,169,160", "220,107,130"];

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round((w * h) / 14000);
      motes = Array.from({ length: n }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.6 + 0.5,
        p: Math.random() * Math.PI * 2,
        tint: MOTE_TINTS[Math.floor(Math.random() * MOTE_TINTS.length)],
      }));
    };

    const spawn = () => {
      const fromLeft = Math.random() < 0.5;
      const y0 = h * (0.22 + Math.random() * 0.6), y1 = h * (0.1 + Math.random() * 0.6);
      const x0 = fromLeft ? -40 : w + 40, x1 = fromLeft ? w + 40 : -40;
      const r = Math.random();
      const hue = r < 0.45 ? "124,106,230" : r < 0.8 ? "224,139,103" : "54,169,160";
      trails.push({
        x0, y0, x1, y1,
        cx: w / 2 + (Math.random() - 0.5) * w * 0.4,
        cy: Math.min(y0, y1) - h * (0.15 + Math.random() * 0.25),
        t: 0,
        speed: 0.000055 + Math.random() * 0.000055,
        hue,
      });
    };

    const point = (tr: Trail, t: number) => {
      const u = 1 - t;
      return [u * u * tr.x0 + 2 * u * t * tr.cx + t * t * tr.x1, u * u * tr.y0 + 2 * u * t * tr.cy + t * t * tr.y1];
    };

    const draw = (now: number) => {
      const dt = last ? Math.min(now - last, 50) : 16;
      last = now;
      const scroll = window.scrollY || 0;
      ctx.clearRect(0, 0, w, h);

      // airy porcelain-pastel sky wash
      const g = ctx.createLinearGradient(0, 0, w * 0.4, h);
      g.addColorStop(0, "#fbfaff");
      g.addColorStop(0.5, "#f5f2fc");
      g.addColorStop(1, "#fbf4f6");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      // soft watercolor pastel blobs
      ctx.globalCompositeOperation = "source-over";
      for (const b of BLOBS) {
        const bx = (b.x + Math.sin(now * b.sx * 6) * 0.08) * w;
        const by = (b.y + Math.cos(now * b.sy * 6) * 0.06) * h - scroll * 0.06;
        const r = b.r * Math.max(w, h);
        const rg = ctx.createRadialGradient(bx, by, 0, bx, by, r);
        rg.addColorStop(0, `rgba(${b.c.join(",")},${b.a})`);
        rg.addColorStop(0.55, `rgba(${b.c.join(",")},${b.a * 0.42})`);
        rg.addColorStop(1, `rgba(${b.c.join(",")},0)`);
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
      }

      // gentle floating pastel motes (sunlit sky dust)
      for (const s of motes) {
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(now * 0.0007 + s.p));
        const y = ((s.y - scroll * 0.03) % h + h) % h;
        ctx.fillStyle = `rgba(${s.tint},${0.22 * tw})`;
        ctx.beginPath();
        ctx.arc(s.x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // pastel flight contrails arcing across the sky
      if (!reduced && trails.length < 5 && Math.random() < dt / 2400) spawn();
      for (let i = trails.length - 1; i >= 0; i--) {
        const tr = trails[i];
        tr.t += tr.speed * dt;
        if (tr.t > 1.15) { trails.splice(i, 1); continue; }
        const head = Math.min(tr.t, 1), tail = Math.max(0, tr.t - 0.24);
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        const steps = 24;
        for (let k = 0; k < steps; k++) {
          const a = tail + ((head - tail) * k) / steps, b2 = tail + ((head - tail) * (k + 1)) / steps;
          const [x1, y1] = point(tr, a), [x2, y2] = point(tr, b2);
          ctx.strokeStyle = `rgba(${tr.hue},${(k / steps) * 0.42})`;
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        }
        if (tr.t <= 1) {
          const [hx, hy] = point(tr, head);
          const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, 11);
          glow.addColorStop(0, `rgba(${tr.hue},0.75)`);
          glow.addColorStop(0.5, `rgba(${tr.hue},0.22)`);
          glow.addColorStop(1, `rgba(${tr.hue},0)`);
          ctx.fillStyle = glow;
          ctx.beginPath(); ctx.arc(hx, hy, 11, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.beginPath(); ctx.arc(hx, hy, 2, 0, Math.PI * 2); ctx.fill();
        }
      }

      // delicate pearlescent edge wash
      const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.85);
      v.addColorStop(0, "rgba(255,255,255,0)");
      v.addColorStop(1, "rgba(232,224,248,0.34)");
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, w, h);

      if (running && !reduced) raf = requestAnimationFrame(draw);
    };

    const onVis = () => {
      running = !document.hidden;
      cancelAnimationFrame(raf);
      if (running && !reduced) { last = 0; raf = requestAnimationFrame(draw); }
    };

    resize();
    raf = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVis);
    const onScroll = () => { if (reduced) requestAnimationFrame(draw); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return <canvas ref={ref} aria-hidden style={{ position: "fixed", inset: 0, zIndex: 0, pointerEvents: "none" }} />;
}
