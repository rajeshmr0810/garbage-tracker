import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import { getInitialThemeId } from "./data/themes.js";

// Apply saved theme immediately before first paint (avoids flash)
document.documentElement.dataset.theme = getInitialThemeId();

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
