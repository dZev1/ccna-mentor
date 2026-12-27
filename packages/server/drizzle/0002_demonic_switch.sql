CREATE TABLE `review_log` (
	`id` text PRIMARY KEY NOT NULL,
	`card_id` text NOT NULL,
	`ts` text NOT NULL,
	`grade` integer NOT NULL,
	`duration_ms` integer NOT NULL,
	`mode` text DEFAULT 'review' NOT NULL,
	`state` integer NOT NULL,
	`scheduled_days` integer NOT NULL,
	`stability` real NOT NULL,
	`difficulty` real NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `srs_cards` (
	`card_id` text PRIMARY KEY NOT NULL,
	`fsrs_state` text NOT NULL,
	`due` text NOT NULL,
	`stability` real NOT NULL,
	`difficulty` real NOT NULL,
	`reps` integer NOT NULL,
	`lapses` integer NOT NULL,
	`source` text DEFAULT 'fsrs-6' NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE cascade
);
