-- Receipt Book (2026-12-08, x's build): the driver's own receipt
-- ledger for tax time — snap a receipt (or type it in), the app
-- splits the deductible part out (meals at the DOT 80% rate on the
-- food + its tax; fuel / supplies / other at 100%; personal stored
-- but never counted) and rolls the year's deductible total into the
-- Quarterly Tax card and one CSV export. Owner-operators and 1099
-- contract drivers only — W-2 employee drivers' expenses are not
-- theirs to deduct (gating in receiptBook.ts).
--
-- receipt_book is a SEPARATE table from expenses on purpose: the
-- expense tracker feeds cost-per-mile at full amount; a Receipt
-- Book row carries the tax split. The Quarterly Tax card adds the
-- piles, so a dollar belongs in exactly one of them.
-- profile.tax_lane is the driver's own declaration of how they are
-- paid for tax purposes ("1099" | "w2" | null) — the tell a fleet
-- seat alone can't give for a driver seated under a company.
CREATE TABLE `receipt_book` (
	`profile_id` integer,
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`spent_at` integer NOT NULL,
	`category` text NOT NULL,
	`vendor` text,
	`total` real NOT NULL,
	`food_amount` real,
	`non_food_amount` real,
	`food_tax_amount` real,
	`notes` text,
	`photo_blob_key` text,
	`photo_mime` text,
	`photo_sha256` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `profile` ADD COLUMN `tax_lane` text;
