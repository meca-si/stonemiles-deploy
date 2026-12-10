// Phase 2a — schema dialect transform.
//
// Reads server/src/schema-sqlite.ts (the verbatim Phase 1 SQLite schema)
// and writes server/src/schema-pg.ts: the same tables in
// drizzle-orm/pg-core dialect. The transform is purely textual because the
// source schema uses a small, fully regular set of declaration shapes
// (verified by enumeration before this script was written):
//
//   integer("x", { mode: "boolean" })     -> boolean("x")
//   integer("x", { mode: "timestamp_ms" })-> timestamp("x", { withTimezone: true, mode: "date" })
//   integer("x").primaryKey({ autoIncrement: true }) -> serial("x").primaryKey()
//   integer("x")                          -> integer("x")        (unchanged)
//   real("x")                             -> doublePrecision("x") (SQLite REAL is float8;
//                                             pg `real` is float4 and would lose cents)
//   text(...)                             -> text(...)            (unchanged; enum opts carry over)
//   sqliteTable(                          -> pgTable(
//
// Every replacement is counted and asserted; any leftover SQLite marker
// fails the run loudly instead of emitting a half-converted schema.
// Counts updated at the Phase 2 merge (auth Phase 2b schema additions:
// +7 auth tables, +1 boolean (accounts.is_owner), +22 timestamp_ms,
// +7 autoincrement PKs; REAL unchanged). Migration 0109 (board
// assignment flow) adds +3 timestamp_ms (board_loads pickup/delivery
// appointments + decline time); its text columns ride the unchanged
// text rule. Migration 0110 (send door) adds +2 timestamp_ms
// (broker_submissions pickup/delivery appointments). Migration 0111
// (library document sends) adds +1 table, +1 autoincrement PK, +2
// timestamp_ms (document_sends created/sent). Migration 0112
// (receive links) adds +1 table, +1 autoincrement PK, +2 timestamp_ms
// (receive_links created/revoked). Migration 0113
// (social identities + passkeys) adds +2 tables, +2 autoincrement PKs,
// +3 timestamp_ms (identities linked_at; passkeys created/last_used).
// Migration 0117 (chat email alerts) adds +1 table (chat_member_reads)
// with a composite (group_id, username) primaryKey — the primaryKey
// builder name is identical in both dialects and rides through.
// Migration 0118 (My Truck + maintenance log) adds +2 tables
// (maintenance_log_entries, maintenance_log_attachments), +2
// autoincrement PKs, +5 timestamp_ms (entries performed/next-due/
// created/updated + attachments created), +3 REAL (entry odometer,
// cost, next-due miles); the 8 profile truck-identity columns are
// plain integer/text and ride the unchanged rules. Migration 0120
// (truck + trailer photos, My Trailer identity) adds +1 table
// (vehicle_photos), +1 autoincrement PK, +1 timestamp_ms (photo
// created_at); the 4 profile trailer-identity columns are plain
// integer/text and ride the unchanged rules. Migration 0121 (points
// earning lanes) adds +2 tables (poster_referrals, sealed_lanes),
// +1 autoincrement PK (poster_referrals.id; sealed_lanes' PK is a
// text lane key and rides the unchanged text rule), +3 timestamp_ms
// (poster_referrals created/landed + sealed_lanes first_sealed_at);
// the fuel_price_reports.reporter column is plain text.
// Migration 0122 (DVIR completion + detention timer) adds +2 tables
// (dvir_defect_links, detention_records), +2 autoincrement PKs,
// +6 timestamp_ms (defect link created; detention appt/arrived/
// departed/created/updated), +6 REAL (DVIR lat/lon; detention
// arrive/depart lat/lon), +1 boolean (dvir safe_to_operate); the
// dvir truck/trailer label columns, the maintenance status column,
// and detention place/chain-hash text ride the unchanged text rule.
// Migration 0123 (trailer model) adds no table and no converted
// column: the profile trailer_model column is plain text and rides
// the unchanged text rule.
// Migration 0124 (Rewards Layer 2) adds +1 table
// (points_safety_holds) with +1 autoincrement PK and +2 timestamp_ms
// (created/updated); the profile birth_month / birth_day columns are
// plain integers and ride the unchanged integer rule (there is no
// birth-year column by design). Migrations 0125 (credential alerts)
// and 0126 (invoicing) were hand-mirrored into the PG schema without
// re-running this transform, which left its expected counts stale;
// the 0127 run re-baselines them against the source (0125/0126
// account for +2 autoincrement PKs, +7 timestamp_ms, +1 REAL).
// Migration 0127 (fleet visibility) adds +1 table
// (driver_fleet_status) with a text primary key (rides the unchanged
// text rule), +2 timestamp_ms (eta_at, published_at), and +2 REAL
// (end_lat, end_lon); its remaining columns are plain integer/text.
// Migration 0128 (offline mode + ELD sync + push plumbing) adds +3
// tables (offline_captures — composite text PK, rides the text rule;
// notifications; push_devices — text PK on the token), +1
// autoincrement PK (notifications.id), +8 timestamp_ms (captures
// captured/synced; notifications read/created/updated; devices
// created/updated/last-seen), and +1 boolean (push_devices.enabled).
// Migration 0129 (autonomy core) adds +2 tables (status_outbox,
// auto_exceptions), +2 autoincrement PKs, +4 timestamp_ms (outbox
// created; exceptions resolved/created/updated), and +1 REAL
// (outbox confidence); the remaining columns are plain integer/text.
// Migration 0130 (paperwork-to-pay) adds +1 table (load_paperwork),
// +1 autoincrement PK, +6 timestamp_ms (extraction/confirmed/send/
// invoice-auto/created/updated); NO rate or money column exists on
// it by design, and the remaining columns are plain integer/text.
// Migration 0131 (broker-grade identity) adds +1 table
// (broker_bond_alert_dismissals), +1 autoincrement PK, +3
// timestamp_ms (broker identity verified_at, poster-load screen
// stamp, dismissal dismissed_at), and +1 REAL (the broker's own
// bond amount — their record only, never the trust summary); the
// remaining new columns are plain integer/text.
// Migration 0132 (parking reservations + detention collection)
// adds +1 table (parking_reservations), +1 autoincrement PK, +6
// timestamp_ms (detention claim generated/sent; reservation eta /
// latest-arrival / created / updated), and +4 REAL (the load's
// driver-recorded detention terms; reservation stop lat/lon +
// miles-along-route); the claim-status / claim-recipient /
// reservation status / partner columns are plain text.
// Migration 0133 (DQF manager) adds +3 tables (dqf_files,
// dqf_entries, dqf_alert_dismissals), +3 autoincrement PKs, +5
// timestamp_ms (file created/updated; entry voided/created;
// dismissal dismissed_at); the entry dates ride as YYYY-MM-DD
// text (the credential-alert convention) and the remaining new
// columns are plain integer/text.
// Migration 0134 (factoring) adds +4 timestamp_ms to
// load_invoices (factor packaged/submitted/advanced/settled);
// the status / partner / ref / package-manifest columns are
// plain text.
// Migration 0135 (home-time guarantee + retention) adds +4
// tables (home_time_commitments, home_time_overrides,
// pulse_responses, home_time_fact_snapshots), +4 autoincrement
// PKs, +16 timestamp_ms (commitment home-by / anchor /
// effective-from / effective-to / voided / created / updated;
// override deadline / delivery / home-eta / created; pulse
// created / updated; snapshot computed / created / updated),
// +2 REAL (the snapshot's two miles windows); the kind /
// set-by / method / status / answers columns are plain
// integer/text.
// Migration 0136 (accounting sync + recruiting) adds +5 tables
// (accounting_connections, accounting_sync_records,
// recruiting_doors, driver_applications,
// driver_application_notes), +5 autoincrement PKs, +14
// timestamp_ms (connection token expiry / created / updated;
// sync-record last-synced / created / updated; door expiry /
// revoked / created / updated; application responded / created
// / updated; note created); the OAuth token / stamp / snapshot /
// stage columns are plain integer/text.
// Migration 0137 (video coaching + predictive maintenance +
// smart trailer) adds +6 tables (dashcam_connections,
// dashcam_events, exoneration_vault_entries, fault_reports,
// trailer_connections, trailer_readings), +6 autoincrement PKs,
// +14 timestamp_ms (connection created/updated; event occurred /
// reviewed / created / updated; vault removed / created; fault
// occurred / created; trailer connection created / updated;
// reading recorded / created), +5 REAL (fault odometer / engine
// hours; reading lat / lon / temp), +2 booleans (the simulated
// markers on dashcam events and fault reports); the secret /
// clip / evidence / code columns are plain text.
// Migration 0147 (Receipt Book) adds +1 table (receipt_book),
// +1 autoincrement PK, +2 timestamp_ms (receipt spent/created),
// +4 REAL (total + the meals split: food / non-food / food tax);
// the profile tax_lane column is plain text and rides the
// unchanged text rule.
// Migration 0148 (Fleet Board HOS clocks) adds no table: six
// columns on driver_fleet_status — +1 timestamp_ms
// (hos_published_at); the four hos_*_min clocks are plain integer
// and hos_duty_state plain text.
// Migration 0138 (Driver Calendar) adds +5 tables
// (fleet_calendar_settings, off_duty_requests,
// load_release_requests, load_reassignments,
// driver_load_handbacks), +5 autoincrement PKs, +15 timestamp_ms
// (settings created / updated; request start / end / decided /
// created / updated; release decided / created / updated;
// reassignment responded / created / updated; handback swept /
// created); the mode / type / status / note columns are plain
// integer/text. NO rate or money column exists on any of the
// five tables by design.
//
//   bun run host/pg/transform-schema.ts

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..", "..");
const SRC = path.join(ROOT, "server", "src", "schema-sqlite.ts");
const OUT = path.join(ROOT, "server", "src", "schema-pg.ts");

let src = readFileSync(SRC, "utf8");

function count(re: RegExp, s: string): number {
  return (s.match(re) ?? []).length;
}

function replaceAll(
  label: string,
  re: RegExp,
  to: string,
  expected: number,
): void {
  const found = count(re, src);
  if (found !== expected) {
    throw new Error(
      `[transform] ${label}: expected ${expected} occurrences, found ${found} — aborting`,
    );
  }
  src = src.replace(re, to);
  console.log(`[transform] ${label}: ${found}`);
}

// Header comment: swap the dialect line in the file's own doc comment.
src = src.replace(
  "// Drizzle schema for STONEMILES.",
  "// Drizzle schema for STONEMILES — POSTGRES dialect.\n" +
    "//\n" +
    "// GENERATED by host/pg/transform-schema.ts from schema-sqlite.ts.\n" +
    "// Do not hand-edit: edit the SQLite source (or the transform) and\n" +
    "// regenerate. Type mapping: integer booleans -> boolean, integer\n" +
    "// ms-epoch timestamps -> timestamptz (mode date), autoincrement PKs ->\n" +
    "// serial, REAL -> double precision (float8 fidelity), text -> text.",
);

// Import line.
replaceAll(
  "import line",
  /import \{ integer, primaryKey, real, sqliteTable, text, uniqueIndex \} from "drizzle-orm\/sqlite-core";/,
  'import {\n  boolean,\n  doublePrecision,\n  integer,\n  pgTable,\n  primaryKey,\n  serial,\n  text,\n  timestamp,\n  uniqueIndex,\n} from "drizzle-orm/pg-core";',
  1,
);

// Order matters: mode-ful integers first, then autoincrement PKs, then
// the table builder and REAL.
replaceAll(
  'integer mode "boolean" -> boolean',
  /integer\(("[a-z0-9_]+"), \{ mode: "boolean" \}\)/g,
  "boolean($1)",
  113,
);
replaceAll(
  'integer mode "timestamp_ms" -> timestamp(tz, date)',
  /integer\(("[a-z0-9_]+"), \{ mode: "timestamp_ms" \}\)/g,
  'timestamp($1, { withTimezone: true, mode: "date" })',
  442,
);
replaceAll(
  "autoincrement PK -> serial",
  /integer\(("[a-z0-9_]+")\)\.primaryKey\(\{ autoIncrement: true \}\)/g,
  "serial($1).primaryKey()",
  178,
);
replaceAll("sqliteTable -> pgTable", /\bsqliteTable\(/g, "pgTable(", 213);
replaceAll("real -> doublePrecision", /\breal\(/g, "doublePrecision(", 206);

// Leftovers: any of these means the source schema grew a shape this
// transform does not know. Fail, don't guess.
const leftovers: Array<[string, RegExp]> = [
  ["sqlite-core", /sqlite-core/],
  ["sqliteTable", /sqliteTable/],
  ["timestamp_ms", /timestamp_ms/],
  ["autoIncrement", /autoIncrement/],
  ['mode: "boolean"', /mode: "boolean"/],
];
for (const [label, re] of leftovers) {
  const n = count(re, src);
  if (n !== 0) {
    throw new Error(`[transform] leftover ${label}: ${n} — aborting, no file written`);
  }
}

writeFileSync(OUT, src);
console.log(`[transform] wrote ${OUT}`);
