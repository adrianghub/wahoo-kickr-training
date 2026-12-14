import { useEffect, useMemo, useState } from 'react';

const COLORS = ['#a4e4b1', '#8fe1a6', '#ffd76d', '#ff8d7a', '#7cd7ff', '#e0a4ff', '#f5f5f5'];

/** A lightweight, dependency-free confetti burst rendered above the completion
 *  summary. Generates a fixed set of pieces once and removes the overlay after
 *  the last one has fallen. */
export function ConfettiBurst({ count = 160 }: { count?: number }) {
  const pieces = useMemo(() => Array.from({ length: count }, (_, i) => ({
    id: i,
    left: Math.random() * 100,
    delay: Math.random() * 0.6,
    duration: 2.4 + Math.random() * 1.8,
    drift: (Math.random() - 0.5) * 40,
    size: 6 + Math.random() * 5,
    color: COLORS[i % COLORS.length],
    round: Math.random() > 0.6,
  })), [count]);

  const [done, setDone] = useState(false);
  useEffect(() => {
    // Remove once the longest-falling piece has landed.
    if (typeof window === 'undefined' || typeof window.setTimeout !== 'function') return;
    const maxMs = (Math.max(...pieces.map(p => p.duration)) + 1) * 1000 + 500;
    const timer = window.setTimeout(() => setDone(true), maxMs);
    return () => window.clearTimeout(timer);
  }, [pieces]);

  if (done) return null;
  return <div className="confetti-overlay" aria-hidden="true">
    {pieces.map(piece => (
      <span key={piece.id} className="confetti-piece"
        style={{
          left: `${piece.left}%`,
          width: `${piece.size}px`,
          height: `${piece.size * (piece.round ? 1 : 1.6)}px`,
          background: piece.color,
          borderRadius: piece.round ? '50%' : '2px',
          animationDelay: `${piece.delay}s`,
          animationDuration: `${piece.duration}s`,
          ['--dx' as string]: `${piece.drift}px`,
        }} />
    ))}
  </div>;
}