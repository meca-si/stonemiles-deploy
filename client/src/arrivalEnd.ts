// Auto-end route on arrival (x's approved automation pass,
// 2026-12-02): ending a route must not take digging — the trip
// sheet's End Route button and the driving rail's ■ button are two
// of the ways, and this is the third: when guidance itself reports
// arrival at the final destination, the route ends ITSELF after a
// short, visible countdown. The driver can cancel the countdown
// ("Keep route") or end immediately ("End now") from the arrival
// card; nothing ends silently or instantly, so a pass through the
// arrival radius on a through-route never kills guidance without
// warning.
//
// This module is the timing half only — pure functions over the
// arrival timestamp. App.tsx owns the state (when guidance first
// reported arrived, whether the driver cancelled) and the actual
// endRoute call, exactly the split autoAddStops.ts uses for stop
// selection.

/** How long the arrival card counts down before the route ends
 *  itself: x's universal map-popup window (10 seconds — every
 *  popup over the GPS map puts itself away in 10s). The card is
 *  on screen for exactly that window, counting down visibly, and
 *  the route ends as it closes; tapping away from the card is
 *  the driver's Keep-route tap (dismissing a popup never causes
 *  an irreversible action). */
export const ARRIVAL_AUTO_END_MS = 10_000;

export type ArrivalAutoEndState = {
  /** Guidance has reported arrival and the driver hasn't cancelled. */
  pending: boolean;
  /** The countdown has run out — the route should end now. */
  due: boolean;
  /** Whole seconds left on the countdown (0 when not pending). */
  secondsLeft: number;
};

/** The countdown state for one arrival.
 *  - arrivedAtMs null (not arrived, or arrival already handled)
 *    → not pending.
 *  - cancelled (driver tapped Keep route for this arrival)
 *    → not pending, never due.
 *  - otherwise pending until ARRIVAL_AUTO_END_MS has elapsed,
 *    then due. Clock skew (now before arrival) reads as a fresh
 *    countdown, never as instantly due. */
export function arrivalAutoEndState(args: {
  arrivedAtMs: number | null;
  nowMs: number;
  cancelled: boolean;
}): ArrivalAutoEndState {
  if (args.arrivedAtMs == null || args.cancelled) {
    return { pending: false, due: false, secondsLeft: 0 };
  }
  const elapsed = Math.max(0, args.nowMs - args.arrivedAtMs);
  const leftMs = ARRIVAL_AUTO_END_MS - elapsed;
  if (leftMs <= 0) return { pending: true, due: true, secondsLeft: 0 };
  return { pending: true, due: false, secondsLeft: Math.ceil(leftMs / 1000) };
}
