-- Fleet Board HOS clocks (2026-12-10). PG twin of
-- drizzle/0148_fleet_board_hos.sql — see that file's header. Six
-- nullable columns on driver_fleet_status: the four HOS clocks in
-- whole minutes, the duty state, and the reading's stamp.
ALTER TABLE "driver_fleet_status" ADD COLUMN "hos_drive_min" integer;
--> statement-breakpoint
ALTER TABLE "driver_fleet_status" ADD COLUMN "hos_window_min" integer;
--> statement-breakpoint
ALTER TABLE "driver_fleet_status" ADD COLUMN "hos_break_min" integer;
--> statement-breakpoint
ALTER TABLE "driver_fleet_status" ADD COLUMN "hos_cycle_min" integer;
--> statement-breakpoint
ALTER TABLE "driver_fleet_status" ADD COLUMN "hos_duty_state" text;
--> statement-breakpoint
ALTER TABLE "driver_fleet_status" ADD COLUMN "hos_published_at" timestamp with time zone;
