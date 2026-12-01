CREATE TABLE "nudge_schedule" (
	"user_id" text PRIMARY KEY NOT NULL,
	"time_zone" text NOT NULL,
	"next_at" timestamp with time zone,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "nudge_schedule" ADD CONSTRAINT "nudge_schedule_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nudge_schedule_next_at_idx" ON "nudge_schedule" USING btree ("next_at");