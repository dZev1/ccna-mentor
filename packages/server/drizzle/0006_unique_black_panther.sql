CREATE INDEX `attempt_items_attempt_id_idx` ON `attempt_items` (`attempt_id`);--> statement-breakpoint
CREATE INDEX `attempts_started_at_idx` ON `attempts` (`started_at`);--> statement-breakpoint
CREATE INDEX `attempts_finished_at_idx` ON `attempts` (`finished_at`);--> statement-breakpoint
CREATE INDEX `cards_topic_id_idx` ON `cards` (`topic_id`);--> statement-breakpoint
CREATE INDEX `lab_sessions_lab_id_idx` ON `lab_sessions` (`lab_id`);--> statement-breakpoint
CREATE INDEX `questions_topic_id_idx` ON `questions` (`topic_id`);--> statement-breakpoint
CREATE INDEX `review_log_card_id_idx` ON `review_log` (`card_id`);--> statement-breakpoint
CREATE INDEX `srs_cards_due_idx` ON `srs_cards` (`due`);--> statement-breakpoint
CREATE INDEX `topics_domain_id_idx` ON `topics` (`domain_id`);