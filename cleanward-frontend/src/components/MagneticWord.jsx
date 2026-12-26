import React, { useRef, useEffect, useMemo } from "react";
import { getThemeById } from "../data/themes.js";

/*
  MagneticWord — direct DOM approach
  ───────────────────────────────────
  Letters are rendered once. All animation is done by writing
  style.transform directly on the span elements — zero React
  re-renders during mouse movement = perfectly smooth.

  Effect: letters gently float UP toward the cursor with a
  smooth spring, turn lime green, and drift back when the
  cursor leaves. No spinning, no weird 3D tilt — just a clean,
  satisfying magnetic lift with glow.
*/

// Spring config
const STIFFNESS = 0.18;
const DAMPING   = 0.72;

export default function MagneticWord({ children, className = "", tag: Tag = "span" }) {
  const wrapRef  = useRef(null);
  const stateRef = useRef([]);   // per-letter spring state
  const rafRef   = useRef(null);
  const mouseRef = useRef({ x: -9999, y: -9999, inside: false });

  const chars = useMemo(() => String(children).split(""), [children]);

  // Init spring state for each letter
  useEffect(() => {
    stateRef.current = chars.map(() => ({
      tx: 0, ty: 0,       // current position offset
      vx: 0, vy: 0,       // velocity
      targetX: 0, targetY: 0,
      scale: 1, targetScale: 1,
      vs: 0,              // velocity of scale
    }));
  }, [chars]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    const onMouseMove = (e) => {
      mouseRef.current = { x: e.clientX, y: e.clientY, inside: true };
    };
    const onMouseLeave = () => {
      mouseRef.current = { ...mouseRef.current, inside: false };
    };

    wrap.addEventListener("mousemove", onMouseMove);
    wrap.addEventListener("mouseleave", onMouseLeave);

    const RADIUS   = 90;   // px — how close cursor needs to be
    const MAX_LIFT = 10;   // max px letters float toward cursor

    const loop = () => {
      rafRef.current = requestAnimationFrame(loop);
      const spans = wrap.querySelectorAll(".mw-letter");
      const st    = stateRef.current;
      const { x: mx, y: my, inside } = mouseRef.current;

      spans.forEach((el, i) => {
        if (!st[i]) return;
        const r   = el.getBoundingClientRect();
        const cx  = r.left + r.width  / 2;
        const cy  = r.top  + r.height / 2;
        const dx  = mx - cx;
        const dy  = my - cy;
        const dist = Math.hypot(dx, dy);

        if (inside && dist < RADIUS) {
          const strength   = Math.pow(1 - dist / RADIUS, 1.6);
          st[i].targetX    = (dx / dist || 0) * strength * MAX_LIFT * 0.5;
          st[i].targetY    = (dy / dist || 0) * strength * MAX_LIFT;
          st[i].targetScale = 1 + strength * 0.35;
        } else {
          st[i].targetX    = 0;
          st[i].targetY    = 0;
          st[i].targetScale = 1;
        }

        // Spring integration
        st[i].vx += (st[i].targetX - st[i].tx) * STIFFNESS;
        st[i].vy += (st[i].targetY - st[i].ty) * STIFFNESS;
        st[i].vs += (st[i].targetScale - st[i].scale) * STIFFNESS;
        st[i].vx *= DAMPING;
        st[i].vy *= DAMPING;
        st[i].vs *= DAMPING;
        st[i].tx += st[i].vx;
        st[i].ty += st[i].vy;
        st[i].scale += st[i].vs;

        const lit = inside && dist < RADIUS;
        const glow = lit ? Math.pow(1 - dist / RADIUS, 1.6) : 0;
        const wordGlow = getThemeById(document.documentElement.dataset.theme || "morning").wordGlow;

        el.style.transform = `translate(${st[i].tx.toFixed(2)}px, ${st[i].ty.toFixed(2)}px) scale(${st[i].scale.toFixed(4)})`;
        el.style.color      = glow > 0.05 ? `rgba(${wordGlow.rgb},${wordGlow.minAlpha + glow * (1 - wordGlow.minAlpha)})` : "";
        el.style.textShadow = glow > 0.05
          ? `0 2px ${6 + glow * 10}px rgba(${wordGlow.shadowRgb},${glow * 0.42})`
          : "";
      });
    };

    loop();

    return () => {
      cancelAnimationFrame(rafRef.current);
      wrap.removeEventListener("mousemove", onMouseMove);
      wrap.removeEventListener("mouseleave", onMouseLeave);
    };
  }, []);

  return (
    <Tag ref={wrapRef} className={`magnetic-word ${className}`}>
      {chars.map((ch, i) => (
        <span key={i} className="mw-letter" style={{ display: "inline-block", willChange: "transform" }}>
          {ch === " " ? "\u00A0" : ch}
        </span>
      ))}
    </Tag>
  );
}
