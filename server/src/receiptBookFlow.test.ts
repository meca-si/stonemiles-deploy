// receiptBookFlow.test.ts — INTEGRATION tests for the Receipt Book
// actions, run against the REAL handlers over a throwaway migrated
// SQLite database:
//
//   (a) a solo owner-operator's book is open; the worked example
//       from receiptBook.test.ts ($125.21 Walmart receipt) deducts
//       $97.42 through the real add/list/export path
//   (b) a 1099 driver seated under a company's fleet gets the book
//       (declared lane OR 1099 pay on file); a W-2 company driver
//       does not, and cannot add
//   (c) ISOLATION: one driver's receipts never appear in another's
//   (d) the Receipt Book pile rolls into the Quarterly Tax card
//
// Pure-math coverage lives in receiptBook.test.ts. Hermetic:
// STONEMILES_DB / STONEMILES_BLOBS point into a temp dir before
// host/ctx is imported (both bind at module load).

import { describe, expect, test } from "bun:test";
import type { Ctx } from "@hatch/space-sdk";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "sm-receipt-book-"));
process.env.STONEMILES_DB = path.join(dir, "test.db");
process.env.STONEMILES_BLOBS = path.join(dir, "blobs");
delete process.env.STONEMILES_DIALECT;

const { getDb, createInvocation, STANDALONE_ROOT } = await import("../../host/ctx");
const { migrate } = await import("drizzle-orm/libsql/migrator");
await migrate(getDb(), { migrationsFolder: path.join(STANDALONE_ROOT, "drizzle") });
const schema = await import("./schema");
const { Actions } = await import("./actions");

type CtxT = Ctx;

const privStub = async () => ({ ok: false, notConfigured: true, status: null, providerId: null, errorMessage: null });

interface SeededUser {
  accountId: number;
  profileId: number;
  username: string;
  email: string;
}

async function seedUser(username: string, chatName: string): Promise<SeededUser> {
  const db = getDb();
  const email = `${username}@test.local`;
  const acct = await db
    .insert(schema.accounts)
    .values({ email, passwordHash: null, status: "active" })
    .returning({ id: schema.accounts.id });
  const prof = await db
    .insert(schema.profile)
    .values({
      accountId: acct[0]!.id,
      socialUsername: username,
      chatName,
      plan: "diamond",
      heightFt: 13,
      heightIn: 6,
      weightLbs: 80000,
      lengthFt: 53,
      mpg: 6.5,
      dieselPrice: 3.89,
      tankRangeMi: 1000,
      payBasis: "cpm",
      driverCpm: 0.62,
      driverPayPct: null,
      companyName: null,
    })
    .returning({ id: schema.profile.id });
  return { accountId: acct[0]!.id, profileId: prof[0]!.id, username, email };
}

function ctxFor(u: SeededUser): CtxT {
  return createInvocation({
    executePrivileged: privStub as never,
    viewer: {
      accountId: u.accountId,
      profileId: u.profileId,
      username: u.username,
      email: u.email,
      isOwner: false,
      status: "active",
      totpPending: false,
      hasTeamSeat: false,
      sessionId: 1,
    },
  }).ctx as unknown as CtxT;
}

const db = getDb();
const { eq } = await import("drizzle-orm");

// --- Solo owner-operator ------------------------------------------------------
const solo = await seedUser("rbsolo", "Solo Sam");
const soloCtx = ctxFor(solo);

// --- A company with three driver seats ----------------------------------------
const fleet = await seedUser("rbfleetowner", "Fleet Owner");
const companyId = (
  await db.insert(schema.companies).values({ name: "Receipt Test Fleet LLC", ownerUsername: fleet.username }).returning({ id: schema.companies.id })
)[0]!.id;
await db.insert(schema.companyMembers).values({ companyId, username: fleet.username, role: "owner" });

const w2Driver = await seedUser("rbw2driver", "Wanda W2");
const w2Ctx = ctxFor(w2Driver);
await db.insert(schema.companyMembers).values({ companyId, username: w2Driver.username, role: "driver" });
await db.update(schema.profile).set({ taxLane: "w2" }).where(eq(schema.profile.id, w2Driver.profileId));

const laneDriver = await seedUser("rblanedriver", "Larry Lane");
const laneCtx = ctxFor(laneDriver);
await db.insert(schema.companyMembers).values({ companyId, username: laneDriver.username, role: "driver" });

const payDriver = await seedUser("rbpaydriver", "Pat Pay");
const payCtx = ctxFor(payDriver);
await db.insert(schema.companyMembers).values({ companyId, username: payDriver.username, role: "driver" });
await db.insert(schema.payEntries).values({
  username: payDriver.username,
  kind: "1099",
  isForm: false,
  payer: "Receipt Test Fleet LLC",
  paidAt: new Date("2026-02-10T17:00:00Z"),
  gross: 5000,
  federalWithheld: 0,
  stateWithheld: 0,
  otherDeductions: 0,
  deductionLines: null,
  perDiem: 0,
});

const addArgs = {
  spentAt: "2026-12-08T12:00:00.000Z",
  category: "meals" as const,
  vendor: "Walmart",
  total: 125.21,
  foodAmount: 114.89,
  nonFoodAmount: 3.18,
  foodTaxAmount: 6.89,
  notes: null,
  photoDataBase64: null,
  photoMime: null,
};

describe("receipt book — solo owner-operator", () => {
  test("the book is open, and the worked example deducts $97.42 end to end", async () => {
    const before = await Actions.getReceiptBook.handler(soloCtx, { year: 2026 });
    expect(before.allowed).toBe(true);
    expect(before.basis).toBe("owner_operator");
    expect(before.hasData).toBe(false);

    const added = await Actions.addReceipt.handler(soloCtx, addArgs);
    expect(added.deductible).toBe(97.42);

    const fuel = await Actions.addReceipt.handler(soloCtx, {
      ...addArgs,
      spentAt: "2026-12-01T12:00:00.000Z",
      category: "fuel" as const,
      vendor: "Love's",
      total: 300,
      foodAmount: null,
      nonFoodAmount: null,
      foodTaxAmount: null,
    });
    expect(fuel.deductible).toBe(300);

    const personal = await Actions.addReceipt.handler(soloCtx, {
      ...addArgs,
      spentAt: "2026-12-05T12:00:00.000Z",
      category: "personal" as const,
      vendor: "Home",
      total: 50,
      foodAmount: null,
      nonFoodAmount: null,
      foodTaxAmount: null,
    });
    expect(personal.deductible).toBe(0);

    const book = await Actions.getReceiptBook.handler(soloCtx, { year: 2026 });
    expect(book.hasData).toBe(true);
    expect(book.receipts.length).toBe(3);
    // Newest first (highest id first): personal, meals, fuel.
    expect(book.receipts[0]!.category).toBe("personal");
    expect(book.yearTotals.deductible).toBe(397.42);
    expect(book.yearTotals.spent).toBe(475.21);
    expect(book.quarters[3]!.deductible).toBe(397.42); // all December — Q4

    const csv = await Actions.exportReceiptBook.handler(soloCtx, { year: 2026 });
    expect(csv.count).toBe(3);
    expect(csv.deductibleTotal).toBe(397.42);
    expect(csv.csv).toContain("97.42");
    expect(csv.filename).toBe("receipt-book-2026.csv");

    const del = await Actions.deleteReceipt.handler(soloCtx, { id: personal.id });
    expect(del.ok).toBe(true);
    const after = await Actions.getReceiptBook.handler(soloCtx, { year: 2026 });
    expect(after.receipts.length).toBe(2);
  });

  test("a receipt with a photo keeps the photo on file", async () => {
    const added = await Actions.addReceipt.handler(soloCtx, {
      ...addArgs,
      spentAt: "2026-11-20T12:00:00.000Z",
      category: "supplies" as const,
      vendor: "Truck stop",
      total: 25.5,
      foodAmount: null,
      nonFoodAmount: null,
      foodTaxAmount: null,
      photoDataBase64: Buffer.from("fake-jpeg-bytes").toString("base64"),
      photoMime: "image/jpeg",
    });
    expect(added.deductible).toBe(25.5);
    const book = await Actions.getReceiptBook.handler(soloCtx, { year: 2026 });
    const row = book.receipts.find((r) => r.id === added.id);
    expect(row?.hasPhoto).toBe(true);
    expect(row?.photoUrl).toBeTruthy();
  });
});

describe("receipt book — the gate under a company's fleet", () => {
  test("W-2 company driver: closed, and adding is refused", async () => {
    const book = await Actions.getReceiptBook.handler(w2Ctx, { year: 2026 });
    expect(book.allowed).toBe(false);
    expect(book.receipts.length).toBe(0);
    await expect(Actions.addReceipt.handler(w2Ctx, addArgs)).rejects.toThrow();
  });

  test("company driver with nothing declared: closed until he declares 1099, then open", async () => {
    const before = await Actions.getReceiptBook.handler(laneCtx, { year: 2026 });
    expect(before.allowed).toBe(false);
    expect(before.seatRole).toBe("driver");
    const set = await Actions.setReceiptBookTaxLane.handler(laneCtx, { lane: "1099" });
    expect(set.allowed).toBe(true);
    const after = await Actions.getReceiptBook.handler(laneCtx, { year: 2026 });
    expect(after.allowed).toBe(true);
    expect(after.basis).toBe("contractor_1099");
    expect(after.taxLane).toBe("1099");
  });

  test("company driver with 1099 pay on file: open with no declaration", async () => {
    const book = await Actions.getReceiptBook.handler(payCtx, { year: 2026 });
    expect(book.allowed).toBe(true);
    expect(book.basis).toBe("contractor_1099");
  });

  test("fleet owner: open", async () => {
    const book = await Actions.getReceiptBook.handler(ctxFor(fleet), { year: 2026 });
    expect(book.allowed).toBe(true);
    expect(book.basis).toBe("fleet_owner");
  });
});

describe("receipt book — isolation and the tax card", () => {
  test("ISOLATION: the lane driver's book never shows the solo driver's receipts", async () => {
    const book = await Actions.getReceiptBook.handler(laneCtx, { year: 2026 });
    expect(book.receipts.length).toBe(0);
    expect(book.yearTotals.deductible).toBe(0);
  });

  test("the Receipt Book pile rolls into the Quarterly Tax card", async () => {
    // payDriver: $5,000 of 1099 pay in Feb 2026 (P1). A Feb meals
    // receipt at the worked example nets $97.42 against P1.
    await Actions.addReceipt.handler(payCtx, { ...addArgs, spentAt: "2026-02-11T12:00:00.000Z" });
    const tax = await Actions.getQuarterlyTax.handler(payCtx, { year: 2026, incomeRatePct: 12 });
    expect(tax.periods[0]!.receiptDeductions).toBe(97.42);
    expect(tax.periods[0]!.net).toBe(4902.58);
    expect(tax.totals.receiptDeductions).toBe(97.42);
  });
});
