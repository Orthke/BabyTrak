import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { XLg } from '../icons.jsx';

// Bright, theme-independent confetti colors — they read on both the light and
// dark overlay.
const CONFETTI_COLORS = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#c77dff', '#ff9f1c', '#f15bb5'];
const RAIN_MS = 2200; // how long fresh confetti keeps falling from the top

// Full-screen confetti on a canvas: two cannons fire up and inward from the
// bottom corners, then a short rain from the top. Purely decorative, so it
// ignores pointer events and sits out entirely under prefers-reduced-motion.
function Confetti() {
  const ref = useRef(null);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const rand = (lo, hi) => lo + Math.random() * (hi - lo);
    const piece = (x, y, vx, vy) => ({
      x,
      y,
      vx,
      vy,
      rot: rand(0, Math.PI * 2),
      vr: rand(-0.2, 0.2),
      w: rand(6, 11),
      h: rand(4, 7),
      round: Math.random() < 0.25,
      wobble: rand(0, Math.PI * 2),
      color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
    });

    const W = window.innerWidth;
    const H = window.innerHeight;
    const pieces = [];
    for (let i = 0; i < 90; i++) {
      pieces.push(piece(0, H, rand(4, 11), rand(-19, -11)));
      pieces.push(piece(W, H, rand(-11, -4), rand(-19, -11)));
    }

    const started = performance.now();
    let last = started;
    let raf;
    const frame = (now) => {
      const step = Math.min(2.5, (now - last) / 16.67); // 1 = one 60fps frame
      last = now;
      const width = window.innerWidth;
      const height = window.innerHeight;
      if (now - started < RAIN_MS) {
        for (let i = 0; i < 3; i++) pieces.push(piece(rand(0, width), -10, rand(-1, 1), rand(1, 3)));
      }

      ctx.clearRect(0, 0, width, height);
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i];
        p.vy = Math.min(p.vy + 0.32 * step, 5.5); // gravity, capped at a flutter
        p.vx *= Math.pow(0.985, step);
        p.wobble += 0.1 * step;
        p.x += (p.vx + Math.sin(p.wobble) * 0.8) * step;
        p.y += p.vy * step;
        p.rot += p.vr * step;
        if (p.y > height + 20) {
          pieces.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.h / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Squash one axis with the wobble so the strip looks like it's flipping.
          ctx.fillRect(-p.w / 2, (-p.h / 2) * Math.cos(p.wobble), p.w, p.h * Math.cos(p.wobble));
        }
        ctx.restore();
      }
      if (pieces.length || now - started < RAIN_MS) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={ref} className="celebration-confetti" aria-hidden="true" />;
}

// Full-screen celebration over everything else. `reasons` is a list of
// { emoji, title, message? } — several at once (the 100th diaper that was also
// a blowout) share one overlay rather than stacking. Tap anywhere, the X, the
// button, or Esc to dismiss.
export default function Celebration({ reasons, onClose }) {
  const buttonRef = useRef(null);

  useEffect(() => {
    buttonRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [first, ...rest] = reasons;
  return (
    <div
      className="celebration-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="celebration-title"
      onClick={onClose}
    >
      <button type="button" className="celebration-close" onClick={onClose} aria-label="Close">
        <XLg size={20} />
      </button>
      <div className="celebration-card">
        <div className="celebration-emoji" aria-hidden="true">
          {reasons.map((r) => r.emoji).join(' ')}
        </div>
        <h2 id="celebration-title" className="celebration-title">
          {first.title}
        </h2>
        {first.message && <p className="celebration-message">{first.message}</p>}
        {rest.map((r) => (
          <p key={r.title} className="celebration-extra">
            <strong>{r.title}</strong>
            {r.message && ` ${r.message}`}
          </p>
        ))}
        <button ref={buttonRef} type="button" className="btn btn-primary celebration-btn" onClick={onClose}>
          Yay!
        </button>
      </div>
      <Confetti />
    </div>
  );
}

const CelebrationContext = createContext(() => {});

// Hosts the one app-wide celebration overlay. Anything below it can call
// useCelebrate()(reasons) to show it; an empty list is a no-op, and reasons
// that arrive while one is already showing join it instead of replacing it.
export function CelebrationProvider({ children }) {
  const [reasons, setReasons] = useState(null);
  const celebrate = useCallback((list) => {
    if (!list?.length) return;
    setReasons((prev) => (prev ? [...prev, ...list] : list));
  }, []);
  const close = useCallback(() => setReasons(null), []);

  return (
    <CelebrationContext.Provider value={celebrate}>
      {children}
      {reasons && <Celebration reasons={reasons} onClose={close} />}
    </CelebrationContext.Provider>
  );
}

export function useCelebrate() {
  return useContext(CelebrationContext);
}
