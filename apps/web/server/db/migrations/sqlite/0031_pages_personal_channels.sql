CREATE TABLE `channel_link_codes` (
	`code_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`channel_id` integer,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `channel_link_codes_user_idx` ON `channel_link_codes` (`user_id`);--> statement-breakpoint
CREATE INDEX `channel_link_codes_expires_idx` ON `channel_link_codes` (`expires_at`);--> statement-breakpoint
CREATE TABLE `inbound_deliveries` (
	`provider` text NOT NULL,
	`id` text NOT NULL,
	`received_at` integer NOT NULL,
	PRIMARY KEY(`provider`, `id`)
);
--> statement-breakpoint
CREATE INDEX `inbound_deliveries_received_idx` ON `inbound_deliveries` (`received_at`);--> statement-breakpoint
CREATE TABLE `monitor_followers` (
	`monitor_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`monitor_id`, `user_id`),
	FOREIGN KEY (`monitor_id`) REFERENCES `monitors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `monitor_followers_user_idx` ON `monitor_followers` (`user_id`);--> statement-breakpoint
CREATE TABLE `page_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`page_id` text NOT NULL,
	`user_id` text NOT NULL,
	`channel` text NOT NULL,
	`user_channel_id` integer,
	`kind` text NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer,
	`provider_message_key` text,
	`error` text,
	`created_at` integer NOT NULL,
	`sent_at` integer,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_channel_id`) REFERENCES `user_channels`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `page_deliveries_due_idx` ON `page_deliveries` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `page_deliveries_page_idx` ON `page_deliveries` (`page_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `page_deliveries_user_idx` ON `page_deliveries` (`user_id`,`channel`,`created_at`);--> statement-breakpoint
CREATE TABLE `page_link_uses` (
	`key` text PRIMARY KEY NOT NULL,
	`used_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `page_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`page_id` text NOT NULL,
	`type` text NOT NULL,
	`actor_id` text,
	`actor_name` text,
	`via` text,
	`note` text,
	`at` integer NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `page_log_page_idx` ON `page_log` (`page_id`,`at`);--> statement-breakpoint
CREATE TABLE `pages` (
	`id` text PRIMARY KEY NOT NULL,
	`dedupe_key` text NOT NULL,
	`source` text NOT NULL,
	`subject_type` text NOT NULL,
	`subject_id` text NOT NULL,
	`severity` text NOT NULL,
	`state` text NOT NULL,
	`decision` text NOT NULL,
	`reason` text,
	`step` integer DEFAULT 1 NOT NULL,
	`next_escalation_at` integer,
	`next_reminder_at` integer,
	`reminders` integer DEFAULT 0 NOT NULL,
	`opened_by_id` text,
	`acknowledged_by_id` text,
	`acknowledged_at` integer,
	`acknowledged_via` text,
	`resolved_by_id` text,
	`resolved_at` integer,
	`resolved_via` text,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	FOREIGN KEY (`opened_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`acknowledged_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`resolved_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pages_open_dedupe_idx` ON `pages` (`dedupe_key`) WHERE "pages"."state" <> 'resolved';--> statement-breakpoint
CREATE INDEX `pages_subject_idx` ON `pages` (`subject_type`,`subject_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `pages_state_idx` ON `pages` (`state`,`created_at`);--> statement-breakpoint
CREATE TABLE `paging_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`tickets` text NOT NULL,
	`ticket_scope` text NOT NULL,
	`monitors` text NOT NULL,
	`quiet_start` text,
	`quiet_end` text,
	`time_zone` text,
	`quiet_critical` integer DEFAULT true NOT NULL,
	`on_call` integer DEFAULT false NOT NULL,
	`content_level` text DEFAULT 'minimal' NOT NULL,
	`browser_push` text DEFAULT 'urgent' NOT NULL,
	`app_push` text DEFAULT 'urgent' NOT NULL,
	`updated_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `user_channels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`external_user_id` text,
	`external_chat_id` text,
	`display_name` text NOT NULL,
	`config` text,
	`severities` text DEFAULT 'urgent' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`state` text DEFAULT 'connected' NOT NULL,
	`last_sent_at` integer,
	`last_error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_channels_user_idx` ON `user_channels` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_channels_external_idx` ON `user_channels` (`provider`,`external_user_id`);--> statement-breakpoint
ALTER TABLE `monitors` ADD `severity` text DEFAULT 'critical' NOT NULL;