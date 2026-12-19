import { useEffect, useRef } from 'react';

/**
 * The home page's top section picture:
 *  - a dotted 3D map of India that stays still, with Guntur (where
 *    StockLoop's shops are) linked to big cities by arcs with parcels moving along;
 *  - around it, a field of dots that appears only while the mouse moves over
 *    this section: they light up in a soft ring around the pointer and fade
 *    away when it stops or leaves (nothing shows on touch screens).
 *
 * Kept light: it lives only inside that section, draws only while the section is
 * on screen and the tab is open, and with "reduce motion" draws one still picture.
 */

// India's outline, simplified (longitude, latitude).
const OUTLINE: [number, number][] = [
  [68.2, 23.7], [68.8, 22.3], [70.0, 20.8], [71.0, 20.7], [72.6, 21.4], [72.8, 20.4], [72.8, 19.0], [73.4, 16.6],
  [73.9, 15.0], [74.6, 13.0], [75.4, 11.7], [76.2, 10.0], [76.6, 8.9], [77.5, 8.1], [78.2, 8.9], [79.0, 9.3],
  [79.3, 10.3], [79.9, 10.8], [79.9, 12.0], [80.3, 13.1], [80.1, 15.0], [81.0, 15.8], [82.3, 16.6], [83.3, 17.7],
  [84.8, 19.2], [86.4, 19.9], [86.9, 21.0], [87.9, 21.8], [89.0, 21.9], [88.8, 23.2], [88.5, 24.3], [88.1, 24.8],
  [88.4, 25.6], [88.1, 26.3], [89.8, 26.2], [90.6, 25.2], [92.0, 25.1], [92.3, 24.3], [91.6, 24.1], [91.6, 22.9],
  [92.2, 23.5], [92.7, 22.0], [93.2, 22.3], [93.4, 23.9], [94.2, 23.9], [94.6, 25.2], [95.2, 26.5], [96.1, 27.2],
  [97.3, 28.2], [96.0, 29.4], [94.5, 29.3], [93.2, 28.6], [91.6, 27.8], [90.0, 26.9], [89.0, 26.9], [88.8, 27.4],
  [88.6, 28.1], [88.1, 27.9], [88.0, 26.5], [85.0, 26.7], [84.0, 27.4], [83.0, 27.4], [81.5, 28.4], [80.1, 28.8],
  [80.6, 29.9], [81.0, 30.2], [79.3, 31.0], [78.7, 31.6], [78.9, 32.5], [79.5, 32.8], [79.4, 34.3], [78.0, 35.5],
  [76.8, 35.8], [75.0, 36.9], [74.0, 36.8], [73.8, 35.0], [74.0, 34.0], [74.6, 33.0], [75.3, 32.3], [74.6, 31.5],
  [74.0, 30.9], [73.4, 29.9], [72.4, 28.9], [71.0, 27.9], [70.0, 27.2], [69.6, 26.5], [70.2, 25.7], [70.7, 25.1],
  [70.9, 24.4], [69.6, 24.2], [68.8, 24.0],
];
const HOME: [number, number] = [80.45, 16.3]; // Guntur
const CITIES: [number, number][] = [
  [77.2, 28.6], [72.9, 19.1], [88.4, 22.6], [80.3, 13.1], [77.6, 13.0], [78.5, 17.4], [75.8, 26.9], [85.1, 25.6],
];
// Steel and green, to sit on the dark gunmetal hero.
const GREEN = [52, 168, 108];
const LIGHT = [150, 170, 162];
const GOLD = [212, 164, 58];
const PALETTE = ['#2fa36b', '#46b583', '#7fdcac', '#aeb8b3', '#d4a43a', '#46b583'];
const GAP = 26;

type P = { x: number; y: number };
const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;

function inside(x: number, y: number, poly: P[]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

// Map coordinates: roughly -0.5..0.5, north up.
const flat = (lon: number, lat: number): P => ({ x: ((lon - 82.6) * 0.93) / 30, y: -(lat - 22.5) / 30 });
const SHAPE = OUTLINE.map(([lo, la]) => flat(lo, la));
const MAP_DOTS: (P & { south: number; home: number })[] = (() => {
  const out: (P & { south: number; home: number })[] = [];
  const h = flat(...HOME);
  for (let la = 37; la >= 7.5; la -= 0.5) {
    for (let lo = 68; lo <= 97.5; lo += 0.5) {
      const p = flat(lo, la);
      if (inside(p.x, p.y, SHAPE)) out.push({ ...p, south: (37 - la) / 30, home: Math.hypot(p.x - h.x, p.y - h.y) });
    }
  }
  return out;
})();

export function HeroArt() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    if (!canvas || !box) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // The map and the faint dots never change, so they are drawn once into this
    // layer; each frame only copies it and draws what moves.
    const still = document.createElement('canvas');
    const sctx = still.getContext('2d')!;

    let w = 0, h = 0, cx = 0, cy = 0, S = 0, wide = true, dpr = 1;
    let dots: { x: number; y: number }[] = [];
    let arcs: P[][] = [];
    let pin: P = { x: 0, y: 0 };
    let t = 0;
    const ring = { x: -999, y: -999 };
    let mouse: P | null = null;
    let movedAt = -1e9; // when the mouse last moved over the section
    let energy = 0; // 0 = field hidden, 1 = fully shown
    let frame = 0, visible = true, last = 0;

    // Fixed 3D view of the flat map: tilted back a little, with perspective.
    const project = (p: P, z = 0): P & { s: number } => {
      const ax = 0.22, ay = -0.12;
      const ca = Math.cos(ay), sa = Math.sin(ay), cb = Math.cos(ax), sb = Math.sin(ax);
      const x1 = p.x * ca + z * sa;
      const z1 = -p.x * sa + z * ca;
      const y2 = p.y * cb - z1 * sb;
      const z2 = p.y * sb + z1 * cb;
      const s = 2.2 / (2.2 + z2);
      return { x: cx + x1 * S * s, y: cy + y2 * S * s, s };
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = box.clientWidth;
      h = box.clientHeight;
      for (const c of [canvas, still]) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      wide = w >= 760;
      S = wide ? Math.min(h * 0.86, w * 0.46) : Math.min(w * 0.92, h * 0.56);
      cx = wide ? w * 0.72 : w * 0.5;
      cy = wide ? h * 0.5 : h * 0.31;

      const mask = SHAPE.map((p) => project({ x: p.x * 1.08, y: p.y * 1.08 }));
      dots = [];
      let seed = 11;
      const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
      for (let y = GAP / 2; y < h; y += GAP) {
        for (let x = GAP / 2; x < w; x += GAP) {
          const px = x + rand() * 8, py = y + rand() * 8;
          if (!inside(px, py, mask)) dots.push({ x: px, y: py });
        }
      }
      const home = flat(...HOME);
      pin = project(home, -0.02);
      arcs = CITIES.map(([lo, la]) => {
        const c = flat(lo, la);
        return Array.from({ length: 25 }, (_, i) => {
          const u = i / 24;
          return project({ x: home.x + (c.x - home.x) * u, y: home.y + (c.y - home.y) * u }, -Math.sin(Math.PI * u) * 0.09);
        });
      });
      paintStill();
      draw();
    };

    const paintStill = () => {
      if (!w || !h) return;
      sctx.clearRect(0, 0, w, h);
      // India: a soft shadow below, then the dots (gives it depth)
      const dot = wide ? 2.6 : 2.1;
      sctx.fillStyle = 'rgba(0,0,0,0.45)';
      for (const d of MAP_DOTS) {
        const q = project(d, 0.05);
        sctx.fillRect(q.x - dot * 0.6, q.y - dot * 0.6, dot * 1.2 * q.s, dot * 1.2 * q.s);
      }
      for (const d of MAP_DOTS) {
        const q = project(d, -0.012);
        const near = Math.max(0, 1 - d.home / 0.075); // Andhra Pradesh glows gold
        const c = near > 0 ? GOLD.map((v, i) => Math.round(GREEN[i] + (v - GREEN[i]) * near)) : LIGHT.map((v, i) => Math.round(v + (GREEN[i] - v) * d.south));
        sctx.fillStyle = rgba(c, 0.75 + 0.25 * Math.max(near, d.south));
        const r = dot * q.s;
        sctx.fillRect(q.x - r / 2, q.y - r / 2, r, r);
      }
      // trade arcs and city dots
      sctx.lineWidth = 2;
      sctx.lineCap = 'round';
      sctx.setLineDash([0.1, 6]); // dotted routes, like the dot field
      sctx.strokeStyle = rgba(GREEN, 0.7);
      sctx.beginPath();
      for (const pts of arcs) pts.forEach((p, i) => (i ? sctx.lineTo(p.x, p.y) : sctx.moveTo(p.x, p.y)));
      sctx.stroke();
      sctx.setLineDash([]);
      sctx.fillStyle = rgba(GREEN, 0.9);
      for (const pts of arcs) {
        sctx.beginPath();
        sctx.arc(pts[24].x, pts[24].y, 3, 0, Math.PI * 2);
        sctx.fill();
      }
      sctx.fillStyle = rgba(GREEN, 1);
      sctx.beginPath();
      sctx.arc(pin.x, pin.y, 5.5, 0, Math.PI * 2);
      sctx.fill();
      sctx.fillStyle = '#fff';
      sctx.beginPath();
      sctx.arc(pin.x, pin.y, 2.2, 0, Math.PI * 2);
      sctx.fill();
    };

    const draw = () => {
      if (!w || !h) return; // hidden or not laid out yet
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(still, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // the cursor field: dots around the pointer, only while the mouse moves here
      if (energy > 0.01) {
        const R = 130, SP = 70, reach = R + SP * 2.4;
        for (const d of dots) {
          const dx = d.x - ring.x, dy = d.y - ring.y;
          if (dx > reach || dx < -reach || dy > reach || dy < -reach) continue;
          const dist = Math.hypot(dx, dy);
          if (dist > reach) continue;
          const g = Math.exp(-((dist - R) * (dist - R)) / (2 * SP * SP)) * energy;
          if (g < 0.04) continue;
          const ang = Math.atan2(dy, dx);
          // each dot is pushed a little away from the pointer as the ring passes
          const push = 6 * g;
          ctx.globalAlpha = 0.15 + 0.8 * g;
          ctx.fillStyle = PALETTE[Math.floor(((ang + Math.PI) / (Math.PI * 2)) * PALETTE.length) % PALETTE.length];
          ctx.beginPath();
          ctx.arc(d.x + Math.cos(ang) * push, d.y + Math.sin(ang) * push, 1 + 2.6 * g, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // parcels moving along the arcs, and the slow ring around Guntur
      ctx.fillStyle = rgba(GOLD, 1);
      arcs.forEach((pts, k) => {
        const m = pts[Math.round(((t * 0.22 + k * 0.29) % 1) * 24)];
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      });
      const pulse = (t * 0.6) % 1;
      ctx.strokeStyle = rgba(GOLD, 0.6 * (1 - pulse));
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pin.x, pin.y, 6 + pulse * 22, 0, Math.PI * 2);
      ctx.stroke();
    };

    const intro = () => document.documentElement.dataset.intro === 'on';
    const tick = (now: number) => {
      frame = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
      last = now;
      t += dt;
      // The field shows while the mouse moves over the section, and fades out
      // about a second after it stops or leaves. The ring follows the mouse.
      const moving = mouse !== null && now - movedAt < 900;
      energy += ((moving ? 1 : 0) - energy) * (moving ? 0.18 : 0.07);
      if (energy < 0.01 && !moving) energy = 0;
      if (mouse) {
        if (ring.x < -900 || energy === 0) Object.assign(ring, mouse);
        ring.x += (mouse.x - ring.x) * 0.2;
        ring.y += (mouse.y - ring.y) * 0.2;
      }
      canvas.dataset.field = energy > 0.05 ? 'on' : 'off';
      draw();
      if (visible && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const start = () => {
      if (calm || frame || !visible || document.hidden || intro()) return;
      last = 0;
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const r = box.getBoundingClientRect();
      mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
      movedAt = performance.now();
    };
    const onLeave = () => {
      mouse = null;
    };
    const onVis = () => (document.hidden ? stop() : start());

    resize();
    canvas.dataset.field = 'off';
    if (calm) draw();
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) start();
      else stop();
    });
    io.observe(box);
    box.addEventListener('pointermove', onMove, { passive: true });
    box.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('stockloop:intro-done', start);
    start();
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('stockloop:intro-done', start);
    };
  }, []);

  return <canvas ref={ref} className="hero-art" aria-hidden="true" data-testid="hero-art" />;
}

/**
 * A soft light that follows the mouse across cards marked "spot" (store cards,
 * item cards, search results). One listener for the whole page, at most one
 * update per frame, mouse only.
 */
export function useSpotlight() {
  useEffect(() => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    let last: { el: HTMLElement; x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = (e.target as Element | null)?.closest?.('.spot') as HTMLElement | null;
      if (!el) return;
      last = { el, x: e.clientX, y: e.clientY };
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!last) return;
        const r = last.el.getBoundingClientRect();
        last.el.style.setProperty('--mx', `${last.x - r.left}px`);
        last.el.style.setProperty('--my', `${last.y - r.top}px`);
      });
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', onMove);
    };
  }, []);
}
