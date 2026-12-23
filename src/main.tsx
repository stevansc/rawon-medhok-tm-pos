import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// Register PWA service worker on staff portals (never on customer QR pages)
if (import.meta.env.PROD && !window.location.pathname.startsWith("/customer")) {
  import("virtual:pwa-register")
    .then(({ registerSW }) => {
      registerSW({ immediate: true });
    })
    .catch((err) => console.error("Gagal mendaftarkan SW:", err));
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
