CREATE TABLE `office_entry` (
	`team` text PRIMARY KEY NOT NULL,
	`allowed` integer DEFAULT 1 NOT NULL,
	`revision` text NOT NULL,
	CONSTRAINT "hq_always_allowed" CHECK("office_entry"."team" <> 'hq' OR "office_entry"."allowed" = 1)
);
--> statement-breakpoint
CREATE TABLE `office_people` (
	`team` text PRIMARY KEY NOT NULL,
	`names` text NOT NULL,
	`revision` text NOT NULL
);
