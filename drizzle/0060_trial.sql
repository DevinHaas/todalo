ALTER TABLE "user_settings" ADD COLUMN "trial_ends_at" timestamp;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "trial_offer_at" timestamp;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "trial_reminders" smallint DEFAULT 0 NOT NULL;