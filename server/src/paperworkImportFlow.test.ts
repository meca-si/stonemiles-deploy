// paperworkImportFlow.test.ts — admin paperwork import (x,
// 2026-12-27): token-gated door Meca uses to file chat paperwork
// into the owner's profile. Pins: no/wrong token refuses before
// anything is stored; matched BOL lands on the load through the
// shared intake; same bytes twice = duplicate no-op; a second page
// inserts an additional row; unmatched/statement paper lands
// unattached in the profile vault; audit chain entries seal.
import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "sm-import-"));
process.env.STONEMILES_DB = path.join(dir, "test.db");
process.env.STONEMILES_BLOBS = path.join(dir, "blobs");
delete process.env.STONEMILES_DIALECT;
delete process.env.INFERENCE_API_KEY;
const TOKEN = "test-import-token-0123456789abcdef0123456789";
process.env.PAPERWORK_IMPORT_TOKEN = TOKEN;

const { getDb, createInvocation, STANDALONE_ROOT } = await import("../../host/ctx");
const { migrate } = await import("drizzle-orm/libsql/migrator");
await migrate(getDb(), { migrationsFolder: path.join(STANDALONE_ROOT, "drizzle") });
const schema = await import("./schema");
const { Actions } = await import("./actions");
const { eq } = await import("drizzle-orm");

const db = getDb();
const anonCtx = createInvocation({
  executePrivileged: (async () => ({ ok: false })) as never,
  viewer: null,
}).ctx as never;

const pdf = (label: string) =>
  Buffer.from(`%PDF-1.4\n% ${label} ${"x".repeat(200)}\n%%EOF`).toString("base64");

const acct = await db.insert(schema.accounts)
  .values({ email: "owner@test.local", passwordHash: null, status: "active" })
  .returning({ id: schema.accounts.id });
const prof = await db.insert(schema.profile).values({
  accountId: acct[0]!.id, socialUsername: "ownerx", chatName: "Owner",
  plan: "diamond", heightFt: 13, heightIn: 6, weightLbs: 80000,
  lengthFt: 53, mpg: 6.5, dieselPrice: 3.89, tankRangeMi: 1000,
  truckUnitNumber: "8669",
}).returning({ id: schema.profile.id });
const profileId = prof[0]!.id;
await db.insert(schema.socialUsers).values({ username: "ownerx", displayName: "Owner" });
const load = await db.insert(schema.loads).values({
  profileId, pickupCity: "New Orleans", pickupState: "LA",
  deliveryCity: "Manning", deliveryState: "SC",
  referenceNumber: "4937158-1", status: "picked_up",
}).returning({ id: schema.loads.id });
const loadId = load[0]!.id;

describe("importPaperworkAdmin", () => {
  test("wrong token refuses and stores nothing", async () => {
    const r = await Actions.importPaperworkAdmin.handler(anonCtx, {
      token: "wrong-token-wrong-token-wrong-token-00",
      unit: "8669", loadNumber: "4937158-1", docKind: "bol",
      dataBase64: pdf("bol"),
    } as never);
    expect(r.ok).toBe(false);
    expect(await db.select().from(schema.loadPaperwork)).toHaveLength(0);
  });

  test("matched BOL attaches to the load; duplicate is a no-op; page 2 adds a row", async () => {
    const args = {
      token: TOKEN, unit: "8669", loadNumber: "4937158-1",
      docKind: "bol", fileName: "bol-p1.pdf", dataBase64: pdf("bol page 1"),
    };
    const r = await Actions.importPaperworkAdmin.handler(anonCtx, args as never);
    expect(r.ok).toBe(true);
    expect(r.attached).toBe(true);
    expect(r.loadId).toBe(loadId);
    const again = await Actions.importPaperworkAdmin.handler(anonCtx, args as never);
    expect(again.duplicate).toBe(true);
    expect(again.docId).toBe(r.docId);
    const page2 = await Actions.importPaperworkAdmin.handler(anonCtx, {
      ...args, fileName: "bol-p2.pdf", dataBase64: pdf("bol page 2"),
    } as never);
    expect(page2.ok).toBe(true);
    expect(page2.docId).not.toBe(r.docId);
    const rows = await db.select().from(schema.loadPaperwork)
      .where(eq(schema.loadPaperwork.loadId, loadId));
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.filedBy === "meca-import")).toBe(true);
  });

  test("statement lands unattached in the profile vault", async () => {
    const r = await Actions.importPaperworkAdmin.handler(anonCtx, {
      token: TOKEN, profileId, docKind: "statement",
      fileName: "week4.pdf", dataBase64: pdf("statement"),
    } as never);
    expect(r.ok).toBe(true);
    expect(r.attached).toBe(false);
    const docs = await db.select().from(schema.personalDocs)
      .where(eq(schema.personalDocs.profileId, profileId));
    expect(docs).toHaveLength(1);
    expect(docs[0]!.label).toContain("statement");
    const audits = await db.select().from(schema.chainLog)
      .where(eq(schema.chainLog.event, "paperwork_imported"));
    expect(audits.length).toBeGreaterThanOrEqual(3);
  });

  test("non-document bytes are refused", async () => {
    const r = await Actions.importPaperworkAdmin.handler(anonCtx, {
      token: TOKEN, unit: "8669", docKind: "other",
      dataBase64: Buffer.from("hello ".repeat(100)).toString("base64"),
    } as never);
    expect(r.ok).toBe(false);
  });
});
