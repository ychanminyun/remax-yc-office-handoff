CREATE TABLE `office_notion_calendar_oauth` (
	`id` integer PRIMARY KEY NOT NULL,
	`config` text NOT NULL,
	`grant` text DEFAULT '' NOT NULL,
	`state_hash` text DEFAULT '' NOT NULL,
	`session_hash` text DEFAULT '' NOT NULL,
	`state_expiry` integer DEFAULT 0 NOT NULL
);
