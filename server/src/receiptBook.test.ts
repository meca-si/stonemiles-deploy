// Receipt Book — pure-math + gating tests (receiptBook.ts).
// The worked example is x's own Walmart receipt from 2026-12-08,
// read line by line in chat: total $125.21, food $114.89, tax on the
// food $6.89, not-food $3.18 (DenTek) + its $0.25 tax excluded.

import { describe, expect, test } from "bun:test";
import {
  normalizeTaxLane,
  receiptBookCsv,
  receiptDeductible,
  resolveReceiptBookAccess,
  summarizeReceiptBook,
  type ReceiptLike,
} from "./receiptBook";

const at = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

function receipt(partial: Partial<ReceiptLike>): ReceiptLike {
  return {
    spentAtMs: at("2026-12-08"),
    category: "meals",
    vendor: "Walmart",
    total: 0,
    foodAmount: null,
    nonFoodAmount: null,
    foodTaxAmount: null,
    ...partial,
  };
}

describe("receiptDeductible — meals", () => {
  test("x's worked example: $125.21 total, food $114.89 + food tax $6.89 → $97.42", () => {
    const ded = receiptDeductible(
      receipt({ total: 125.21, foodAmount: 114.89, nonFoodAmount: 3.18, foodTaxAmount: 6.89 }),
    );
    // Base: food + its tax = 121.78; 80% DOT meal rate → 97.42.
    expect(ded).toBe(97.42);
  });

  test("the not-food part never counts, however big it is", () => {
    const ded = receiptDeductible(
      receipt({ total: 200, foodAmount: 50, nonFoodAmount: 150, foodTaxAmount: 0 }),
    );
    expect(ded).toBe(40);
  });

  test("no split entered → 80% of the total", () => {
    expect(receiptDeductible(receipt({ total: 50 }))).toBe(40);
    expect(receiptDeductible(receipt({ total: 33.33 }))).toBe(26.66);
  });

  test("food entered without its tax → 80% of the food alone", () => {
    expect(receiptDeductible(receipt({ total: 60, foodAmount: 50, nonFoodAmount: 10 }))).toBe(40);
  });
});

describe("receiptDeductible — other categories", () => {
  test("fuel, supplies and other count at 100%", () => {
    expect(receiptDeductible(receipt({ category: "fuel", total: 402.85 }))).toBe(402.85);
    expect(receiptDeductible(receipt({ category: "supplies", total: 25.5 }))).toBe(25.5);
    expect(receiptDeductible(receipt({ category: "other", total: 75 }))).toBe(75);
  });

  test("personal is stored but counts 0", () => {
    expect(receiptDeductible(receipt({ category: "personal", total: 999.99 }))).toBe(0);
  });

  test("an unknown category counts 0, never a guess", () => {
    expect(receiptDeductible(receipt({ category: "bogus", total: 10 }))).toBe(0);
  });
});

describe("summarizeReceiptBook", () => {
  const rows: ReceiptLike[] = [
    receipt({ spentAtMs: at("2026-01-15"), category: "fuel", total: 300, vendor: "Love's" }),
    receipt({ spentAtMs: at("2026-02-10"), category: "meals", total: 125.21, foodAmount: 114.89, nonFoodAmount: 3.18, foodTaxAmount: 6.89 }),
    receipt({ spentAtMs: at("2026-05-02"), category: "personal", total: 20, vendor: "Home" }),
    receipt({ spentAtMs: at("2026-12-08"), category: "supplies", total: 45.1, vendor: "Walmart" }),
    receipt({ spentAtMs: at("2025-12-31"), category: "fuel", total: 999, vendor: "Last year" }),
  ];

  test("quarters and year totals, personal excluded from deductible only", () => {
    const s = summarizeReceiptBook(rows, 2026);
    expect(s.hasData).toBe(true);
    expect(s.quarters[0]).toEqual({ spent: 425.21, deductible: 397.42, count: 2 });
    expect(s.quarters[1]).toEqual({ spent: 20, deductible: 0, count: 1 });
    expect(s.quarters[2]).toEqual({ spent: 0, deductible: 0, count: 0 });
    expect(s.quarters[3]).toEqual({ spent: 45.1, deductible: 45.1, count: 1 });
    expect(s.yearTotals.spent).toBe(490.31);
    expect(s.yearTotals.deductible).toBe(442.52);
    expect(s.yearTotals.count).toBe(4);
  });

  test("deductible by category lists only categories that appear", () => {
    const s = summarizeReceiptBook(rows, 2026);
    expect(s.yearTotals.deductibleByCategory).toEqual([
      { category: "meals", deductible: 97.42, count: 1 },
      { category: "fuel", deductible: 300, count: 1 },
      { category: "supplies", deductible: 45.1, count: 1 },
      { category: "personal", deductible: 0, count: 1 },
    ]);
  });

  test("an empty year reads as no data", () => {
    const s = summarizeReceiptBook(rows, 2030);
    expect(s.hasData).toBe(false);
    expect(s.yearTotals.deductible).toBe(0);
  });
});

describe("receiptBookCsv", () => {
  test("one row per receipt, oldest first, with the year's deductible total", () => {
    const csv = receiptBookCsv(
      [
        receipt({ spentAtMs: at("2026-12-08"), category: "meals", total: 125.21, foodAmount: 114.89, nonFoodAmount: 3.18, foodTaxAmount: 6.89, vendor: "Walmart, Theodore" }),
        receipt({ spentAtMs: at("2026-01-15"), category: "fuel", total: 300, vendor: "Love's" }),
      ],
      2026,
    );
    const lines = csv.trimEnd().split("\n");
    expect(lines[0]).toBe("Date,Vendor,Category,Total,Food,Not food,Tax on food,Deductible");
    expect(lines[1]).toBe("2026-01-15,Love's,Fuel,300.00,,,,300.00");
    expect(lines[2]).toBe('2026-12-08,"Walmart, Theodore",Meals,125.21,114.89,3.18,6.89,97.42');
    expect(lines[3]).toBe(",,Total deductible 2026,,,,,397.42");
  });
});

describe("resolveReceiptBookAccess — the gate", () => {
  test("solo (no company) is an owner-operator → open", () => {
    const a = resolveReceiptBookAccess({ membershipRole: null, taxLane: null, has1099Pay: false });
    expect(a.allowed).toBe(true);
    expect(a.basis).toBe("owner_operator");
  });

  test("fleet owner → open", () => {
    const a = resolveReceiptBookAccess({ membershipRole: "owner", taxLane: null, has1099Pay: false });
    expect(a.allowed).toBe(true);
    expect(a.basis).toBe("fleet_owner");
  });

  test("1099 driver under a company's fleet, declared lane → open", () => {
    const a = resolveReceiptBookAccess({ membershipRole: "driver", taxLane: "1099", has1099Pay: false });
    expect(a.allowed).toBe(true);
    expect(a.basis).toBe("contractor_1099");
  });

  test("1099 driver under a fleet, no declaration but 1099 pay on file → open", () => {
    const a = resolveReceiptBookAccess({ membershipRole: "driver", taxLane: null, has1099Pay: true });
    expect(a.allowed).toBe(true);
    expect(a.basis).toBe("contractor_1099");
  });

  test("W-2 employee driver → closed, with the plain reason", () => {
    const a = resolveReceiptBookAccess({ membershipRole: "driver", taxLane: "w2", has1099Pay: false });
    expect(a.allowed).toBe(false);
    expect(a.basis).toBeNull();
    expect(a.reason).toContain("W-2");
  });

  test("company driver, nothing declared, no 1099 pay → closed (never guessed open)", () => {
    const a = resolveReceiptBookAccess({ membershipRole: "driver", taxLane: null, has1099Pay: false });
    expect(a.allowed).toBe(false);
  });

  test("dispatch seat → closed", () => {
    const a = resolveReceiptBookAccess({ membershipRole: "dispatch", taxLane: "1099", has1099Pay: true });
    expect(a.allowed).toBe(false);
  });
});

describe("normalizeTaxLane", () => {
  test("only the two real lanes survive", () => {
    expect(normalizeTaxLane("1099")).toBe("1099");
    expect(normalizeTaxLane("w2")).toBe("w2");
    expect(normalizeTaxLane("W2")).toBeNull();
    expect(normalizeTaxLane("")).toBeNull();
    expect(normalizeTaxLane(null)).toBeNull();
    expect(normalizeTaxLane(undefined)).toBeNull();
  });
});
