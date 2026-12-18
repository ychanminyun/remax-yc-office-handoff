CREATE TABLE `office_notion_upload_calendar` (
	`id` integer PRIMARY KEY NOT NULL,
	`entries` text DEFAULT '[]' NOT NULL,
	`synced_at` integer,
	`issue` text DEFAULT '' NOT NULL,
	`lease_until` integer DEFAULT 0 NOT NULL
);
