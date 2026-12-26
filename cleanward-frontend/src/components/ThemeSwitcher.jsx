import React, { useEffect, useRef, useState } from "react";
import { THEMES, getThemeById } from "../data/themes.js";

export default function ThemeSwitcher({ themeId, onChange }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const current = getThemeById(themeId);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="theme-switcher" ref={wrapRef}>
      <button
        type="button"
        className="theme-trigger"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Change theme"
        aria-label={`Change theme (current: ${current.label})`}
      >
        <span className="theme-swatch" style={{ background: current.swatch }} />
        <span className="theme-trigger-label">{current.shortLabel}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div className="theme-menu" role="menu" aria-label="Select theme">
          <div className="theme-menu-head">Choose theme</div>
          {THEMES.map((t) => {
            const active = t.id === themeId;
            return (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`theme-option ${active ? "active" : ""}`}
                onClick={() => {
                  onChange(t.id);
                  setOpen(false);
                }}
              >
                <span className="theme-swatch lg" style={{ background: t.swatch }} />
                <span className="theme-option-label">{t.label}</span>
                {active && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
