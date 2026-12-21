// BootSplash — the full-screen load screen shown on every fresh app
// open (x, 2026-12-09), modelled on the Love's app splash: the
// STONEMILES badge up top, then a safety notice with a warning
// triangle in big, plain words (older-driver-first: large type, high
// contrast, one clear message).
//
// Background (x, 2026-12-10): his W900 pulling a trailer on the
// highway, day or night by the clock on the device — 6 AM to 7 PM
// local shows the day shot, everything else the night shot. The
// shot slowly pushes in while loading so the truck feels like it's
// rolling (CSS transform on the photo layer; no video weight).
//
// Behaviour:
// - Renders at boot, over everything, while the app loads underneath.
// - Fades on its own once AuthGate's first /auth/me check has resolved
//   (bootSignal.markBootReady) — no tap needed, ever.
// - Stays up at least 10 seconds (x, 2026-12-21: splash shows
//   10–15 seconds) and is fully gone by 15 seconds even if loading
//   stalls, so a slow network can't trap the driver on it. A plain
//   loading bar + words show it is loading, not frozen. The moment
//   the fade starts it stops eating touches.
// - Page-lifetime only: no storage flags, so it shows again on the
//   next fresh open, same as Love's.
//
// Pure overlay: it changes no auth, routing, or app behaviour.

import { useEffect, useRef, useState } from "react";
import {
  isBootReady,
  onBootReady,
  SPLASH_FADE_MS,
  SPLASH_MAX_MS,
  SPLASH_MIN_MS,
  splashShouldFade,
} from "./bootSignal";
import appIcon from "./assets/app-icon.webp";
import w900Day from "./assets/w900-splash-day.webp";
import w900Night from "./assets/w900-splash-night.webp";

const MIN_MS = SPLASH_MIN_MS;
const MAX_MS = SPLASH_MAX_MS;
const FADE_MS = SPLASH_FADE_MS;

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
      if (splashShouldFade(elapsed, isBootReady())) beginFade();
    };
    const unsubscribe = onBootReady(tryFade);
    const minTimer = window.setTimeout(tryFade, MIN_MS);
    const maxTimer = window.setTimeout(beginFade, MAX_MS - FADE_MS);
    return () => {
      unsubscribe();
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, []);

  if (gone) return null;

  const hour = new Date().getHours();
  const bg = hour >= 6 && hour < 19 ? w900Day : w900Night;

  return (
    <div
      role="status"
      aria-label="STONEMILES is loading. Safety notice: always obey all traffic laws and practice safe driving. Do not manually operate this app while your vehicle is in motion."
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        backgroundColor: "#050a1a",
        overflow: "hidden",
        color: "#e8ecf4",
        textShadow: "0 1px 8px rgba(0,0,0,0.8)",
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
      <style>{`@keyframes splash-roll { from { transform: scale(1.06) translateX(1.5%); } to { transform: scale(1.16) translateX(-1.5%); } } @keyframes splash-load { from { width: 4%; } to { width: 100%; } }`}</style>
      {/* Rolling photo layer + readability gradient. */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "-4%",
          backgroundImage: `url(${bg})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
          animation: "splash-roll 15s ease-out forwards",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(rgba(5,10,26,0.55), rgba(5,10,26,0.15) 40%, rgba(5,10,26,0.72))",
        }}
      />

      {/* Badge + wordmark, upper-middle, like the Love's layout. */}
      <div
        style={{
          position: "relative",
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
          <div style={{ fontSize: 16, color: "#d7e2f5", marginTop: 4 }}>
            by Stonervision
          </div>
        </div>
      </div>

      {/* Safety notice, lower third. */}
      <div style={{ position: "relative", textAlign: "center", maxWidth: 420 }}>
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
        {/* Plain loading indicator: bar fills across the hold so the
            screen reads as loading, not frozen. */}
        <div style={{ marginTop: 26 }} aria-hidden="true">
          <div
            style={{
              height: 10,
              borderRadius: 999,
              background: "rgba(232,236,244,0.25)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                borderRadius: 999,
                background: "#4ade80",
                animation: `splash-load ${MAX_MS}ms linear forwards`,
              }}
            />
          </div>
          <div style={{ fontSize: 17, fontWeight: 700, marginTop: 10 }}>
            Loading STONEMILES…
          </div>
        </div>
      </div>
    </div>
  );
}
