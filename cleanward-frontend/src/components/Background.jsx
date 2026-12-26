import { useEffect, useRef } from "react";
import morningBg from "../assets/cleanward-bg.jpg";
import nightBg from "../assets/cleanward-bg-night.jpg";
import { getThemeById } from "../data/themes.js";

/*
  Background — theme-aware eco-city aerial backdrop + animated canvas
  Smoothly switches image, grading scrim, aurora blobs, hex grid & particles
  when the user changes theme (Morning Eco / Golden Hour / Emerald Night).
*/
export default function Background({ themeId = "morning" }) {
  const canvasRef = useRef(null);
  const theme = getThemeById(themeId);
  const cfg = theme.canvas;
  const activeBg = theme.isDark ? nightBg : morningBg;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    let W = 0, H = 0;
    let mx = 0, my = 0;

    const resize = () => {
      W = canvas.width = window.innerWidth;
      H = canvas.height = window.innerHeight;
      mx = W / 2;
      my = H / 2;
    };
    const onMove = (e) => {
      mx = e.clientX;
      my = e.clientY;
    };
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("mousemove", onMove);

    const HEX_SIZE = 36;
    const HEX_W = HEX_SIZE * 2;
    const HEX_H = Math.sqrt(3) * HEX_SIZE;
    function hexPath(cx, cy, s) {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const x = cx + s * Math.cos(a);
        const y = cy + s * Math.sin(a);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.closePath();
    }

    const blobs = cfg.blobs.map((b) => ({ ...b }));

    const PART_COUNT = theme.isDark ? 55 : 44;
    const parts = Array.from({ length: PART_COUNT }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.9 + Math.random() * 2.2,
      speed: 0.00007 + Math.random() * 0.00017,
      drift: (Math.random() - 0.5) * 0.00006,
      alpha: theme.isDark ? 0.08 + Math.random() * 0.22 : 0.14 + Math.random() * 0.2,
      hue:
        Math.random() > 0.32
          ? cfg.partHues[0] + Math.random() * 28
          : cfg.partHues[1] + Math.random() * 16
    }));

    let raf;
    const hexPulse = new Map();

    function computeHexGlow() {
      hexPulse.clear();
      const cols = Math.ceil(W / (HEX_W * 0.75)) + 2;
      const rows = Math.ceil(H / HEX_H) + 2;
      for (let row = -1; row < rows; row++) {
        for (let col = -1; col < cols; col++) {
          const cx = col * HEX_W * 0.75;
          const cy = row * HEX_H + (col % 2 === 0 ? 0 : HEX_H / 2);
          const d = Math.hypot(mx - cx, my - cy);
          if (d < 160) {
            hexPulse.set(`${col},${row}`, Math.pow(1 - d / 160, 2));
          }
        }
      }
    }

    function draw() {
      raf = requestAnimationFrame(draw);
      ctx.clearRect(0, 0, W, H);

      blobs.forEach((b) => {
        b.phase += b.speed * 60;
        const bx = (b.x + Math.sin(b.phase) * 0.11) * W;
        const by = (b.y + Math.cos(b.phase * 0.7) * 0.09) * H;
        const br = b.r * Math.min(W, H);
        const grd = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        grd.addColorStop(0, `hsla(${b.hue},78%,${cfg.blobLightness[0]}%,${cfg.blobAlpha[0]})`);
        grd.addColorStop(0.55, `hsla(${b.hue},70%,${cfg.blobLightness[1]}%,${cfg.blobAlpha[1]})`);
        grd.addColorStop(1, `hsla(${b.hue},60%,${cfg.blobLightness[2]}%,0)`);
        ctx.fillStyle = grd;
        ctx.fillRect(0, 0, W, H);
      });

      computeHexGlow();
      const cols = Math.ceil(W / (HEX_W * 0.75)) + 2;
      const rows = Math.ceil(H / HEX_H) + 2;
      for (let row = -1; row < rows; row++) {
        for (let col = -1; col < cols; col++) {
          const cx = col * HEX_W * 0.75;
          const cy = row * HEX_H + (col % 2 === 0 ? 0 : HEX_H / 2);
          const glow = hexPulse.get(`${col},${row}`) || 0;
          const alpha = (theme.isDark ? 0.05 : 0.035) + glow * (theme.isDark ? 0.22 : 0.18);
          hexPath(cx, cy, HEX_SIZE - 1);
          ctx.strokeStyle = `rgba(${cfg.hexRgb},${alpha})`;
          ctx.lineWidth = 0.6 + glow * 1.1;
          ctx.stroke();
          if (glow > 0.1) {
            ctx.fillStyle = `rgba(${cfg.hexFillRgb},${glow * 0.055})`;
            ctx.fill();
          }
        }
      }

      parts.forEach((p) => {
        p.y -= p.speed;
        p.x += p.drift;
        if (p.y < -0.02) {
          p.y = 1.02;
          p.x = Math.random();
        }
        if (p.x < -0.02) p.x = 1.02;
        if (p.x > 1.02) p.x = -0.02;

        const px = p.x * W + (mx / W - 0.5) * p.r * 8;
        const py = p.y * H + (my / H - 0.5) * p.r * 8;

        const grd = ctx.createRadialGradient(px, py, 0, px, py, p.r * 2.7);
        grd.addColorStop(0, `hsla(${p.hue},88%,${cfg.partLight}%,${p.alpha})`);
        grd.addColorStop(1, `hsla(${p.hue},80%,${cfg.partLight}%,0)`);
        ctx.beginPath();
        ctx.arc(px, py, p.r * 2.7, 0, Math.PI * 2);
        ctx.fillStyle = grd;
        ctx.fill();
      });
    }

    draw();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMove);
    };
  }, [themeId, cfg, theme.isDark]);

  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 0,
        pointerEvents: "none",
        overflow: "hidden",
        backgroundColor: cfg.bgBase,
        transition: "background-color 0.45s ease"
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: "-1%",
          backgroundImage: `url(${activeBg})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
          backgroundRepeat: "no-repeat",
          filter: cfg.imageFilter,
          transition: "filter 0.45s ease, background-image 0.45s ease"
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: cfg.scrim,
          transition: "background 0.45s ease"
        }}
      />
      <canvas
        ref={canvasRef}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          opacity: cfg.canvasOpacity
        }}
      />
    </div>
  );
}
