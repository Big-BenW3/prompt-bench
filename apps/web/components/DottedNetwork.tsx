"use client";

import { useEffect, useRef } from "react";

/**
 * Dotted constellation network for the landing hero: dotted quadratic
 * curves radiating from the center logo tile toward the edges, with a
 * gentle twinkle. Pure canvas; one static frame under reduced motion.
 */
export default function DottedNetwork({ className = "" }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = 0;
    let h = 0;
    let raf = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
    };
    resize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    // Anchor points (fractions of canvas) the dotted curves radiate to.
    const anchors: [number, number][] = [
      [0.02, 0.10], [0.16, 0.03], [0.34, 0.02], [0.66, 0.02], [0.84, 0.03], [0.98, 0.10],
      [0.01, 0.42], [0.99, 0.42], [0.04, 0.78], [0.96, 0.78], [0.10, 0.98], [0.90, 0.98],
      [0.30, 0.99], [0.70, 0.99],
    ];

    const draw = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const ox = w * 0.5;
      const oy = h * 0.30;
      let idx = 0;
      for (const [ax, ay] of anchors) {
        const ex = w * ax;
        const ey = h * ay;
        const mx = (ox + ex) / 2 + (ey - oy) * 0.08;
        const my = (oy + ey) / 2 - (ex - ox) * 0.06;
        const steps = Math.max(14, Math.floor(Math.hypot(ex - ox, ey - oy) / 13));
        for (let s = 0; s <= steps; s++) {
          const u = s / steps;
          const v = 1 - u;
          const x = v * v * ox + 2 * v * u * mx + u * u * ex;
          const y = v * v * oy + 2 * v * u * my + u * u * ey;
          const fade = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5) * (1 - u * 0.55);
          const tw = reduced ? 1 : 0.72 + 0.28 * Math.sin(t * 0.0011 + idx * 0.35);
          const alpha = Math.max(0, fade * tw) * 0.5;
          if (alpha <= 0.01) continue;
          ctx.beginPath();
          ctx.arc(x, y, 1 + u * 0.7, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(124,58,237," + alpha + ")";
          ctx.fill();
          idx++;
        }
      }
    };

    const loop = (t: number) => {
      draw(t);
      raf = requestAnimationFrame(loop);
    };

    if (reduced) {
      draw(0);
    } else {
      raf = requestAnimationFrame(loop);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
