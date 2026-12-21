// Paid In — payoff meters (x's build, 2026-12-21).
//
// "A meter or something to show how much you paid in individual
// account like escrow and registration and truck payment trailer
// payments" — then widened the same day: "Do for all payments that
// have a payoff day. Available for owner operator and company lease
// drivers."
//
// So: ANY payment account the driver is paying down gets a meter —
// truck lease/purchase, trailer lease, escrow/maintenance fund,
// registration, insurance down-payment installments, ELD/equipment,
// permits/IRP, a loan, or a custom account. Each account carries a
// payoff total (or none, for rental/ongoing charges — those read
// paid-to-date only, plainly no finish line), a payment amount +
// frequency, a start date, and dated payment lines. The meter shows
// paid, left, percent, and an estimated payoff date from the
// remaining balance at the current rate.
//
// WHO GETS IT: everyone. Owner-operators AND company lease drivers
// (lease-purchase under a carrier) both carry payoff accounts, so
// there is deliberately NO role/tier/tax-lane gate here — unlike the
// Receipt Book, nothing about a payoff meter depends on how the
// driver is paid.
//
// SOURCE OF TRUTH: the driver's own dated lines, entered by hand
// (statement lines typed in as they land). Nothing auto-reads a
// settlement statement into these meters; the panel says so.
//
// Money is cents-exact via payBook's helpers, like the rest of Money.

import { fromCents, toCents } from "./payBook";

export const PAID_IN_PRESETS = [
  { key: "truck", label: "Truck lease / purchase", icon: "🚛", frequency: "weekly" },
  { key: "trailer", label: "Trailer lease", icon: "📦", frequency: "weekly" },
  { key: "escrow", label: "Escrow / Maintenance Fund", icon: "🛡️", frequency: "weekly" },
  { key: "registration", label: "Registration", icon: "🪪", frequency: "monthly" },
  { key: "insurance", label: "Insurance", icon: "🧾", frequency: "monthly" },
  { key: "equipment", label: "ELD / equipment", icon: "📟", frequency: "monthly" },
  { key: "permits", label: "Permits / IRP", icon: "🛣️", frequency: "monthly" },
  { key: "loan", label: "Loan", icon: "🏦", frequency: "monthly" },
  { key: "rental", label: "Trailer rental (no payoff)", icon: "🔁", frequency: "weekly" },
  { key: "custom", label: "Custom account", icon: "🎯", frequency: "weekly" },
] as const;

// Driver kind (x, 2026-12-21): chosen at signup, asked once for
// existing accounts, changeable later. Paid In defaults follow it:
// company lease purchase = meters ON (payoff payments come out of
// every settlement); owner operator + company driver = opt-in
// toggle, off until they turn it on. Nobody is hard-blocked.
export const DRIVER_KINDS = [
  { key: "company", label: "Company driver", detail: "I drive the company's truck" },
  { key: "company_lease", label: "Company lease purchase", detail: "I'm buying my truck through a carrier" },
  { key: "owner_operator", label: "Owner operator", detail: "My truck, my authority or leased on" },
] as const;
export type DriverKind = (typeof DRIVER_KINDS)[number]["key"];

export function normalizeDriverKind(v: unknown): DriverKind | null {
  return DRIVER_KINDS.some((k) => k.key === v) ? (v as DriverKind) : null;
}

/** Meters on? An explicit opt-in/out always wins; otherwise the
 *  kind decides (lease purchase on, the rest off until opted in). */
export function paidInMetersOn(kind: DriverKind | null, optIn: boolean | null): boolean {
  if (optIn != null) return optIn;
  return kind === "company_lease";
}

export type PaidInPresetKey = (typeof PAID_IN_PRESETS)[number]["key"];

export function paidInPresetLabel(key: string): string {
  return PAID_IN_PRESETS.find((p) => p.key === key)?.label ?? "Custom account";
}

export interface PaidInLine {
  id: string;
  /** ISO date (yyyy-mm-dd) the payment came out. */
  date: string;
  amount: number;
  note: string;
}

export interface PaidInAccount {
  id: string;
  preset: string;
  name: string;
  /** Payoff total; null = no finish line (rental / ongoing). */
  goal: number | null;
  /** Usual payment amount; null = varies / not set. */
  rate: number | null;
  frequency: "weekly" | "monthly";
  /** ISO date the account started, or null. */
  startDate: string | null;
  lines: PaidInLine[];
}

export interface PaidInBook {
  accounts: PaidInAccount[];
}

export interface PaidInSummary {
  paid: number;
  /** Null when the account has no payoff total. */
  left: number | null;
  /** 0–100, one decimal; null when no payoff total. */
  percent: number | null;
  /** Estimated payoff ISO date at the current rate; null when it
   *  cannot be figured (no goal, no rate, or already paid off —
   *  paidOff says which). */
  payoffDate: string | null;
  paymentsLeft: number | null;
  paidOff: boolean;
}

const MAX_ACCOUNTS = 40;
const MAX_LINES = 600;
const MAX_AMOUNT = 10_000_000;

function cleanAmount(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > MAX_AMOUNT) return null;
  return fromCents(toCents(v));
}

function cleanDate(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const d = new Date(`${v.trim()}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : v.trim();
}

function cleanText(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

let fallbackId = 0;
function cleanId(v: unknown): string {
  const s = cleanText(v, 64);
  return s || `pi-${Date.now().toString(36)}-${++fallbackId}`;
}

/** Validate + normalize a whole book from the wire / storage. Bad
 *  rows drop out rather than poisoning the meters. */
export function sanitizePaidInBook(raw: unknown): PaidInBook {
  const accountsRaw = (raw as { accounts?: unknown } | null)?.accounts;
  if (!Array.isArray(accountsRaw)) return { accounts: [] };
  const accounts: PaidInAccount[] = [];
  for (const a of accountsRaw.slice(0, MAX_ACCOUNTS)) {
    if (!a || typeof a !== "object") continue;
    const row = a as Record<string, unknown>;
    const preset = PAID_IN_PRESETS.some((p) => p.key === row.preset) ? String(row.preset) : "custom";
    const name = cleanText(row.name, 80) || paidInPresetLabel(preset);
    const lines: PaidInLine[] = [];
    if (Array.isArray(row.lines)) {
      for (const l of row.lines.slice(0, MAX_LINES)) {
        if (!l || typeof l !== "object") continue;
        const lr = l as Record<string, unknown>;
        const amount = cleanAmount(lr.amount);
        const date = cleanDate(lr.date);
        if (amount == null || date == null) continue;
        lines.push({ id: cleanId(lr.id), date, amount, note: cleanText(lr.note, 160) });
      }
    }
    lines.sort((x, y) => x.date.localeCompare(y.date));
    accounts.push({
      id: cleanId(row.id),
      preset,
      name,
      goal: cleanAmount(row.goal),
      rate: cleanAmount(row.rate),
      frequency: row.frequency === "monthly" ? "monthly" : "weekly",
      startDate: cleanDate(row.startDate),
      lines,
    });
  }
  return { accounts };
}

/** The four starter accounts every driver sees first — empty, no
 *  goals guessed, ready to edit. */
export function defaultPaidInBook(): PaidInBook {
  const mk = (preset: PaidInPresetKey, name: string): PaidInAccount => ({
    id: `acct-${preset}`,
    preset,
    name,
    goal: null,
    rate: null,
    frequency: "weekly",
    startDate: null,
    lines: [],
  });
  return {
    accounts: [
      mk("escrow", "Escrow / Maintenance Fund"),
      mk("registration", "Registration"),
      mk("truck", "Truck payment"),
      mk("trailer", "Trailer payment"),
    ],
  };
}

/**
 * x's own starting lines (Dec 21, 2026, from his Gast statements),
 * seeded ONLY for his truck (unit 8669 on the profile) — every
 * other driver starts from defaultPaidInBook(). The seed is a
 * starting point he can edit or delete line by line; it is never
 * served to another account and never appears on public surfaces.
 */
export function seedPaidInBookForTruckUnit(unit: string | null | undefined): PaidInBook | null {
  if ((unit ?? "").trim() !== "8669") return null;
  const line = (id: string, date: string, amount: number, note: string): PaidInLine => ({ id, date, amount, note });
  return {
    accounts: [
      {
        id: "acct-escrow",
        preset: "escrow",
        name: "Escrow / Maintenance Fund",
        goal: 2500,
        rate: null, // varies with the weekly amount made
        frequency: "weekly",
        startDate: "2026-11-23",
        lines: [
          line("esc-1", "2026-12-11", 250, "Week 2 statement"),
          line("esc-2", "2026-12-18", 700, "Week 3 statement"),
        ],
      },
      {
        id: "acct-registration",
        preset: "registration",
        name: "Registration",
        goal: 2500,
        rate: null, // varies with the weekly amount made
        frequency: "weekly",
        startDate: "2026-11-23",
        lines: [
          line("reg-1", "2026-12-11", 300, "Week 2 statement"),
          line("reg-2", "2026-12-18", 700, "Week 3 statement"),
        ],
      },
      {
        id: "acct-truck",
        preset: "truck",
        name: "Truck payment",
        goal: 62400,
        rate: 400,
        frequency: "weekly",
        startDate: "2026-11-23",
        lines: [
          line("trk-1", "2026-12-11", 342.86, "Week 2 statement (6 days)"),
          line("trk-2", "2026-12-18", 400, "Week 3 statement"),
        ],
      },
      {
        id: "acct-trailer",
        preset: "rental",
        name: "Trailer rental",
        goal: null, // rental, not lease — no finish line
        rate: 225,
        frequency: "weekly",
        startDate: "2026-11-23",
        lines: [
          line("trl-1", "2026-12-04", 192.86, "Week 1 statement (6 days)"),
          line("trl-2", "2026-12-11", 225, "Week 2 statement"),
          line("trl-3", "2026-12-18", 225, "Week 3 statement"),
        ],
      },
    ],
  };
}

/** Meter math for one account. `today` is injectable for tests. */
export function summarizePaidInAccount(account: PaidInAccount, today: Date = new Date()): PaidInSummary {
  const paidC = account.lines.reduce((sum, l) => sum + toCents(Math.max(0, l.amount)), 0);
  const paid = fromCents(paidC);
  if (account.goal == null || account.goal <= 0) {
    return { paid, left: null, percent: null, payoffDate: null, paymentsLeft: null, paidOff: false };
  }
  const goalC = toCents(account.goal);
  const leftC = Math.max(0, goalC - paidC);
  const percent = Math.min(100, Math.round((paidC / goalC) * 1000) / 10);
  const paidOff = leftC === 0;
  let payoffDate: string | null = null;
  let paymentsLeft: number | null = null;
  if (!paidOff && account.rate != null && account.rate > 0) {
    paymentsLeft = Math.ceil(leftC / toCents(account.rate));
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 12));
    if (account.frequency === "monthly") d.setUTCMonth(d.getUTCMonth() + paymentsLeft);
    else d.setUTCDate(d.getUTCDate() + paymentsLeft * 7);
    payoffDate = d.toISOString().slice(0, 10);
  }
  return { paid, left: fromCents(leftC), percent, payoffDate, paymentsLeft, paidOff };
}

export function summarizePaidInBook(book: PaidInBook, today: Date = new Date()) {
  return book.accounts.map((account) => ({ account, summary: summarizePaidInAccount(account, today) }));
}
