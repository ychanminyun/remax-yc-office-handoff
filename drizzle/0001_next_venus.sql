CREATE TABLE IF NOT EXISTS `office_agent_profiles` (
	`team` text NOT NULL,
	`agent` text NOT NULL,
	`profile` text NOT NULL,
	`version` integer NOT NULL,
	PRIMARY KEY(`team`, `agent`)
);
