import React from "react";
import { LANGUAGES } from "../data/i18n.js";

export default function LanguageSwitcher({ lang, onChange }) {
  return (
    <div
      className="row"
      style={{
        gap: 2,
        padding: 3,
        borderRadius: 999,
        border: "1px solid var(--border)",
        background: "var(--surface)"
      }}
      role="group"
      aria-label="Language"
    >
      {LANGUAGES.map((l) => (
        <button
          key={l.id}
          type="button"
          title={l.name}
          onClick={() => onChange(l.id)}
          style={{
            border: 0,
            borderRadius: 999,
            padding: "4px 8px",
            fontSize: 11.5,
            fontWeight: 700,
            cursor: "pointer",
            background: lang === l.id ? "var(--primary)" : "transparent",
            color: lang === l.id ? "#fff" : "var(--text-secondary)"
          }}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
