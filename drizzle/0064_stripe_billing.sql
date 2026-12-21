ALTER TABLE "user_settings" ADD COLUMN "stripe_customer_id" text;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "stripe_subscription_id" text;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_stripe_customer_id_unique" UNIQUE("stripe_customer_id");