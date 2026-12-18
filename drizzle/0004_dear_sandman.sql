CREATE TABLE `office_asset_gc` (
	`object_key` text PRIMARY KEY NOT NULL,
	`purge_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `office_asset_gc_expiry` ON `office_asset_gc` (`purge_at`);--> statement-breakpoint
CREATE TABLE `office_shared_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`url` text NOT NULL,
	`note` text NOT NULL,
	`team` text NOT NULL,
	`filename` text NOT NULL,
	`size` integer NOT NULL,
	`media_type` text NOT NULL,
	`object_key` text NOT NULL,
	`version` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	`purge_at` integer
);
--> statement-breakpoint
CREATE INDEX `office_shared_assets_expiry` ON `office_shared_assets` (`purge_at`);--> statement-breakpoint
CREATE INDEX `office_shared_assets_recency` ON `office_shared_assets` (`deleted_at`,`updated_at`);