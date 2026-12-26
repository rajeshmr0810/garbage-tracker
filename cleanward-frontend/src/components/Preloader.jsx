import React, { useEffect, useRef, useState } from "react";

/* Inline SVG — garbage truck with sparkle clean trail */
function TruckIllustration({ progress }) {
  // Truck drives from left to right as progress goes 0→1
  const tx = -10 + progress * 20; // slight horizontal drift in %

  return (
    <svg
      viewBox="0 0 320 160"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="preloader__truck"
      aria-hidden="true"
    >
      {/* ── Ground line ── */}
      <line x1="20" y1="128" x2="300" y2="128" stroke="#99ccb7" strokeWidth="1.8" strokeDasharray="4 6" />

      {/* ── Clean sparkle trail (left of truck) ── */}
      {[
        { cx: 48, cy: 108, r: 2.2, delay: "0s"   },
        { cx: 72, cy: 100, r: 1.6, delay: "0.12s" },
        { cx: 60, cy: 92,  r: 1.2, delay: "0.22s" },
        { cx: 88, cy: 95,  r: 2.0, delay: "0.08s" },
        { cx: 36, cy: 95,  r: 1.4, delay: "0.3s"  },
        { cx: 54, cy: 82,  r: 1.0, delay: "0.18s" },
      ].map((s, i) => (
        <circle key={i} cx={s.cx} cy={s.cy} r={s.r}
          fill={i % 2 === 0 ? "#10b981" : "#f59e0b"}
          style={{ animation: `sparkle-pop 1.4s ${s.delay} ease-in-out infinite` }}
          opacity="0.85"
        />
      ))}

      {/* Star sparkles */}
      {[
        { x: 42, y: 78 },
        { x: 78, y: 70 },
        { x: 30, y: 88 },
      ].map((s, i) => (
        <g key={i} style={{ animation: `sparkle-pop 1.8s ${i * 0.25}s ease-in-out infinite` }} opacity="0.8">
          <line x1={s.x} y1={s.y - 5} x2={s.x} y2={s.y + 5} stroke={i === 1 ? "#f59e0b" : "#0d9488"} strokeWidth="1.3" strokeLinecap="round"/>
          <line x1={s.x - 5} y1={s.y} x2={s.x + 5} y2={s.y} stroke={i === 1 ? "#f59e0b" : "#0d9488"} strokeWidth="1.3" strokeLinecap="round"/>
          <line x1={s.x - 3.5} y1={s.y - 3.5} x2={s.x + 3.5} y2={s.y + 3.5} stroke="#10b981" strokeWidth="0.9" strokeLinecap="round"/>
          <line x1={s.x + 3.5} y1={s.y - 3.5} x2={s.x - 3.5} y2={s.y + 3.5} stroke="#10b981" strokeWidth="0.9" strokeLinecap="round"/>
        </g>
      ))}

      {/* ── Truck body ── */}
      {/* Main cargo box */}
      <rect x="110" y="72" width="130" height="52" rx="6" fill="#059669" />
      {/* Cab */}
      <rect x="224" y="85" width="58" height="39" rx="6" fill="#0d9488" />
      {/* Cab window */}
      <rect x="232" y="90" width="30" height="22" rx="4" fill="#e0f2fe" opacity="0.95" />
      {/* Window shine */}
      <line x1="234" y1="92" x2="244" y2="92" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" opacity="0.85"/>

      {/* Cargo box details — panel lines */}
      <line x1="155" y1="72" x2="155" y2="124" stroke="#047857" strokeWidth="1.2" opacity="0.4"/>
      <line x1="195" y1="72" x2="195" y2="124" stroke="#047857" strokeWidth="1.2" opacity="0.4"/>

      {/* Recycle symbol on cargo box */}
      <text x="152" y="103" fontFamily="system-ui" fontSize="22" fill="#ecfdf5" opacity="0.95" textAnchor="middle">♻</text>

      {/* Hydraulic arm / compactor hint */}
      <rect x="110" y="88" width="14" height="28" rx="3" fill="#047857" />
      <rect x="112" y="94" width="10" height="6" rx="2" fill="#6ee7b7" opacity="0.85"/>

      {/* Exhaust pipe */}
      <rect x="268" y="72" width="6" height="16" rx="3" fill="#0f766e" />
      {/* Exhaust puffs */}
      {[0,1,2].map(i => (
        <circle key={i} cx={271 + i * 3} cy={62 - i * 7} r={3 + i * 1.5}
          fill="#99f6e4" opacity={0.55 - i * 0.14}
          style={{ animation: `puff-up 1.2s ${i * 0.2}s ease-out infinite` }}
        />
      ))}

      {/* Bumper */}
      <rect x="276" y="112" width="10" height="8" rx="2" fill="#0f766e"/>

      {/* ── Wheels ── */}
      {[140, 200, 252].map((cx, i) => (
        <g key={i}>
          {/* Tyre */}
          <circle cx={cx} cy="128" r="13" fill="#1e3a32" />
          {/* Rim */}
          <circle cx={cx} cy="128" r="7" fill="#d1fae5" />
          {/* Hub */}
          <circle cx={cx} cy="128" r="3" fill="#059669" opacity="0.95"/>
          {/* Tyre tread marks */}
          {[0,60,120,180,240,300].map((deg, j) => (
            <line key={j}
              x1={cx + 9 * Math.cos(deg * Math.PI/180)}
              y1={128 + 9 * Math.sin(deg * Math.PI/180)}
              x2={cx + 13 * Math.cos(deg * Math.PI/180)}
              y2={128 + 13 * Math.sin(deg * Math.PI/180)}
              stroke="#0f2c23" strokeWidth="1.4"
            />
          ))}
        </g>
      ))}

      {/* ── Leaves/specks behind truck ── */}
      {[55, 68, 80].map((cx, i) => (
        <ellipse key={i} cx={cx} cy="130" rx={3 - i * 0.5} ry="1.5"
          fill="#6ee7b7" opacity={0.7 - i * 0.16}/>
      ))}
    </svg>
  );
}

export default function Preloader({ onDone }) {
  const [count, setCount] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const rafRef   = useRef(null);
  const startRef = useRef(null);
  const DURATION = 2600;

  useEffect(() => {
    function step(ts) {
      if (!startRef.current) startRef.current = ts;
      const elapsed  = ts - startRef.current;
      const progress = Math.min(elapsed / DURATION, 1);
      const eased    = 1 - Math.pow(1 - progress, 3);
      setCount(Math.floor(eased * 100));

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        setCount(100);
        setTimeout(() => {
          setLeaving(true);
          setTimeout(onDone, 700);
        }, 250);
      }
    }
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [onDone]);

  return (
    <div className={`preloader${leaving ? " preloader--leave" : ""}`}>

      {/* Illustration */}
      <TruckIllustration progress={count / 100} />

      {/* Brand name */}
      <span className="preloader__brand">CLEANWARD</span>
      <span className="preloader__tagline">Municipal Collection Tracker</span>

      {/* Number line 1–100 */}
      <div className="preloader__numline-wrap">
        <div className="preloader__numline">
          {Array.from({ length: 100 }, (_, i) => i + 1).map((n) => (
            <span
              key={n}
              className={`preloader__num${n <= count ? " preloader__num--lit" : ""}`}
            >
              {n}
            </span>
          ))}
        </div>
        <div className="preloader__bar-track">
          <div className="preloader__bar-fill" style={{ width: `${count}%` }} />
        </div>
      </div>

    </div>
  );
}
