-- Fleet Board HOS clocks (2026-12-10, x's build): dispatch sees
-- each driver's Drive / Shift / Break / Cycle time remaining and
-- duty status on the Fleet Board truck card. The clocks ride the
-- existing driver_fleet_status snapshot the driver's app already
-- publishes — same pipe, same owner+dispatch gate, still no money
-- field. Whole minutes; nulls when the app had no duty data (never
-- fake zeros); hos_published_at stamps the reading so a stale one
-- prints its age, same rule as the position.
ALTER TABLE `driver_fleet_status` ADD COLUMN `hos_drive_min` integer;
--> statement-breakpoint
ALTER TABLE `driver_fleet_status` ADD COLUMN `hos_window_min` integer;
--> statement-breakpoint
ALTER TABLE `driver_fleet_status` ADD COLUMN `hos_break_min` integer;
--> statement-breakpoint
ALTER TABLE `driver_fleet_status` ADD COLUMN `hos_cycle_min` integer;
--> statement-breakpoint
ALTER TABLE `driver_fleet_status` ADD COLUMN `hos_duty_state` text;
--> statement-breakpoint
ALTER TABLE `driver_fleet_status` ADD COLUMN `hos_published_at` integer;
