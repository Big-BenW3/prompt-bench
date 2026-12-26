"use client";

import { useEffect, useRef } from "react";

/**
 * Rotating dotted globe on canvas: fibonacci-sphere points with depth
 * shading and a few emerald city points. Pure canvas (no WebGL dep),
 * mouse parallax, single static frame under prefers-reduced-motion.
 */
export default function GlobeCanvas({ className = "" }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const N = 1100;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const pts: { x: number; y: number; z: number; hot: boolean }[] = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const th = golden * i;
      pts.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r, hot: (i * 2654435761) % 97 < 7 });
    }

    let raf = 0;
    let w = 0;
    let h = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let rot = 0;
    let targetTiltX = 0.42;
    let tiltX = 0.42;
    let spinBoost = 0;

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

    const onPointer = (e: PointerEvent) => {
      targetTiltX = 0.42 + (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 0.35;
      spinBoost = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 0.004;
    };
    if (!reduced) window.addEventListener("pointermove", onPointer, { passive: true });

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const R = Math.min(w, h) * 0.46;
      const cx = w / 2;
      const cy = h / 2;
      const cosY = Math.cos(rot);
      const sinY = Math.sin(rot);
      const cosX = Math.cos(tiltX);
      const sinX = Math.sin(tiltX);
      for (const p of pts) {
        const x1 = p.x * cosY + p.z * sinY;
        const z1 = -p.x * sinY + p.z * cosY;
        const y2 = p.y * cosX - z1 * sinX;
        const z2 = p.y * sinX + z1 * cosX;
        if (z2 <= 0) continue;
        const sx = cx + x1 * R;
        const sy = cy + y2 * R;
        const alpha = 0.12 + z2 * 0.65;
        ctx.beginPath();
        ctx.arc(sx, sy, 0.7 + z2 * 1.15, 0, Math.PI * 2);
        ctx.fillStyle = p.hot ? "rgba(52,211,153," + alpha + ")" : "rgba(161,161,170," + alpha * 0.85 + ")";
        ctx.fill();
      }
      ctx.beginPath();
      ctx.ellipse(cx, cy, R, R * Math.abs(cosX), 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(16,185,129,0.09)";
      ctx.lineWidth = 1;
      ctx.stroke();
    };

    const loop = () => {
      rot += 0.0016 + spinBoost;
      tiltX += (targetTiltX - tiltX) * 0.04;
      draw();
      raf = requestAnimationFrame(loop);
    };

    if (reduced) {
      draw();
    } else {
      raf = requestAnimationFrame(loop);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("pointermove", onPointer);
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
