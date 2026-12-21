import { describe, expect, test } from "bun:test";
import {
  defaultPaidInBook,
  sanitizePaidInBook,
  seedPaidInBookForTruckUnit,
  normalizeDriverKind,
  paidInMetersOn,
  summarizePaidInAccount,
} from "./paidIn";

const TODAY = new Date("2026-12-21T12:00:00Z");

describe("Paid In meters", () => {
  test("x's seeded accounts read exactly as his statements say", () => {
    const book = seedPaidInBookForTruckUnit("8669");
    expect(book).not.toBeNull();
    const byId = new Map(book!.accounts.map((a) => [a.id, summarizePaidInAccount(a, TODAY)]));
    expect(byId.get("acct-escrow")).toMatchObject({ paid: 950, left: 1550, percent: 38 });
    expect(byId.get("acct-registration")).toMatchObject({ paid: 1000, left: 1500, percent: 40 });
    expect(byId.get("acct-truck")).toMatchObject({ paid: 742.86, left: 61657.14 });
    expect(byId.get("acct-trailer")).toMatchObject({ paid: 642.86, left: null, percent: null, payoffDate: null });
  });

  test("seed is his truck only — everyone else starts empty", () => {
    expect(seedPaidInBookForTruckUnit("1234")).toBeNull();
    expect(seedPaidInBookForTruckUnit(null)).toBeNull();
    const fresh = defaultPaidInBook();
    expect(fresh.accounts).toHaveLength(4);
    for (const a of fresh.accounts) {
      expect(a.lines).toHaveLength(0);
      expect(a.goal).toBeNull();
      expect(summarizePaidInAccount(a, TODAY).paid).toBe(0);
    }
  });

  test("payoff date estimates from remaining balance at current rate", () => {
    const weekly = summarizePaidInAccount(
      {
        id: "a", preset: "loan", name: "Loan", goal: 1000, rate: 100,
        frequency: "weekly", startDate: "2026-12-01",
        lines: [{ id: "l1", date: "2026-12-14", amount: 600, note: "" }],
      },
      TODAY,
    );
    expect(weekly).toMatchObject({ paid: 600, left: 400, percent: 60, paymentsLeft: 4, payoffDate: "2027-01-18", paidOff: false });

    const monthly = summarizePaidInAccount(
      {
        id: "b", preset: "insurance", name: "Insurance down payment", goal: 900, rate: 300,
        frequency: "monthly", startDate: null,
        lines: [{ id: "l1", date: "2026-12-01", amount: 300, note: "" }],
      },
      TODAY,
    );
    expect(monthly).toMatchObject({ left: 600, paymentsLeft: 2, payoffDate: "2027-02-21" });
  });

  test("paid off and no-rate accounts say so plainly", () => {
    const done = summarizePaidInAccount(
      {
        id: "a", preset: "permits", name: "IRP", goal: 500, rate: 100,
        frequency: "weekly", startDate: null,
        lines: [{ id: "l1", date: "2026-12-01", amount: 500, note: "" }],
      },
      TODAY,
    );
    expect(done).toMatchObject({ left: 0, percent: 100, paidOff: true, payoffDate: null });

    const varies = summarizePaidInAccount(
      {
        id: "b", preset: "escrow", name: "Escrow", goal: 2500, rate: null,
        frequency: "weekly", startDate: null,
        lines: [{ id: "l1", date: "2026-12-01", amount: 950, note: "" }],
      },
      TODAY,
    );
    expect(varies.payoffDate).toBeNull();
    expect(varies.paymentsLeft).toBeNull();
  });

  test("driver kind defaults: lease on, owner/company opt-in, explicit toggle wins", () => {
    expect(paidInMetersOn("company_lease", null)).toBe(true);
    expect(paidInMetersOn("owner_operator", null)).toBe(false);
    expect(paidInMetersOn("company", null)).toBe(false);
    expect(paidInMetersOn(null, null)).toBe(false);
    expect(paidInMetersOn("owner_operator", true)).toBe(true);
    expect(paidInMetersOn("company", true)).toBe(true);
    expect(paidInMetersOn("company_lease", false)).toBe(false);
    expect(normalizeDriverKind("company_lease")).toBe("company_lease");
    expect(normalizeDriverKind("bogus")).toBeNull();
  });

  test("sanitize drops bad rows and keeps good ones sorted", () => {
    const book = sanitizePaidInBook({
      accounts: [
        {
          id: "x", preset: "bogus", name: "  My loan ", goal: 2000, rate: -5,
          frequency: "daily", startDate: "not-a-date",
          lines: [
            { id: "2", date: "2026-12-10", amount: 100, note: "second" },
            { id: "1", date: "2026-12-03", amount: 50.005, note: "first" },
            { id: "bad", date: "2026-13-40", amount: 10, note: "" },
            { id: "bad2", date: "2026-12-05", amount: -10, note: "" },
          ],
        },
        "nonsense",
      ],
    });
    expect(book.accounts).toHaveLength(1);
    const a = book.accounts[0]!;
    expect(a.preset).toBe("custom");
    expect(a.name).toBe("My loan");
    expect(a.rate).toBeNull();
    expect(a.frequency).toBe("weekly");
    expect(a.startDate).toBeNull();
    expect(a.lines.map((l) => l.id)).toEqual(["1", "2"]);
  });
});
