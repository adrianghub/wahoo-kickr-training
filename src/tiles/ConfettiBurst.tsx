import { useEffect, useRef, useState } from 'react';

const colors = ['#5fffc9', '#ffc64e', '#ff796d', '#70dfff', '#df91ff', '#fff2b0'];
const finale = [
  // Burst time, horizontal position, height from top, color
  [.48, .16, .29, 0], [.72, .83, .25, 2], [1.12, .5, .15, 1],
  [1.76, .27, .38, 4], [1.95, .73, .36, 3],
  [2.52, .12, .23, 1], [2.62, .88, .22, 1],
];

// Smoothstep gives each fade zero velocity at both ends.
function ease(value: number) {
  const x = Math.max(0, Math.min(1, value));
  return x * x * (3 - 2 * x);
}

function animate(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const { width, height } = canvas.getBoundingClientRect();
  const scale = Math.min(1.5, window.devicePixelRatio || 1);
  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);
  const unit = Math.min(width, height);
  const paper = Array.from({ length: width < 600 ? 180 : 320 }, (_, i) => ({
    side: i % 2 ? 1 : -1,
    delay: Math.random() * .34 + (i % 3 === 0 ? 1.12 : 0),
    reach: (.1 + Math.random() * .85) * width,
    rise: (.56 + Math.random() * .66) * height,
    size: 4 + Math.random() * 5,
    spin: 3 + Math.random() * 9,
    color: colors[i % colors.length],
  }));
  const sparks = Array.from({ length: 60 }, (_, i) => {
    const angle = i * 2.4;
    const radius = (.075 + Math.random() * .16) * unit;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  const start = performance.now();
  let frame = 0;
  function paint(now: number) {
    const t = (now - start) / 1000;
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    for (const [at, left, top, color] of finale) {
      const age = t - at;
      if (age < -.42 || age > 1.25) continue;
      const x = width * left, y = height * top;
      ctx.strokeStyle = colors[color];
      ctx.globalAlpha = ease((age + .42) / .12) * ease(-age / .06);
      if (age < 0) {
        const base = y + age * age * height * 3;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, base);
        ctx.lineTo(x, base + unit * .055);
        ctx.stroke();
        continue;
      }
      // Air drag slows the radial spray while gravity bends the trails.
      const distance = 1 - Math.exp(-3.4 * age);
      const tail = Math.max(0, 1 - Math.exp(-3.4 * (age - .085)));
      const fall = age * age * unit * .13;
      ctx.globalAlpha = ease(age / .075) * ease((1.25 - age) / .85);
      ctx.lineWidth = 3 - age * 1.7;
      ctx.beginPath();
      for (const spark of sparks) {
        ctx.moveTo(x + spark.x * tail, y + spark.y * tail + fall * .85);
        ctx.lineTo(x + spark.x * distance, y + spark.y * distance + fall);
      }
      ctx.stroke();
    }
    for (const piece of paper) {
      const age = t - piece.delay;
      if (age < 0 || age > 3.2) continue;
      const phase = age * piece.spin;
      const travel = piece.reach * (1 - Math.exp(-age * 1.35));
      const x = (piece.side === 1 ? travel : width - travel) + Math.sin(phase) * 12;
      const y = height * (.9 + .2 * age * age) - piece.rise * (1 - Math.exp(-age * 3));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(phase * piece.side);
      ctx.globalAlpha = ease(age / .12) * ease((3.2 - age) / .85);
      ctx.fillStyle = piece.color;
      const size = piece.size;
      ctx.fillRect(-size * .8, -size * .4, size * 1.6, size * Math.cos(phase * .7));
      ctx.restore();
    }
    if (t < 4.7) frame = requestAnimationFrame(paint);
  }
  frame = requestAnimationFrame(paint);
  return () => cancelAnimationFrame(frame);
}

export function ConfettiBurst() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!canvas.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.current.getContext('2d');
    const stop = ctx && animate(canvas.current, ctx);
    const timer = window.setTimeout(() => setDone(true), 4800);
    return () => { stop?.(); window.clearTimeout(timer); };
  }, []);
  if (done) return null;
  return <div className="confetti-overlay" aria-hidden="true">
    <canvas ref={canvas} />
    <div className="finish-rays">
      {Array.from({ length: 20 }, (_, i) => <i key={i} style={{ transform: 'rotate(' + i * 18 + 'deg)' }} />)}
    </div>
    <div className="finish-medal">
      <span className="podium-stars">✦ ★ ✦</span>
      <svg viewBox="0 0 64 64" width="56" height="56" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 9h30v12c0 12-6 21-15 21S17 33 17 21ZM17 14H6c0 12 4 17 13 18M47 14h11c0 12-4 17-13 18M32 42v12M21 55h22"/>
        <path className="finish-check" d="m25 24 5 5 9-10"/>
      </svg>
      <strong>Nice ride!</strong>
    </div>
  </div>;
}
