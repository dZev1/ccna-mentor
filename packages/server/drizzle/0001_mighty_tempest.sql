CREATE TABLE `attempt_items` (
	`id` text PRIMARY KEY NOT NULL,
	`attempt_id` text NOT NULL,
	`item_index` integer NOT NULL,
	`source` text NOT NULL,
	`question_id` text NOT NULL,
	`type` text NOT NULL,
	`stem` text NOT NULL,
	`options` text NOT NULL,
	`correct` text NOT NULL,
	`explanation` text NOT NULL,
	`difficulty` integer NOT NULL,
	`domain_id` text NOT NULL,
	`topic_id` text NOT NULL,
	`tags` text NOT NULL,
	`chosen` text,
	`correct_flag` integer,
	`time_ms` integer,
	`flagged` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`attempt_id`) REFERENCES `attempts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`seed` text NOT NULL,
	`count` integer NOT NULL,
	`cutoff` integer NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`duration_ms` integer,
	`raw_score` real,
	`scaled_score` integer,
	`passed` integer,
	`breakdown` text
);
