// Boot readiness signal for the boot splash (BootSplash.tsx).
//
// AuthGate resolves the app's initial /auth/me check and calls
// markBootReady() the first time its `me` state lands (signed in, signed
// out, or the not-enforced posture — every outcome means the app
// underneath the splash is up). BootSplash listens here so it can fade
// the moment boot actually finished, bounded by its own minimum and
// maximum display timers. Page-lifetime only: nothing is persisted, so
// every fresh app open shows the splash again.

let ready = false;
const listeners = new Set<() => void>();

export function markBootReady(): void {
  if (ready) return;
  ready = true;
  listeners.forEach((cb) => cb());
  listeners.clear();
}

export function isBootReady(): boolean {
  return ready;
}

/** Subscribe to boot readiness; fires immediately if already ready. */
export function onBootReady(cb: () => void): () => void {
  if (ready) {
    cb();
    return () => {};
  }
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
