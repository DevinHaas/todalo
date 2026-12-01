CREATE TABLE "nudge_log" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"day" date NOT NULL,
	"sent_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ritual_settings" ADD COLUMN "nudge_status_drop" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ritual_settings" ADD COLUMN "nudge_missed_task" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ritual_settings" ADD COLUMN "nudge_missed_check_in" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ritual_settings" ADD COLUMN "quiet_start" text DEFAULT '22:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "ritual_settings" ADD COLUMN "quiet_end" text DEFAULT '07:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "nudge_log" ADD CONSTRAINT "nudge_log_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "nudge_log_user_key_idx" ON "nudge_log" USING btree ("user_id","key");--> statement-breakpoint
CREATE INDEX "nudge_log_user_day_idx" ON "nudge_log" USING btree ("user_id","day");