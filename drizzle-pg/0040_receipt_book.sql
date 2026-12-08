-- Receipt Book (2026-12-08). PG twin of drizzle/0147_receipt_book.sql
-- — see that file's header. receipt_book: the driver's own receipt
-- ledger for tax time (meals split food / not-food / food tax;
-- deductible figured in receiptBook.ts), plus profile.tax_lane, the
-- driver's own "1099" | "w2" declaration that gates the book for
-- drivers seated under a company's fleet.
CREATE TABLE "receipt_book" (
	"profile_id" integer,
	"id" serial PRIMARY KEY NOT NULL,
	"spent_at" timestamp with time zone NOT NULL,
	"category" text NOT NULL,
	"vendor" text,
	"total" double precision NOT NULL,
	"food_amount" double precision,
	"non_food_amount" double precision,
	"food_tax_amount" double precision,
	"notes" text,
	"photo_blob_key" text,
	"photo_mime" text,
	"photo_sha256" text,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "tax_lane" text;
