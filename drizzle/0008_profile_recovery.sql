CREATE TABLE IF NOT EXISTS `office_profile_recovery` (
	`team` text NOT NULL,
	`fingerprint` text NOT NULL,
	`settings` text NOT NULL,
	`created` integer NOT NULL,
	PRIMARY KEY(`team`, `fingerprint`)
);
