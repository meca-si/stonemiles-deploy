// BootSplash — the full-screen load screen shown on every fresh app
// open (x, 2026-12-09), modelled on the Love's app splash: the
// STONEMILES badge up top, then a safety notice with a warning
// triangle in big, plain words (older-driver-first: large type, high
// contrast, one clear message).
//
// Behaviour:
// - Renders at boot, over everything, while the app loads underneath.
// - Fades on its own once AuthGate's first /auth/me check has resolved
//   (bootSignal.markBootReady) — no tap needed, ever.
// - Stays up at least MIN_MS so the warning is actually readable, and
//   never longer than MAX_MS, so a slow network can't trap the driver
//   on it. The moment the fade starts it stops eating touches.
// - Page-lifetime only: no storage flags, so it shows again on the
//   next fresh open, same as Love's.
//
// Pure overlay: it changes no auth, routing, or app behaviour.

import { useEffect, useRef, useState } from "react";
import { isBootReady, onBootReady } from "./bootSignal";
import appIcon from "./assets/app-icon.webp";

const MIN_MS = 1800;
const MAX_MS = 4000;
const FADE_MS = 450;

export function BootSplash() {
  const [fading, setFading] = useState(false);
  const [gone, setGone] = useState(false);
  const startedAt = useRef(Date.now());
  const fadeStarted = useRef(false);

  useEffect(() => {
    const beginFade = () => {
      if (fadeStarted.current) return;
      fadeStarted.current = true;
      setFading(true);
      window.setTimeout(() => setGone(true), FADE_MS);
    };
    const tryFade = () => {
      if (!isBootReady()) return;
      const elapsed = Date.now() - startedAt.current;
      if (elapsed >= MIN_MS) beginFade();
    };
    const unsubscribe = onBootReady(tryFade);
    const minTimer = window.setTimeout(tryFade, MIN_MS);
    const maxTimer = window.setTimeout(beginFade, MAX_MS);
    return () => {
      unsubscribe();
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, []);

  if (gone) return null;

  return (
    <div
      role="status"
      aria-label="STONEMILES is loading. Safety notice: always obey all traffic laws and practice safe driving. Do not manually operate this app while your vehicle is in motion."
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        background: "#050a1a",
        color: "#e8ecf4",
        fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "48px 28px 40px",
        boxSizing: "border-box",
        opacity: fading ? 0 : 1,
        transition: `opacity ${FADE_MS}ms ease`,
        pointerEvents: fading ? "none" : "auto",
      }}
    >
      {/* Badge + wordmark, upper-middle, like the Love's layout. */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 18,
        }}
      >
        <img
          src={appIcon}
          alt="STONEMILES icon — a stone milepost with a truck carved into its face, sealed at the base by a glowing ring of chain links"
          width={128}
          height={128}
          style={{ width: 128, height: 128, borderRadius: 28 }}
        />
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: 1 }}>
            STONEMILES
          </div>
          <div style={{ fontSize: 16, color: "#9fb0d0", marginTop: 4 }}>
            by Stonervision
          </div>
        </div>
      </div>

      {/* Safety notice, lower third. */}
      <div style={{ textAlign: "center", maxWidth: 420 }}>
        <svg
          width="52"
          height="46"
          viewBox="0 0 52 46"
          aria-hidden="true"
          style={{ display: "block", margin: "0 auto 14px" }}
        >
          <path
            d="M26 3 L50 43 L2 43 Z"
            fill="#facc15"
            stroke="#0a0f1e"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <rect x="23.8" y="17" width="4.4" height="13" rx="2" fill="#0a0f1e" />
          <circle cx="26" cy="36.5" r="2.6" fill="#0a0f1e" />
        </svg>
        <div style={{ fontSize: 26, fontWeight: 800, marginBottom: 10 }}>
          Safety Notice
        </div>
        <p style={{ fontSize: 19, lineHeight: 1.55, margin: 0 }}>
          Always obey all traffic laws and practice safe driving. Do not
          manually operate this app while your vehicle is in motion.
        </p>
      </div>
    </div>
  );
}
