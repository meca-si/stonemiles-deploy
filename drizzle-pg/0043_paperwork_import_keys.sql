-- Admin paperwork import keys (2026-12-27): hash-only token store
-- for importPaperworkAdmin. PG twin of drizzle/0150.
CREATE TABLE IF NOT EXISTS "paperwork_import_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"label" text,
	"created_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
