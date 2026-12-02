// myPayday.ts — the pure half of the calendar's "My payday"
// control (cab fix, 2026-12-02).
//
// x's payday is every Friday — his carrier settles on Fridays —
// so when no pay cycle is stated yet, the control opens with
// Friday + every week already picked: the common case is one tap
// on Save, and changing it is buttons, not a form hunt. The
// stated cycle is what the server's payday projection reads
// (driverCalendar.ts projectPaydays): weekly needs the weekday,
// every-2-weeks needs the weekday AND one known payday (the
// anchor) to count from. No amounts ever ride this — the calendar
// marks the day, the money stays in Money.

export const PAYDAY_WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/** Friday — x's carrier settles Fridays; the preselected weekday
 *  whenever nothing is stated yet. Matches the server's weekday
 *  numbering (0 = Sunday … 6 = Saturday, UTC). */
export const DEFAULT_PAYDAY_WEEKDAY = 5;

export type PayCycleChoice = "weekly" | "biweekly" | "none";

export type PaydaySettingsLike = {
  payCycleKind: string;
  payWeekday: number | null;
  payAnchorOn?: string | null;
} | null | undefined;

/** What the control opens showing. A stated cycle opens as
 *  stated; NOTHING stated opens at Friday + every week (x's
 *  payday), ready to save in one tap. */
export function paydayChoiceDefaults(settings: PaydaySettingsLike): { kind: PayCycleChoice; weekday: number } {
  if (settings && (settings.payCycleKind === "weekly" || settings.payCycleKind === "biweekly")) {
    return {
      kind: settings.payCycleKind,
      weekday:
        typeof settings.payWeekday === "number" && settings.payWeekday >= 0 && settings.payWeekday <= 6
          ? settings.payWeekday
          : DEFAULT_PAYDAY_WEEKDAY,
    };
  }
  return { kind: "weekly", weekday: DEFAULT_PAYDAY_WEEKDAY };
}

/** The most recent date (YYYY-MM-DD, UTC) whose weekday is the
 *  given one, today included — the every-2-weeks anchor default:
 *  "the last payday I had" is the natural count-from point, and
 *  the driver can pick any other known payday instead. */
export function mostRecentWeekdayIso(weekday: number, nowMs: number): string {
  const d = new Date(nowMs);
  const back = (d.getUTCDay() - weekday + 7) % 7;
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back));
  return t.toISOString().slice(0, 10);
}

/** The cycle in plain words: "every Friday" / "every other
 *  Friday" / "no set payday". */
export function paydayWords(kind: PayCycleChoice, weekday: number): string {
  const name = PAYDAY_WEEKDAY_NAMES[weekday] ?? PAYDAY_WEEKDAY_NAMES[DEFAULT_PAYDAY_WEEKDAY];
  if (kind === "weekly") return `every ${name}`;
  if (kind === "biweekly") return `every other ${name}`;
  return "no set payday";
}
