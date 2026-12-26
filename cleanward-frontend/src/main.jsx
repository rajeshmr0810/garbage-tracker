import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import { getInitialThemeId, getThemeById } from "./data/themes.js";

// Apply saved theme immediately before first paint (avoids flash)
document.documentElement.dataset.theme = getInitialThemeId();

/* ── Custom cursor ── */
const ring = document.createElement("div");
ring.id = "cursor-ring";
const dot = document.createElement("div");
dot.id = "cursor-dot";
document.body.appendChild(ring);
document.body.appendChild(dot);

// Dot is instant — it IS the cursor, must feel 1:1
let mx = -99, my = -99;
// Ring lags slightly for style but stays close
let rx = -99, ry = -99;

window.addEventListener("mousemove", (e) => {
  mx = e.clientX;
  my = e.clientY;
  dot.style.left = mx + "px";
  dot.style.top  = my + "px";
});

const INTERACTIVE = "a, button, input, select, textarea, label, [role=button], .mw-letter";

window.addEventListener("mouseover", (e) => {
  const c = getThemeById(document.documentElement.dataset.theme || "morning").cursor;
  if (e.target.closest(INTERACTIVE)) {
    ring.style.width        = "44px";
    ring.style.height       = "44px";
    ring.style.borderColor  = c.hoverBorder;
    ring.style.background   = c.hoverBg;
  } else {
    ring.style.width        = "28px";
    ring.style.height       = "28px";
    ring.style.borderColor  = c.border;
    ring.style.background   = c.bg;
  }
});

// Ring follows with a very tight spring — just enough to feel smooth, not laggy
(function animateRing() {
  requestAnimationFrame(animateRing);
  rx += (mx - rx) * 0.28;
  ry += (my - ry) * 0.28;
  ring.style.left = rx + "px";
  ring.style.top  = ry + "px";
})();

document.addEventListener("mouseleave", () => {
  ring.style.opacity = "0";
  dot.style.opacity  = "0";
});
document.addEventListener("mouseenter", () => {
  ring.style.opacity = "1";
  dot.style.opacity  = "1";
});

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Register minimal service worker for installable PWA & offline shell
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // ignore in unsupported or restricted dev contexts
    });
  });
}
