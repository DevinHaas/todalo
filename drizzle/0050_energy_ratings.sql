CREATE TYPE "public"."energy_rating" AS ENUM('energizing', 'draining');--> statement-breakpoint
CREATE TABLE "energy_ratings" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"task_id" text,
	"event_id" text,
	"occurrence" timestamp NOT NULL,
	"rating" "energy_rating" NOT NULL,
	"rated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "energy_ratings" ADD CONSTRAINT "energy_ratings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "energy_ratings" ADD CONSTRAINT "energy_ratings_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "energy_ratings" ADD CONSTRAINT "energy_ratings_event_id_calendar_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."calendar_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "energy_ratings_task_occurrence_idx" ON "energy_ratings" USING btree ("task_id","occurrence");--> statement-breakpoint
CREATE UNIQUE INDEX "energy_ratings_event_occurrence_idx" ON "energy_ratings" USING btree ("event_id","occurrence");--> statement-breakpoint
CREATE INDEX "energy_ratings_user_occurrence_idx" ON "energy_ratings" USING btree ("user_id","occurrence");