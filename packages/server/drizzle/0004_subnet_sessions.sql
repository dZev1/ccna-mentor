CREATE TABLE `subnet_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`ts` text NOT NULL,
	`type` text NOT NULL,
	`difficulty` integer NOT NULL,
	`seed` text NOT NULL,
	`score` integer NOT NULL,
	`duration_ms` integer NOT NULL
);
