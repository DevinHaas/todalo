ALTER TABLE "calendar_events" ADD COLUMN "read_only" text;--> statement-breakpoint
-- A full relisting fills read_only for events cached before this column existed.
UPDATE "synced_calendars" SET "sync_token" = NULL;
