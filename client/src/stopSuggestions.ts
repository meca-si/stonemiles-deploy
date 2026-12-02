// Mid-route stop suggestions (x's approved automation pass,
// 2026-12-02): the stop planner's picks (autoAddStops.ts) are
// figured ONCE, when the route is planned. But a driver's clocks
// burn down while they roll — the 30-minute break deadline and
// the 11/14-hour rest deadline arrive mid-leg, and a plan figured
// at the shipper can have nothing to say about them. This module
// is the WHEN for re-figuring: pure functions that read the HOS
// clocks, what is already planned, and how much route is left,
// and say which suggestion kinds are DUE — App.tsx then re-runs
// the planner's own selection and surfaces the picks as cards
// (pending while rolling, never forced onto a moving route).
//
// Honesty rules, same as the planner's: this module picks no
// stops and invents no places — it only decides that a fresh
// planner pass is worth running. Prices stay the planner's own
// labelled estimates throughout.

import type { AutoAddStopKind } from "./autoAddStops";
import type { HosInput } from "./stopPlanner";

/** Suggest the 30-minute break when this much break clock (or
 *  less) remains — an hour's warning at highway pace is roughly
 *  one more exit cluster of choice, not a scramble. */
export const BREAK_SUGGEST_LEAD_H = 1;
/** Suggest the 10-hour rest when the tighter of the drive /
 *  window clocks falls to this — 90 minutes leaves real choice
 *  of where to shut down for the night. */
export const REST_SUGGEST_LEAD_H = 1.5;
/** A break suggestion with less route than this left is noise —
 *  the destination is the break. */
export const BREAK_MIN_REMAINING_MI = 15;
/** Same for the rest suggestion: arriving beats stopping short. */
export const REST_MIN_REMAINING_MI = 40;
/** Mid-route re-figuring cadence: a due suggestion retries on
 *  this rolling cadence (the planner may find candidates on a
 *  later pass as the corridor scan settles or the truck moves
 *  into denser data), never on every GPS fix. */
export const SUGGESTION_RETRY_EVERY_MI = 25;

/** Which suggestion kinds are due right now. A kind already
 *  covered by a planned stop (applied or pending) is not due —
 *  a fuel stop the planner combined with the break covers the
 *  break, because AutoAddStop.kinds lists every job a stop does.
 *  No HOS data → nothing is due (the app never guesses clocks). */
export function dueSuggestionKinds(args: {
  hos: HosInput;
  plannedKinds: readonly AutoAddStopKind[];
  remainingMi: number;
}): AutoAddStopKind[] {
  if (!args.hos.hasData) return [];
  const planned = new Set(args.plannedKinds);
  const due: AutoAddStopKind[] = [];
  if (
    args.hos.breakRemainH <= BREAK_SUGGEST_LEAD_H &&
    !planned.has("break") &&
    args.remainingMi > BREAK_MIN_REMAINING_MI
  ) {
    due.push("break");
  }
  const restClockH = Math.min(args.hos.driveRemainH, args.hos.windowRemainH);
  if (
    restClockH <= REST_SUGGEST_LEAD_H &&
    !planned.has("rest") &&
    args.remainingMi > REST_MIN_REMAINING_MI
  ) {
    due.push("rest");
  }
  return due;
}

/** The retry key for a set of due kinds at a point in the trip:
 *  same due set inside the same retry bucket → same key (the
 *  refresh already ran); a new kind coming due or the next
 *  bucket rolling over → a new key (run it again). Null when
 *  nothing is due. */
export function suggestionRefreshKey(
  due: readonly AutoAddStopKind[],
  progressMi: number,
): string | null {
  if (due.length === 0) return null;
  const bucket = Math.floor(Math.max(0, progressMi) / SUGGESTION_RETRY_EVERY_MI);
  return `${[...due].sort().join("+")}@${bucket}`;
}
