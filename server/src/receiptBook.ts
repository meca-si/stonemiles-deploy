// Receipt Book — pure rules module (x's build, 2026-12-08).
//
// The Receipt Book is the driver's own receipt ledger for tax time:
// snap a photo of a receipt (or type it in — the photo is optional),
// pick what it was for, and the app keeps the deductible figure for
// every row, totals it by quarter and year into the Quarterly Tax
// card, and exports the whole year as one CSV — "tax time is one
// export."
//
// WHO GETS IT (the gate, resolved in resolveReceiptBookAccess):
// drivers who file their own taxes — owner-operators and 1099
// contract drivers, INCLUDING a 1099 driver seated under a
// company's fleet. W-2 employee drivers do NOT get it: since the
// 2017 tax law change their unreimbursed expenses are not theirs to
// deduct, and the app never pretends otherwise (the same rule the
// Tax Worksheet prints on its face). The seat model says
// owner-operator (no company) / owner / driver / dispatch; only the
// "driver" seat is ambiguous, and there the driver's own tax lane
// decides: their profile declaration (profile.tax_lane) or a 1099
// pay entry in their Pay Book — the declaration made in dollars.
//
// DEDUCTION MATH (all money in integer cents, like the Pay Book):
//  - Meals: 80% of the food part + the tax on the food — the DOT
//    driver meal rate. The driver enters Food and Not food
//    separately; the receipt's food tax rides with the food. With
//    only a total entered (no split), 80% of the total.
//    Worked example (x's own Walmart run, 2026-12-08): total
//    $125.21, food $114.89, tax on the food $6.89, not-food $3.18
//    excluded → base $121.78 → deductible $97.42.
//  - Fuel / Supplies / Other: business costs, 100% counts.
//  - Personal: stored (the driver may want the record) but 0% —
//    it never enters any total.
// A Receipt Book dollar is its OWN pile: the Quarterly Tax card
// adds the piles (stub deductions, expenses, fuel, Receipt Book),
// so the same receipt is never logged in two piles — the card's
// note says so in plain words.
//
// This is a record for tax prep, not tax advice and not a filing —
// the UI carries that label.

import { fromCents, toCents } from "./payBook";

export const RECEIPT_CATEGORIES = ["meals", "fuel", "supplies", "other", "personal"] as const;
export type ReceiptCategory = (typeof RECEIPT_CATEGORIES)[number];

export function isReceiptCategory(value: string): value is ReceiptCategory {
  return (RECEIPT_CATEGORIES as readonly string[]).includes(value);
}

export function receiptCategoryLabel(category: string): string {
  switch (category) {
    case "meals":
      return "Meals";
    case "fuel":
      return "Fuel";
    case "supplies":
      return "Supplies";
    case "other":
      return "Other";
    case "personal":
      return "Personal";
    default:
      return category;
  }
}

/** The DOT driver meal deduction rate: 80% of the meal cost. */
export const MEAL_DEDUCTION_RATE = 0.8;

export interface ReceiptLike {
  spentAtMs: number;
  category: string;
  vendor: string | null;
  total: number;
  /** Meals split — null when the driver entered only the total. */
  foodAmount: number | null;
  nonFoodAmount: number | null;
  /** Tax on the FOOD part of a meals receipt (null = none entered). */
  foodTaxAmount: number | null;
}

/**
 * The deductible dollars for ONE receipt, cents-exact.
 * Meals with a split: 80% × (food + food tax) — the not-food part
 * and its tax never count. Meals total-only: 80% × total. Business
 * categories (fuel/supplies/other): the full total. Personal: 0.
 * Non-finite or negative inputs read as 0 rather than poisoning a
 * total.
 */
export function receiptDeductible(r: ReceiptLike): number {
  const totalC = Number.isFinite(r.total) ? Math.max(0, toCents(r.total)) : 0;
  switch (r.category) {
    case "personal":
      return 0;
    case "meals": {
      if (r.foodAmount == null || !Number.isFinite(r.foodAmount)) {
        return fromCents(Math.round(totalC * MEAL_DEDUCTION_RATE));
      }
      const foodC = Math.max(0, toCents(r.foodAmount));
      const foodTaxC = r.foodTaxAmount != null && Number.isFinite(r.foodTaxAmount) ? Math.max(0, toCents(r.foodTaxAmount)) : 0;
      return fromCents(Math.round((foodC + foodTaxC) * MEAL_DEDUCTION_RATE));
    }
    case "fuel":
    case "supplies":
    case "other":
      return fromCents(totalC);
    default:
      return 0;
  }
}

export interface ReceiptPeriodTotal {
  /** Spent in the period (all categories, personal included). */
  spent: number;
  /** Deductible in the period (personal never counts). */
  deductible: number;
  count: number;
}

export interface ReceiptBookSummary {
  year: number;
  /** Calendar quarters Q1–Q4 of `year`. */
  quarters: ReceiptPeriodTotal[];
  /** The whole year's totals. */
  yearTotals: ReceiptPeriodTotal & { deductibleByCategory: { category: ReceiptCategory; deductible: number; count: number }[] };
  hasData: boolean;
}

/** Calendar quarter index (0–3) for a UTC month index. Receipt dates
 *  are stamped at local noon like Pay Book entries, so the UTC
 *  month is the driver's month across US timezones — the same basis
 *  quarterlyTax.ts uses. */
function quarterForMonth(month0: number): number {
  return Math.floor(month0 / 3);
}

/** Add up one year of receipts by calendar quarter, plus the year's
 *  deductible split by category. */
export function summarizeReceiptBook(receipts: ReceiptLike[], year: number): ReceiptBookSummary {
  const quarters = [0, 1, 2, 3].map(() => ({ spentC: 0, dedC: 0, count: 0 }));
  const byCat = new Map<ReceiptCategory, { dedC: number; count: number }>();
  let spentC = 0;
  let dedC = 0;
  let count = 0;
  for (const r of receipts) {
    if (!Number.isFinite(r.spentAtMs)) continue;
    const d = new Date(r.spentAtMs);
    if (d.getUTCFullYear() !== year) continue;
    const q = quarters[quarterForMonth(d.getUTCMonth())]!;
    const ded = receiptDeductible(r);
    const spent = Number.isFinite(r.total) ? Math.max(0, toCents(r.total)) : 0;
    q.spentC += spent;
    q.dedC += toCents(ded);
    q.count += 1;
    spentC += spent;
    dedC += toCents(ded);
    count += 1;
    if (isReceiptCategory(r.category)) {
      const cur = byCat.get(r.category) ?? { dedC: 0, count: 0 };
      cur.dedC += toCents(ded);
      cur.count += 1;
      byCat.set(r.category, cur);
    }
  }
  return {
    year,
    quarters: quarters.map((q) => ({ spent: fromCents(q.spentC), deductible: fromCents(q.dedC), count: q.count })),
    yearTotals: {
      spent: fromCents(spentC),
      deductible: fromCents(dedC),
      count,
      deductibleByCategory: RECEIPT_CATEGORIES.map((category) => ({
        category,
        deductible: fromCents(byCat.get(category)?.dedC ?? 0),
        count: byCat.get(category)?.count ?? 0,
      })).filter((c) => c.count > 0),
    },
    hasData: count > 0,
  };
}

function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function moneyCell(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

/**
 * The year's export: one CSV the driver hands their preparer (or
 * keeps as the year's record). Oldest first, every receipt with its
 * deductible figure, personal rows included and marked 0.00 so the
 * file matches the book exactly. A totals line closes it.
 */
export function receiptBookCsv(receipts: ReceiptLike[], year: number): string {
  const rows = receipts
    .filter((r) => Number.isFinite(r.spentAtMs) && new Date(r.spentAtMs).getUTCFullYear() === year)
    .sort((a, b) => a.spentAtMs - b.spentAtMs);
  const lines: string[] = [
    ["Date", "Vendor", "Category", "Total", "Food", "Not food", "Tax on food", "Deductible"].join(","),
  ];
  let totalDedC = 0;
  for (const r of rows) {
    const ded = receiptDeductible(r);
    totalDedC += toCents(ded);
    lines.push(
      [
        new Date(r.spentAtMs).toISOString().slice(0, 10),
        csvCell(r.vendor ?? ""),
        csvCell(receiptCategoryLabel(r.category)),
        moneyCell(r.total),
        r.foodAmount != null ? moneyCell(r.foodAmount) : "",
        r.nonFoodAmount != null ? moneyCell(r.nonFoodAmount) : "",
        r.foodTaxAmount != null ? moneyCell(r.foodTaxAmount) : "",
        moneyCell(ded),
      ].join(","),
    );
  }
  lines.push(["", "", `Total deductible ${year}`, "", "", "", "", moneyCell(fromCents(totalDedC))].join(","));
  return lines.join("\n") + "\n";
}

// ---- The gate ---------------------------------------------------------------

export type ReceiptBookBasis = "owner_operator" | "fleet_owner" | "contractor_1099";

export interface ReceiptBookAccess {
  allowed: boolean;
  /** Why the book is open, or null when it is closed. */
  basis: ReceiptBookBasis | null;
  /** Plain-words explanation for the driver, either way. */
  reason: string;
}

/**
 * Who gets the Receipt Book, from server-side facts:
 * - membershipRole null (no company) = solo owner-operator → open.
 * - company role "owner" = fleet owner → open (their own business
 *   taxes; they are nobody's employee).
 * - company role "driver" = ambiguous seat → open only when the
 *   driver is a 1099 contractor: their own tax-lane declaration
 *   ("1099") or any 1099 pay entry in their Pay Book. Otherwise the
 *   book stays closed — a W-2 driver's expenses are not deductible
 *   to them, and a driver who IS 1099 can open it with one tap by
 *   declaring the lane (setReceiptBookTaxLane).
 * - anything else (dispatch, unknown) → closed: not a driving seat.
 */
export function resolveReceiptBookAccess(args: {
  membershipRole: string | null;
  taxLane: string | null;
  has1099Pay: boolean;
}): ReceiptBookAccess {
  const role = args.membershipRole;
  if (role == null) {
    return {
      allowed: true,
      basis: "owner_operator",
      reason: "Open — you run your own truck, so your receipts are your tax deductions.",
    };
  }
  if (role === "owner") {
    return {
      allowed: true,
      basis: "fleet_owner",
      reason: "Open — you own the company, so your receipts are your business's tax deductions.",
    };
  }
  if (role === "driver") {
    if (args.taxLane === "1099" || args.has1099Pay) {
      return {
        allowed: true,
        basis: "contractor_1099",
        reason: "Open — you're paid on a 1099, so your receipts are your tax deductions.",
      };
    }
    return {
      allowed: false,
      basis: null,
      reason:
        "The Receipt Book is for drivers who file their own taxes — owner-operators and drivers paid on a 1099. Your pay is W-2, so the company withholds your tax and work expenses aren't yours to deduct. If you're actually paid on a 1099, tap “I'm paid on a 1099” and the book opens.",
    };
  }
  return {
    allowed: false,
    basis: null,
    reason: "The Receipt Book lives on a driver's own seat — dispatch seats don't keep one.",
  };
}

/** Normalize a tax-lane value from storage or input: only the two
 *  real lanes survive; anything else reads as undeclared. */
export function normalizeTaxLane(value: string | null | undefined): "1099" | "w2" | null {
  return value === "1099" || value === "w2" ? value : null;
}
