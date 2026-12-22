// rateWatch — the Pay door's "Rate Watch" card (x's build,
// 2026-11-17): two honest rate pictures side by side.
//
// (1) MARKET BENCHMARKS — the week's published spot market, seeded
// from the source's public weekly report (Truckstop.com / FTR,
// broker-posted averages, fuel included). A benchmark is market
// DIRECTION, never a quote for any load, and the card says so.
// Updating to a new week is a one-object edit of
// RATE_WATCH_BENCHMARKS below — every figure in it must come from
// that week's published report; a lane the report gives no clean
// national absolute for shows its change + year-over-year only
// (ratePerMile: null), never an invented number.
//
// (2) STONERVISION RATE INDEX — our own loads' truth: load revenue
// (rate + additional charges — the same load total payRpm divides)
// over LOADED miles, for loads whose delivery sealed inside the
// window, grouped by the load's recorded equipment type. Deadhead
// miles are NOT counted (same rule as payRpm). Privacy/honesty
// gate: a figure shows ONLY when at least MIN_INDEX_LOADS sealed
// loads stand behind it — below that the index is "building" and
// shows the sealed-load count alone. The index is aggregates only:
// no single load's rate, customer, or lane ever leaves this math.

export interface RateWatchBenchmarkRow {
  /** Load equipment value the row speaks for (loads.equipmentType). */
  equipment: string;
  label: string;
  /** Published national $/mi for the week, or null when the week's
   *  report published no clean national absolute for this lane. */
  ratePerMile: number | null;
  /** The week's move, in the source's own terms. */
  weeklyChange: string;
  /** The week's move in cents, numeric (for arrows/sorting). */
  changeCents: number;
  /** Week-over-week change in posted loads, percent; null if the
   *  report didn't publish one for this lane. */
  loadsChangePct: number | null;
  /** Rate vs the same week last year, percent; null when the
   *  week's summary published no rate-vs-last-year figure. */
  vsLastYearPct: number | null;
  /** Which way the lane moved this week — drives the arrow/color. */
  direction: "up" | "down" | "flat";
  /** A plain note the source itself made about this lane, or null. */
  note: string | null;
}

export interface RateWatchBenchmarks {
  weekLabel: string;
  weekNumber: number;
  /** ISO YYYY-MM-DD the week ends — staleness is judged off this. */
  weekEndingIso: string;
  weekEndingLabel: string;
  source: string;
  /** Total spot average for the week, $/mi, fuel included; null when
   *  the week's summary published changes only, no absolute. */
  totalSpotPerMile: number | null;
  /** Total-market move this week, cents; null if unpublished. */
  totalChangeCents: number | null;
  /** "What this means" — plain-words lines from the week's summary. */
  whatThisMeans: readonly string[];
  /** "How to use this" — plain-words lines for judging a load. */
  howToUse: readonly string[];
  rows: readonly RateWatchBenchmarkRow[];
}

export const RATE_WATCH_BENCHMARKS: RateWatchBenchmarks = {
  // Week 50 (x, 2026-12-22: "Do the app update like this" — the
  // Truckstop.com / FTR Week 50 summary post, week ending Dec 18,
  // 2026). The post published CHANGES and percents only — no
  // absolute $/mi anywhere — so every ratePerMile/totalSpotPerMile
  // here is null and the cards show direction only. Never fill an
  // absolute in from an older week. NEXT WEEK'S REFRESH = edit this
  // one object (and the preview/site copies of it).
  weekLabel: "Week 50",
  weekNumber: 50,
  weekEndingIso: "2026-12-18",
  weekEndingLabel: "ending Dec 18, 2026",
  source: "Truckstop.com / FTR — broker-posted spot averages",
  totalSpotPerMile: null,
  totalChangeCents: 4.2,
  whatThisMeans: [
    "Total market rates rose 4.2¢ — the fourth gain in five weeks.",
    "Diesel is falling, so rates excluding fuel are beating all-in rates year over year for the first time since Labor Day.",
    "Dry van sits about 9¢ below its all-time high, with the holiday weeks still ahead.",
  ],
  howToUse: [
    "Use this to judge direction before you negotiate — is your lane rising or slipping?",
    "These are broker-posted averages: market direction, not a quote for your load.",
    "Your lane, miles, deadhead, and timing still set your price. Hold your floor in a rising lane.",
  ],
  rows: [
    {
      equipment: "dry_van",
      label: "Dry Van",
      ratePerMile: null,
      weeklyChange: "+1.7¢",
      changeCents: 1.7,
      loadsChangePct: 1.7,
      vsLastYearPct: 33,
      direction: "up",
      note: "Biggest gain for this week since 2020, and about 9¢ below the all-time high. Volume almost 7% higher than a year ago.",
    },
    {
      equipment: "reefer",
      label: "Reefer",
      ratePerMile: null,
      weeklyChange: "−5¢",
      changeCents: -5,
      loadsChangePct: 3.6,
      vsLastYearPct: null,
      direction: "down",
      note: "Slipped after dropping about 29¢ the week before. Volume still more than 12% below last year — the weakest prior-year comparison since early January.",
    },
    {
      equipment: "flatbed",
      label: "Flatbed",
      ratePerMile: null,
      weeklyChange: "just over +5¢",
      changeCents: 5,
      loadsChangePct: 0.6,
      vsLastYearPct: null,
      direction: "up",
      note: "Largest gain for this week in six years, after falling nearly 5¢ the week before. Volume nearly 11% higher than a year ago.",
    },
  ],
};

// ---------------------------------------------------------------------
// NATIONAL RPM BENCHMARKS — the board card's yardstick (x's order,
// 2026-11-25): a load's rate-con price broken down to its rate per
// mile, stood next to the real national average for the load's
// equipment lane. DAT publishes clean national absolutes per
// equipment (broker-to-carrier spot, linehaul + fuel surcharge —
// the same all-in basis as a rate con's total), which the
// Truckstop/FTR summary above does not, so this table carries its
// own source and week and is seeded from DAT's published weekly
// release, copied verbatim. Same honesty rules as the benchmarks
// above: a lane DAT publishes no all-in absolute for gets NO row —
// never derive one from a linehaul figure plus an assumed fuel
// surcharge — and the card shows no comparison for that lane.
// Refreshing is a one-object edit of NATIONAL_RPM_BENCHMARKS when a
// new DAT week publishes.

export interface NationalRpmRow {
  /** Load equipment value the row speaks for (loads.equipmentType). */
  equipment: string;
  label: string;
  /** Published national average spot rate, $/mi, fuel included. */
  ratePerMile: number;
}

export interface NationalRpmBenchmarks {
  /** The DAT 7-day window the figures cover, e.g. "Nov 14–20, 2026". */
  weekLabel: string;
  source: string;
  rows: readonly NationalRpmRow[];
}

export const NATIONAL_RPM_BENCHMARKS: NationalRpmBenchmarks = {
  weekLabel: "Nov 14–20, 2026",
  source:
    "DAT Freight & Analytics — 7-day national average spot rates, broker-to-carrier, linehaul + fuel surcharge (release of Nov 24, 2026)",
  rows: [
    { equipment: "dry_van", label: "Dry van", ratePerMile: 3.11 },
    { equipment: "reefer", label: "Reefer", ratePerMile: 3.73 },
    { equipment: "flatbed", label: "Flatbed", ratePerMile: 3.58 },
  ],
};

/** Equipment labels for the index buckets — the same words the load
 *  form's equipment picker uses. Unknown values keep their raw text. */
export const RATE_INDEX_EQUIPMENT_LABELS: Readonly<Record<string, string>> = {
  flatbed: "Flatbed",
  open_deck: "Open deck",
  rgn: "RGN",
  oversized: "Oversized",
  dry_van: "Dry van",
  reefer: "Reefer",
  container: "Container",
};

/** A rate figure shows only when at least this many sealed loads
 *  stand behind it — below that, the index is still building. */
export const MIN_INDEX_LOADS = 5;

export interface RateWatchLoadLike {
  /** When the load's delivery sealed (ms since epoch). */
  sealedAtMs: number;
  /** Load total (rate + additional charges); null = no rate on file. */
  revenue: number | null;
  /** Loaded miles as recorded on the load; null = not recorded. */
  loadedMiles: number | null;
  /** The load's recorded equipment type; null = not set. */
  equipmentType: string | null;
}

export interface RateIndexBucket {
  /** Equipment value, or "all" for the overall bucket. */
  equipment: string;
  label: string;
  /** Counted loads behind the figure (rate + miles on file). */
  loadCount: number;
  /** revenue / loaded miles, cents-rounded. */
  rpm: number;
}

export interface RateIndex {
  windowDays: number;
  minLoads: number;
  /** Every load sealed inside the window, counted or not. */
  sealedLoadCount: number;
  /** In-window sealed loads with a rate and loaded miles on file —
   *  the loads the index math stands on. */
  countedLoadCount: number;
  /** The overall figure, or null while fewer than minLoads counted
   *  loads stand behind it. */
  overall: RateIndexBucket | null;
  /** Equipment buckets that clear the minLoads gate, most loads
   *  first. Buckets under the gate are not returned at all. */
  byEquipment: RateIndexBucket[];
  /** True when the overall figure shows. */
  hasIndex: boolean;
}

const DAY_MS = 86_400_000;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function computeRateIndex(
  loads: readonly RateWatchLoadLike[],
  nowMs: number,
  windowDays = 90,
  minLoads = MIN_INDEX_LOADS,
): RateIndex {
  const from = nowMs - windowDays * DAY_MS;
  let sealedLoadCount = 0;
  let countedLoadCount = 0;
  let totalRevenue = 0;
  let totalMiles = 0;
  const buckets = new Map<string, { revenue: number; miles: number; count: number }>();
  for (const l of loads) {
    if (!(l.sealedAtMs > from && l.sealedAtMs <= nowMs)) continue;
    sealedLoadCount++;
    if (l.revenue == null || !Number.isFinite(l.revenue)) continue;
    if (l.loadedMiles == null || !(l.loadedMiles > 0)) continue;
    countedLoadCount++;
    totalRevenue += l.revenue;
    totalMiles += l.loadedMiles;
    if (l.equipmentType) {
      const b = buckets.get(l.equipmentType) ?? { revenue: 0, miles: 0, count: 0 };
      b.revenue += l.revenue;
      b.miles += l.loadedMiles;
      b.count++;
      buckets.set(l.equipmentType, b);
    }
  }
  const overall: RateIndexBucket | null =
    countedLoadCount >= minLoads && totalMiles > 0
      ? { equipment: "all", label: "All equipment", loadCount: countedLoadCount, rpm: round2(totalRevenue / totalMiles) }
      : null;
  const byEquipment: RateIndexBucket[] = [];
  for (const [equipment, b] of buckets) {
    if (b.count < minLoads || !(b.miles > 0)) continue;
    byEquipment.push({
      equipment,
      label: RATE_INDEX_EQUIPMENT_LABELS[equipment] ?? equipment,
      loadCount: b.count,
      rpm: round2(b.revenue / b.miles),
    });
  }
  byEquipment.sort((a, b) => b.loadCount - a.loadCount || a.label.localeCompare(b.label));
  return {
    windowDays,
    minLoads,
    sealedLoadCount,
    countedLoadCount,
    overall,
    byEquipment,
    hasIndex: overall != null,
  };
}
