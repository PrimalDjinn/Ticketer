CREATE TABLE `apps` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`homepage_url` text,
	`icon_url` text,
	`manifest_url` text,
	`manifest` text NOT NULL,
	`scopes` text NOT NULL,
	`pending_scopes` text,
	`bot_user_id` text,
	`interactions_url` text,
	`signing_secret` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`installed_by_id` text,
	`manifest_checked_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`bot_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`installed_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `apps_manifest_url_unique` ON `apps` (`manifest_url`);--> statement-breakpoint
CREATE TABLE `external_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`subject_type` text NOT NULL,
	`subject_id` integer NOT NULL,
	`url` text NOT NULL,
	`title` text NOT NULL,
	`subtitle` text,
	`status` text,
	`icon_url` text,
	`app_id` text,
	`created_by_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `external_links_subject_url_idx` ON `external_links` (`subject_type`,`subject_id`,`url`);--> statement-breakpoint
CREATE TABLE `oauth_clients` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`redirect_uris` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `oauth_codes` (
	`code_hash` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`redirect_uri` text NOT NULL,
	`code_challenge` text NOT NULL,
	`scopes` text NOT NULL,
	`user_id` text NOT NULL,
	`app_id` text,
	`resource` text,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `api_tokens` ADD `kind` text DEFAULT 'personal' NOT NULL;--> statement-breakpoint
ALTER TABLE `api_tokens` ADD `client_id` text;--> statement-breakpoint
ALTER TABLE `api_tokens` ADD `app_id` text;--> statement-breakpoint
ALTER TABLE `api_tokens` ADD `refresh_hash` text;--> statement-breakpoint
ALTER TABLE `api_tokens` ADD `refresh_expires_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `api_tokens_refresh_hash_unique` ON `api_tokens` (`refresh_hash`);--> statement-breakpoint
ALTER TABLE `users` ADD `bot_app_id` text;--> statement-breakpoint
ALTER TABLE `webhooks` ADD `app_id` text;