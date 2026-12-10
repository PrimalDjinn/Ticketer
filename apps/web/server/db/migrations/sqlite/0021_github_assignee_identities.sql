CREATE TABLE `github_assignee_identities` (
	`user_id` text NOT NULL,
	`api_url` text NOT NULL,
	`account_id` integer NOT NULL,
	`login` text NOT NULL,
	PRIMARY KEY(`user_id`, `api_url`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `github_assignee_account_idx` ON `github_assignee_identities` (`api_url`,`account_id`);