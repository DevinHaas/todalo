import { Elysia } from "elysia";
import {
  accountShowEventsInput, calendarEventMoveInput, calendarVisibilityInput,
  type CalendarAccountDto, type CalendarEventDto, type CalendarEventMoveInput, type CalendarVisibilityInput, type LiveTopic,
} from "@todalo/server/calendar-input";
import type { NudgeDto } from "@todalo/server/nudges";
import type { LiveChange } from "@todalo/server/live";
import { writeUser } from "./project-routes";
import { zoneOrUtc } from "./season-routes";

/** A cached provider event row as packages/server reads it (dates as Date). */
export interface CalendarEventRecord { id: string; title: string; start: Date; end: Date; allDay: boolean; htmlLink: string | null; color: string; readOnly?: string | null }

export interface CalendarStore {
  /** Resolves the session user from cookies (browser) or bearer token (native). */
  verify(headers: Headers): Promise<string | null>;
  /** Browser origins allowed to write with an ambient cookie session (CSRF). */
  allowedOrigins: ReadonlySet<string>;
  events(userId: string): Promise<CalendarEventRecord[]>;
  /** Moves an event in Google; null for a missing or foreign one, "read_only" when Todalo may not move it. */
  moveEvent(userId: string, eventId: string, input: CalendarEventMoveInput): Promise<unknown>;
  accounts(userId: string): Promise<CalendarAccountDto[]>;
  /** Each write is false for a missing or foreign account (404). */
  setShowEvents(userId: string, accountId: string, show: boolean): Promise<boolean>;
  setVisible(userId: string, accountId: string, input: CalendarVisibilityInput): Promise<boolean>;
  resync(userId: string, accountId: string): Promise<boolean>;
  /** `session` holds only the caller's auth header(s), for Better Auth's unlink. */
  disconnect(userId: string, accountId: string, session: Headers): Promise<boolean>;
  /** Google push callback; returns the calendar owner to notify. */
  webhook(headers: Headers): Promise<{ status: 200 | 404; userId?: string }>;
  subscribe(userId: string, listener: (change: LiveChange) => void): () => void;
  publish(userId: string, topic: LiveTopic): void;
  /** Nudges, only for streams opened with ?timeZone= (released builds open it without and never see the event). */
  subscribeNudges?(userId: string, listener: (nudge: NudgeDto) => void): () => void;
  /** A stream opened with ?timeZone=: the user's zone for nudges (UTC when not a zone). */
  nudgeStream?(userId: string, timeZone: string): void;
  heartbeatMs?: number;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;
const INVALID = { code: "INVALID_INPUT", message: "Check your entry and try again." } as const;
const NOT_FOUND = { code: "NOT_FOUND", message: "This calendar account does not exist or you do not have access to it." } as const;
const READ_ONLY = { code: "EVENT_READ_ONLY", message: "You can't move this event from Todalo." } as const;
const EVENT_NOT_FOUND = { code: "NOT_FOUND", message: "This event no longer exists. It may have been deleted in Google Calendar." } as const;
const SAVE_FAILED = { code: "SAVE_FAILED", message: "Your changes could not be saved. Try again." } as const;

export const toCalendarEventDto = (event: CalendarEventRecord): CalendarEventDto => ({
  id: event.id, title: event.title, start: event.start.toISOString(), end: event.end.toISOString(),
  allDay: event.allDay, htmlLink: event.htmlLink, color: event.color,
  // Only when set: a movable event's DTO is unchanged for older clients.
  ...(event.readOnly && { readOnly: (["calendar", "organizer", "type"] as const).find(reason => reason === event.readOnly) ?? "calendar" }),
});

/** Only the header that authenticated the request: bearer wins and cookies are then ignored. */
const sessionHeaders = (request: Request) => {
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) return new Headers({ authorization });
  const cookie = request.headers.get("cookie");
  return new Headers(cookie ? { cookie } : {});
};

const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** Connected calendars (ticket 20), the Google webhook and the live stream. */
export function createCalendarRoutes(store: CalendarStore) {
  const heartbeatMs = store.heartbeatMs ?? 25_000;
  // Provider failures (revoked grant, Google down) are a failed save, not a crash.
  // Success also tells the user's other devices (legacy only refreshed the acting browser).
  async function write(userId: string, run: () => Promise<boolean>) {
    let found: boolean;
    try { found = await run(); } catch { return new Response(JSON.stringify(SAVE_FAILED), { status: 502, headers: json }); }
    if (!found) return new Response(JSON.stringify(NOT_FOUND), { status: 404, headers: json });
    store.publish(userId, "calendar");
    return { ok: true as const };
  }

  const api = new Elysia({ prefix: "/api/v1" })
    .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .onError(({ code, status }) => code === "PARSE" ? status(400, INVALID) : undefined)
    .get("/calendar/events", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      return { events: (await store.events(userId)).map(toCalendarEventDto) };
    })
    .patch("/calendar/events/:id", async ({ request, params, body, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = calendarEventMoveInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      let moved: unknown;
      try { moved = await store.moveEvent(userId, params.id, input.data); } catch { return status(502, SAVE_FAILED); }
      if (moved === null) return status(404, EVENT_NOT_FOUND);
      if (moved === "read_only") return status(409, READ_ONLY);
      store.publish(userId, "calendar");
      return { ok: true as const };
    })
    .get("/calendar/accounts", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      // Explicit fields: whatever the store returns, no token or row metadata leaves.
      return { accounts: (await store.accounts(userId)).map(({ id, email, needsConsent, hasSyncError, showEvents, calendars }) => ({
        id, email, needsConsent, hasSyncError, showEvents,
        calendars: calendars.map(({ id, summary, color, enabled }) => ({ id, summary, color, enabled })),
      })) satisfies CalendarAccountDto[] };
    })
    .patch("/calendar/accounts/:id", async ({ request, params, body, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = accountShowEventsInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      return write(userId, () => store.setShowEvents(userId, params.id, input.data.showEvents));
    })
    .patch("/calendar/accounts/:id/calendars", async ({ request, params, body, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = calendarVisibilityInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      return write(userId, () => store.setVisible(userId, params.id, input.data));
    })
    .post("/calendar/accounts/:id/resync", async ({ request, params, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      return write(userId, () => store.resync(userId, params.id));
    })
    .delete("/calendar/accounts/:id", async ({ request, params, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      return write(userId, () => store.disconnect(userId, params.id, sessionHeaders(request)));
    })
    // Live stream (contract in packages/server/src/calendar-input.ts). A GET read:
    // cookies (browser, same origin) or the bearer Rust attaches (native). No
    // CORS headers are sent, so another site cannot read a cookie stream.
    .get("/stream", async ({ request, server, status }) => {
      const userId = await store.verify(sessionHeaders(request));
      if (!userId) return status(401, UNAUTHENTICATED);
      server?.timeout(request, 0); // Bun's 10 s idle timeout would cut the stream between heartbeats.
      const zone = new URL(request.url).searchParams.get("timeZone");
      const encoder = new TextEncoder();
      let stop = () => {};
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const send = (text: string) => { try { controller.enqueue(encoder.encode(text)); } catch { stop(); } };
          const unsubscribe = store.subscribe(userId, (change) => send(frame("change", change)));
          const unsubscribeNudges = zone !== null && store.subscribeNudges ? store.subscribeNudges(userId, (nudge) => send(frame("nudge", nudge))) : () => {};
          const heartbeat = setInterval(() => send(": heartbeat\n\n"), heartbeatMs);
          // Abort, cancel and a failed enqueue may each call it: once is enough.
          stop = () => { stop = () => {}; clearInterval(heartbeat); unsubscribe(); unsubscribeNudges(); };
          // Elysia re-wraps streamed bodies, so a client disconnect may never reach
          // cancel(); the request's abort signal always fires (Bun) and cleans up.
          request.signal.addEventListener("abort", () => { stop(); try { controller.close(); } catch { /* already closed */ } });
          send(frame("ready", {}));
        },
        cancel() { stop(); },
      });
      if (zone !== null) store.nudgeStream?.(userId, zoneOrUtc(zone));
      return new Response(stream, {
        headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
      });
    });

  // Google's callback keeps the legacy path, so channels registered by the Next
  // app stay valid once GOOGLE_WEBHOOK_BASE_URL routes this path to the API.
  return new Elysia().use(api).post("/api/calendar/webhook", async ({ request }) => {
    const outcome = await store.webhook(request.headers);
    // Event edits may have moved tasks too (two-way sync): devices also pull the delta.
    if (outcome.userId) { store.publish(outcome.userId, "calendar"); store.publish(outcome.userId, "sync"); }
    return new Response(null, { status: outcome.status });
  });
}

const json = { "content-type": "application/json", "cache-control": "no-store" };
