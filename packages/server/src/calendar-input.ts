// Pure connected-calendar schemas, DTOs and the live-stream contract (zod only, client-safe).
import { z } from "zod";

/** A provider event as Today/Upcoming render it, opened through `htmlLink`; movable unless `readOnly`. */
export interface CalendarEventDto {
  id: string;
  title: string;
  /** ISO instants; all-day events span local midnights as Google stored them. */
  start: string;
  end: string;
  allDay: boolean;
  htmlLink: string | null;
  color: string;
  /** Why it can't be moved from Todalo: a read-only calendar, someone else's event, or a kind Google keeps fixed (birthdays). */
  readOnly?: EventReadOnly | null;
}
export type EventReadOnly = "calendar" | "organizer" | "type";

/**
 * PATCH /api/v1/calendar/events/:id — move an event (only that occurrence of a
 * recurring one). All-day: `start` is the day (yyyy-MM-dd). Timed: an ISO instant.
 * Without `end` the event keeps its length.
 */
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoInstant = z.string().max(40).refine(value => !Number.isNaN(Date.parse(value)) && value.includes("T"));
export const calendarEventMoveInput = z.union([
  z.object({ allDay: z.literal(true), start: isoDay, end: isoDay.optional() }).strict(),
  z.object({ allDay: z.literal(false), start: isoInstant, end: isoInstant.optional() }).strict(),
]).refine(input => !input.end || (input.allDay ? input.end > input.start : Date.parse(input.end) > Date.parse(input.start)), "end must be after start");
export type CalendarEventMoveInput = z.infer<typeof calendarEventMoveInput>;

const DAY_MS = 86_400_000;
/**
 * Where a move puts the event, in the DTO's terms (all-day days as UTC midnights).
 * Shared by the server's Google write and the client's optimistic move, so both agree.
 * Its length is kept: whole days for all-day, the exact span for timed; an all-day
 * event given a time lasts an hour, a timed one made all-day one day.
 */
export function movedEvent(event: Pick<CalendarEventDto, "start" | "end" | "allDay">, input: CalendarEventMoveInput): Pick<CalendarEventDto, "start" | "end" | "allDay"> {
  const length = Date.parse(event.end) - Date.parse(event.start);
  if (input.allDay) {
    const start = Date.parse(`${input.start}T00:00:00.000Z`);
    const end = input.end ? Date.parse(`${input.end}T00:00:00.000Z`) : start + (event.allDay ? Math.max(1, Math.round(length / DAY_MS)) * DAY_MS : DAY_MS);
    return { start: new Date(start).toISOString(), end: new Date(end).toISOString(), allDay: true };
  }
  const start = Date.parse(input.start);
  const end = input.end ? Date.parse(input.end) : start + (event.allDay ? 3_600_000 : length);
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString(), allDay: false };
}

/** One linked Google account on the settings screen. Never carries provider tokens. */
export interface CalendarAccountDto {
  id: string;
  /** The provider account id legacy showed as the account's label. */
  email: string;
  /** Calendar access was not granted (or the grant was revoked): offer relinking. */
  needsConsent: boolean;
  hasSyncError: boolean;
  showEvents: boolean;
  calendars: { id: string; summary: string; color: string; enabled: boolean }[];
}

/** PATCH /api/v1/calendar/accounts/:id — the account-level "Show events" switch. */
export const accountShowEventsInput = z.object({ showEvents: z.boolean() }).strict();

/** PATCH /api/v1/calendar/accounts/:id/calendars — one calendar's eye toggle (legacy setCalendarVisible). */
export const calendarVisibilityInput = z.object({
  googleCalendarId: z.string().min(1).max(1024),
  summary: z.string().max(1024),
  // Rendered as an inline colour, so only the hex form Google returns is accepted.
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  visible: z.boolean(),
}).strict();
export type CalendarVisibilityInput = z.infer<typeof calendarVisibilityInput>;

/**
 * Live stream contract, GET /api/v1/stream (text/event-stream).
 * - `event: ready` once per connection: the client refetches every live topic,
 *   since changes may have been missed while it was disconnected or suspended.
 * - `event: change` with `data: {"topic": LiveTopic}` after a server-side change. A task
 *   write's `sync` frame adds `"tasks": [TaskDto]` (what it wrote) or `"deleted": [id]`: the client
 *   applies them at once, then pulls the delta as for any `sync`.
 * - `event: nudge` with `data: NudgeDto` (nudges.ts), only on streams opened
 *   with `?timeZone=<IANA>`; that zone becomes the user's for nudges.
 * - `: heartbeat` comments keep idle proxies from closing the connection.
 * Clients ignore topics they do not know, so the server can add topics first.
 */
/** `sync`: entities changed; the client pulls GET /api/v1/sync (sync-delta.ts) from its cursor. */
export const liveTopics = ["calendar", "sync"] as const;
export type LiveTopic = (typeof liveTopics)[number];
export const liveChange = z.object({ topic: z.string() });
