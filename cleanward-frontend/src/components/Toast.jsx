import React from "react";

export default function ToastStack({ toasts }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind || ""}`}>
          {t.message}
        </div>
      ))}
    </div>
  );
}
