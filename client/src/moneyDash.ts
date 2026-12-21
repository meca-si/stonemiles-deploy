// moneyDash.ts — pure display math for the Money Dash reskin
// (2026-12-21): the header/cards x asked for, figured only from the
// Money Overview's own recorded figures. No estimates dressed as
// facts: projections label themselves, thin history gets none.

export interface DashMiles {
  perWeek: number | null;
  perMonth: number | null;
  perYear: number | null;
}

/** Miles pace from sealed miles over recorded-pay weeks. A pace,
 *  labelled projected on the card — nulls when there's no base. */
export function dashMilesPace(miles: number, weeksWithEntries: number): DashMiles {
  if (!(miles > 0) || weeksWithEntries <= 0) return { perWeek: null, perMonth: null, perYear: null };
  const perWeek = miles / weeksWithEntries;
  return {
    perWeek: Math.round(perWeek),
    perMonth: Math.round(perWeek * (52 / 12)),
    perYear: Math.round(perWeek * 52),
  };
}

/** Whole-percent share, clamped; null when there's no whole. */
export function dashSharePct(part: number, whole: number): number | null {
  if (!(whole > 0)) return null;
  return Math.max(0, Math.min(100, Math.round((part / whole) * 100)));
}

export function dashWeeksLabel(weeks: number): string {
  return weeks === 1 ? "1 week" : `${weeks} weeks`;
}
