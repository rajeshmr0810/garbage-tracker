import { useEffect, useRef } from "react";
import { getThemeById } from "../data/themes.js";

/*
  MouseTrail — smooth ink ribbon
  ──────────────────────────────
  Draws a tapered, glowing stroke that follows the cursor.
  Adapts color gradient to the active theme.
*/
export default function MouseTrail({ themeId = "morning" }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const theme = getThemeById(themeId);
    const [c0, c1, c2, c3, cGlow] = theme.trail;
    const canvas = canvasRef.current;
    const ctx    = canvas.getContext("2d");
    let W = 0, H = 0;

    const resize = () => {
      W = canvas.width  = window.innerWidth;
      H = canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    // Ring buffer of cursor positions
    const HISTORY = 28;
    const pts = [];          // { x, y }
    let mouseX = -999, mouseY = -999;
    let active = false;

    const onMove = (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      active = true;
    };
    window.addEventListener("mousemove", onMove);

    // Catmull-Rom point interpolation
    function cr(p0, p1, p2, p3, t) {
      const t2 = t * t, t3 = t2 * t;
      return {
        x: 0.5 * ((2*p1.x) + (-p0.x+p2.x)*t + (2*p0.x-5*p1.x+4*p2.x-p3.x)*t2 + (-p0.x+3*p1.x-3*p2.x+p3.x)*t3),
        y: 0.5 * ((2*p1.y) + (-p0.y+p2.y)*t + (2*p0.y-5*p1.y+4*p2.y-p3.y)*t2 + (-p0.y+3*p1.y-3*p2.y+p3.y)*t3),
      };
    }

    let raf;
    const tick = () => {
      raf = requestAnimationFrame(tick);

      // Push current mouse into history
      if (active) {
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(mouseX - last.x, mouseY - last.y) > 1.5) {
          pts.push({ x: mouseX, y: mouseY });
          if (pts.length > HISTORY) pts.shift();
        }
      }

      ctx.clearRect(0, 0, W, H);
      if (pts.length < 4) return;

      // Build interpolated spine
      const spine = [];
      for (let i = 1; i < pts.length - 2; i++) {
        for (let t = 0; t < 1; t += 0.1) {
          spine.push(cr(pts[i-1], pts[i], pts[i+1], pts[i+2], t));
        }
      }
      if (spine.length < 2) return;

      // Draw tapered ribbon as a filled shape
      // Left edge forward, right edge backward
      const leftPts  = [];
      const rightPts = [];

      for (let i = 0; i < spine.length; i++) {
        const frac  = i / (spine.length - 1);           // 0=tail → 1=head
        const width = frac * 7;                          // tapers to 0 at tail

        // tangent from neighbours
        const prev = spine[Math.max(0, i-1)];
        const next = spine[Math.min(spine.length-1, i+1)];
        const tx = next.x - prev.x;
        const ty = next.y - prev.y;
        const tl = Math.hypot(tx, ty) || 1;
        const nx = -ty / tl;                             // normal
        const ny =  tx / tl;

        leftPts.push ({ x: spine[i].x + nx * width, y: spine[i].y + ny * width });
        rightPts.push({ x: spine[i].x - nx * width, y: spine[i].y - ny * width });
      }

      // Build path: left fwd + right bwd
      ctx.beginPath();
      ctx.moveTo(leftPts[0].x, leftPts[0].y);
      for (let i = 1; i < leftPts.length; i++)
        ctx.lineTo(leftPts[i].x, leftPts[i].y);
      for (let i = rightPts.length - 1; i >= 0; i--)
        ctx.lineTo(rightPts[i].x, rightPts[i].y);
      ctx.closePath();

      // Gradient along the trail tailored to active theme
      const tail = spine[0];
      const head = spine[spine.length - 1];
      const grad = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
      grad.addColorStop(0, c0);
      grad.addColorStop(0.45, c1);
      grad.addColorStop(0.82, c2);
      grad.addColorStop(1, c3);
      ctx.fillStyle = grad;
      ctx.fill();

      // Soft halo pass on top
      ctx.beginPath();
      ctx.moveTo(leftPts[0].x, leftPts[0].y);
      const glowL = leftPts.map((p, i) => {
        const nx = p.x - spine[i].x, ny = p.y - spine[i].y;
        const l  = Math.hypot(nx, ny) || 1;
        return { x: spine[i].x + nx/l * (Math.hypot(nx,ny) + 6), y: spine[i].y + ny/l * (Math.hypot(nx,ny) + 6) };
      });
      const glowR = rightPts.map((p, i) => {
        const nx = p.x - spine[i].x, ny = p.y - spine[i].y;
        const l  = Math.hypot(nx, ny) || 1;
        return { x: spine[i].x + nx/l * (Math.hypot(nx,ny) + 6), y: spine[i].y + ny/l * (Math.hypot(nx,ny) + 6) };
      });
      for (let i = 1; i < glowL.length; i++) ctx.lineTo(glowL[i].x, glowL[i].y);
      for (let i = glowR.length - 1; i >= 0; i--) ctx.lineTo(glowR[i].x, glowR[i].y);
      ctx.closePath();
      const grad2 = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
      grad2.addColorStop(0, c0);
      grad2.addColorStop(1, cGlow);
      ctx.fillStyle = grad2;
      ctx.fill();
    };

    tick();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMove);
    };
  }, [themeId]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "fixed", inset: 0, zIndex: 9998,
        pointerEvents: "none", width: "100%", height: "100%",
      }}
    />
  );
}
