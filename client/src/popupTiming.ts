// Universal map-popup rule (x's standing order, 2026-12-02):
// EVERY prompt, popup, or sheet that appears over the GPS map
// auto-closes after 10 seconds, and closes immediately when the
// driver taps anywhere outside it. No popup may require finding a
// specific close button — the core users are older drivers, and a
// popup that fights them gets the app deleted.
//
// This module is the timing half only: the surfaces in App.tsx own
// their open state and their close actions, and each one asks this
// one question — "has this popup been up, untouched, for the full
// window?" Interaction with the popup itself restarts the window
// (a driver mid-tap on a big button is using the popup, not being
// fought by it); the moment they stop touching it, the countdown
// runs and it puts itself away.

/** The universal auto-close window for anything over the map. */
export const MAP_POPUP_AUTO_CLOSE_MS = 10_000;

/** True when a popup opened (or was last touched) at `sinceMs`
 *  has been sitting untouched long enough to put itself away.
 *  A sinceMs of 0/null means "not open" — never due. Clock skew
 *  (now before since) is never due. */
export function popupShouldAutoClose(args: { sinceMs: number | null; nowMs: number }): boolean {
  if (args.sinceMs == null || args.sinceMs <= 0) return false;
  return args.nowMs - args.sinceMs >= MAP_POPUP_AUTO_CLOSE_MS;
}
