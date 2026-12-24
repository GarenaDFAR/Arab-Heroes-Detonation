// Golden sparkles floating up through a card, like a broadcast title card. Pure canvas, no library.
// Pauses when the card is off screen or the tab is hidden, and stays still for people who ask for reduced motion.
import { useEffect, useRef } from 'react';

const GOLDS = ['255, 222, 150', '242, 200, 118', '255, 236, 180', '232, 190, 120'];

export function Sparkles({ density = 1 }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1, parts = [], raf = 0, visible = true, last = 0;

    const spawn = (anywhere) => {
      const big = Math.random() < 0.12; // a few soft bokeh glows among the small sparks
      const star = !big && Math.random() < 0.1; // and a few four-point twinkles
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : h + Math.random() * 20,
        r: big ? 1.8 + Math.random() * 2.4 : 0.7 + Math.random() * 1.4,
        star,
        vy: -(6 + Math.random() * 16) * (big ? 0.5 : 1), // px per second, upwards
        sway: 4 + Math.random() * 10,
        phase: Math.random() * Math.PI * 2,
        tw: 1.2 + Math.random() * 2.8, // twinkle speed
        c: GOLDS[(Math.random() * GOLDS.length) | 0],
        big,
      };
    };

    const resize = () => {
      const box = canvas.parentElement.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = box.width; h = box.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(((w * h) / 4200) * density);
      parts = Array.from({ length: Math.max(20, Math.min(n, 220)) }, () => spawn(true));
    };

    const draw = (time) => {
      const dt = Math.min((time - (last || time)) / 1000, 0.05);
      last = time;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      for (const p of parts) {
        if (!still) {
          p.y += p.vy * dt;
          p.phase += p.tw * dt;
          if (p.y < -10) Object.assign(p, spawn(false));
        }
        const x = p.x + Math.sin(p.phase * 0.6) * p.sway;
        // brighter towards the top of the card, fading out only as it leaves the top edge
        const fade = Math.min(1, p.y / (h * 0.08)) * (0.35 + 0.65 * (1 - Math.max(0, Math.min(1, p.y / h))));
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(p.phase));
        const a = Math.max(0, tw * fade) * (p.big ? 0.4 : 1);
        const halo = p.r * (p.big ? 4.5 : 3.5);
        const g = ctx.createRadialGradient(x, p.y, 0, x, p.y, halo);
        g.addColorStop(0, `rgba(${p.c}, ${a})`);
        g.addColorStop(0.3, `rgba(${p.c}, ${a * 0.55})`);
        g.addColorStop(1, `rgba(${p.c}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, p.y, halo, 0, Math.PI * 2);
        ctx.fill();
        if (!p.big) { // bright core
          ctx.fillStyle = `rgba(255, 244, 214, ${Math.min(1, a * 1.1)})`;
          ctx.beginPath();
          ctx.arc(x, p.y, p.r * 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
        if (p.star) { // four-point glint
          const len = p.r * 6 * tw;
          ctx.strokeStyle = `rgba(255, 244, 214, ${a * 0.8})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(x - len, p.y); ctx.lineTo(x + len, p.y);
          ctx.moveTo(x, p.y - len); ctx.lineTo(x, p.y + len);
          ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      if (!still && visible && !document.hidden) raf = requestAnimationFrame(draw);
      else raf = 0;
    };

    const start = () => { if (!raf && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(draw); } };
    resize();
    draw(performance.now());

    const ro = new ResizeObserver(() => { resize(); if (still) draw(performance.now()); });
    ro.observe(canvas.parentElement);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !still) start(); });
    io.observe(canvas);
    const onVis = () => { if (!document.hidden && !still) start(); };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [density]);

  return <canvas ref={ref} className="sparkles" aria-hidden="true" />;
}
