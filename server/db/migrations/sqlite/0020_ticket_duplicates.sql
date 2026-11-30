CREATE TABLE `ticket_duplicates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ticket_id` integer NOT NULL,
	`duplicate_of_id` integer NOT NULL,
	`source` text NOT NULL,
	`state` text NOT NULL,
	`confidence` real,
	`added_follow` integer DEFAULT false NOT NULL,
	`decided_by_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`duplicate_of_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`decided_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ticket_duplicates_pair` ON `ticket_duplicates` (`ticket_id`,`duplicate_of_id`);--> statement-breakpoint
CREATE INDEX `ticket_duplicates_of_idx` ON `ticket_duplicates` (`duplicate_of_id`);