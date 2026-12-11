CREATE TABLE `workspace_exports` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`via` text NOT NULL,
	`requested_by_id` text,
	`pathname` text NOT NULL,
	`size` integer,
	`progress` text NOT NULL,
	`state` text,
	`error` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`lease_id` text,
	`lease_until` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`expires_at` integer,
	FOREIGN KEY (`requested_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `workspace_exports_status_idx` ON `workspace_exports` (`status`,`created_at`);