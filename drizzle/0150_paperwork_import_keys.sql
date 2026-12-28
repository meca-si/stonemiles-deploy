-- Admin paperwork import keys (2026-12-27): hash-only token store
-- for importPaperworkAdmin.
CREATE TABLE IF NOT EXISTS "paperwork_import_keys" (
	"id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	"token_hash" text NOT NULL,
	"label" text,
	"created_at" integer NOT NULL,
	"revoked_at" integer
);
