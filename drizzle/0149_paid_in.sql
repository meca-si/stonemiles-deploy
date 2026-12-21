-- Paid In meters (2026-12-21, x's build): payoff accounts for
-- owner-operators AND company lease drivers — escrow/maintenance,
-- registration, truck/trailer payments, any payment with a payoff
-- day. One JSON book per driver (accounts + dated lines; math in
-- paidIn.ts). Manual lines are the source; nothing auto-reads a
-- settlement statement into the meters.
CREATE TABLE `paid_in_books` (
	`profile_id` integer,
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`data` text DEFAULT '{"accounts":[]}' NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `profile` ADD COLUMN `driver_kind` text;
--> statement-breakpoint
ALTER TABLE `profile` ADD COLUMN `paid_in_opt_in` integer;
