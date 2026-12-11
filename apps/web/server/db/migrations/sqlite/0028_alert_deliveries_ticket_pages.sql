CREATE TABLE `alert_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`channel_id` integer NOT NULL,
	`kind` text NOT NULL,
	`subject` text NOT NULL,
	`alert` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 5 NOT NULL,
	`next_attempt_at` integer,
	`last_error` text,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	FOREIGN KEY (`channel_id`) REFERENCES `alert_channels`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `alert_deliveries_due_idx` ON `alert_deliveries` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `alert_deliveries_channel_idx` ON `alert_deliveries` (`channel_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `alert_deliveries_subject_idx` ON `alert_deliveries` (`subject`,`status`);--> statement-breakpoint
CREATE TABLE `ticket_pages` (
	`ticket_id` integer NOT NULL,
	`urgency` text NOT NULL,
	`source` text NOT NULL,
	`requester` text,
	`outcome` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`ticket_id`, `urgency`),
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ticket_pages_requester_idx` ON `ticket_pages` (`requester`,`created_at`);--> statement-breakpoint
CREATE INDEX `ticket_pages_source_idx` ON `ticket_pages` (`source`,`created_at`);--> statement-breakpoint
ALTER TABLE `alert_channels` ADD `tickets` text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE `alert_channels` ADD `content_level` text DEFAULT 'minimal' NOT NULL;