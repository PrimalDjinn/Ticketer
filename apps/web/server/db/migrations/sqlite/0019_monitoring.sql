CREATE TABLE `alert_channels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`config` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`last_sent_at` integer,
	`last_error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `monitor_checks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`monitor_id` integer NOT NULL,
	`at` integer NOT NULL,
	`ok` integer NOT NULL,
	`status` integer,
	`ms` integer,
	`error` text,
	FOREIGN KEY (`monitor_id`) REFERENCES `monitors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `monitor_checks_monitor_at_idx` ON `monitor_checks` (`monitor_id`,`at`);--> statement-breakpoint
CREATE INDEX `monitor_checks_at_idx` ON `monitor_checks` (`at`);--> statement-breakpoint
CREATE TABLE `monitor_daily` (
	`monitor_id` integer NOT NULL,
	`bucket` integer NOT NULL,
	`checks` integer NOT NULL,
	`failures` integer NOT NULL,
	`total_ms` integer NOT NULL,
	`max_ms` integer NOT NULL,
	PRIMARY KEY(`monitor_id`, `bucket`),
	FOREIGN KEY (`monitor_id`) REFERENCES `monitors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `monitor_hourly` (
	`monitor_id` integer NOT NULL,
	`bucket` integer NOT NULL,
	`checks` integer NOT NULL,
	`failures` integer NOT NULL,
	`total_ms` integer NOT NULL,
	`max_ms` integer NOT NULL,
	PRIMARY KEY(`monitor_id`, `bucket`),
	FOREIGN KEY (`monitor_id`) REFERENCES `monitors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `monitor_outages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`monitor_id` integer NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`error` text,
	FOREIGN KEY (`monitor_id`) REFERENCES `monitors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `monitor_outages_monitor_idx` ON `monitor_outages` (`monitor_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `monitors` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`public_name` text,
	`group` text,
	`type` text DEFAULT 'http' NOT NULL,
	`url` text NOT NULL,
	`method` text DEFAULT 'GET' NOT NULL,
	`headers` text,
	`status_min` integer DEFAULT 200 NOT NULL,
	`status_max` integer DEFAULT 399 NOT NULL,
	`keyword` text,
	`keyword_absent` integer DEFAULT false NOT NULL,
	`timeout_ms` integer DEFAULT 10000 NOT NULL,
	`interval_sec` integer DEFAULT 60 NOT NULL,
	`confirm_after` integer DEFAULT 2 NOT NULL,
	`degraded_ms` integer,
	`public` integer DEFAULT false NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`channel_ids` text DEFAULT '[]' NOT NULL,
	`remind_minutes` integer,
	`position` integer DEFAULT 0 NOT NULL,
	`state` text DEFAULT 'pending' NOT NULL,
	`state_since` integer,
	`fail_streak` integer DEFAULT 0 NOT NULL,
	`last_check_at` integer,
	`next_check_at` integer,
	`last_ms` integer,
	`last_error` text,
	`last_alert_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
