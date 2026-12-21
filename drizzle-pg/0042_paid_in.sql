-- Paid In meters (2026-12-21). PG twin of drizzle/0149_paid_in.sql.
CREATE TABLE "paid_in_books" (
	"profile_id" integer,
	"id" serial PRIMARY KEY NOT NULL,
	"data" text DEFAULT '{"accounts":[]}' NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "driver_kind" text;
--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "paid_in_opt_in" boolean;
