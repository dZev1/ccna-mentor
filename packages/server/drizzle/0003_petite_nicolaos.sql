CREATE TABLE `lab_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`status` text NOT NULL,
	`started_at` text NOT NULL,
	`updated_at` text NOT NULL
);
