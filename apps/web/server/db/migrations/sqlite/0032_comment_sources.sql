ALTER TABLE `comments` ADD `source_task_comment_id` integer REFERENCES task_comments(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `task_comments` ADD `source_comment_id` integer REFERENCES comments(id) ON DELETE set null;
