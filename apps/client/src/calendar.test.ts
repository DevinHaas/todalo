import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { QueryClient } from "@tanstack/react-query";
import {
  browserCalendarTransport, browserLiveTransport, calendarKeys, calendarMutations, dropMove, eventDayKey, eventFields, pickedMove, nativeLiveTransport, parseAccounts, parseEvents, reopenLive, startLiveUpdates,
  type CalendarAccountDto, type CalendarEventDto, type CalendarTransport, type LiveListener,
} from "./calendar";
import { CalendarSettings, EventMoveProvider, EventRow, type CalendarActions } from "./calendar-views";
import { CalendarView, TodaySchedule, UpcomingList, type ScheduleSlots } from "./schedule-views";
import { TodayView } from "./views";
import { AccountTransportError } from "./errors";

// The native live stream's channel and invoke, driven by hand.
const native = vi.hoisted(() => ({ invoke: vi.fn(async () => undefined), channel: null as null | { onmessage(message: unknown): void } }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...await original<typeof import("@tauri-apps/api/core")>(),
  invoke: native.invoke,
  Channel: class { onmessage = (_: unknown) => {}; constructor() { native.channel = this; } },
}));

const originalZone = process.env.TZ;
afterEach(() => { process.env.TZ = originalZone; vi.useRealTimers(); });

const event = (title: string, start: string, end: string, extra: Partial<CalendarEventDto> = {}): CalendarEventDto => ({
  id: title, title, start, end, allDay: false, htmlLink: `https://www.google.com/calendar/event?eid=${title}`, color: "#ff0000", ...extra,
});

describe("calendar DTOs", () => {
  it("keeps only allow-listed fields and refuses unsafe colours and links", () => {
    const [parsed] = parseEvents({ events: [{ id: "e1", title: "Standup", start: "2026-10-15T09:00:00.000Z", end: "2026-10-15T09:15:00.000Z", allDay: false, htmlLink: "javascript:alert(1)", color: "red;background:url(x)", googleEventId: "secret", userId: "bob" }] });
    expect(parsed).toEqual({ id: "e1", title: "Standup", start: "2026-10-15T09:00:00.000Z", end: "2026-10-15T09:15:00.000Z", allDay: false, htmlLink: null, color: "#4285f4" });
    expect(() => parseEvents({ events: [{ id: "e1", title: "x", start: "not a date", end: "x" }] })).toThrow(AccountTransportError);
    expect(() => parseEvents({})).toThrow(AccountTransportError);
    const [account] = parseAccounts({ accounts: [{ id: "a", email: "a@example.test", needsConsent: false, hasSyncError: false, showEvents: true, accessToken: "x", calendars: [{ id: "c", summary: "Work", color: "#00ff00", enabled: true, syncToken: "t" }] }] });
    expect(account).toEqual({ id: "a", email: "a@example.test", needsConsent: false, hasSyncError: false, showEvents: true, calendars: [{ id: "c", summary: "Work", color: "#00ff00", enabled: true }] });
  });

  it("puts timed events on the viewer's local day and all-day events on their calendar date", () => {
    process.env.TZ = "America/Los_Angeles";
    expect(eventDayKey(event("late", "2026-10-16T03:30:00.000Z", "2026-10-16T04:00:00.000Z"))).toBe("2026-10-15");
    // Google's all-day date is stored as UTC midnight; it must not slide to the 15th.
    expect(eventDayKey(event("trip", "2026-10-16T00:00:00.000Z", "2026-10-17T00:00:00.000Z", { allDay: true }))).toBe("2026-10-16");
    process.env.TZ = "Europe/Zurich";
    expect(eventDayKey(event("late", "2026-10-15T22:30:00.000Z", "2026-10-15T23:00:00.000Z"))).toBe("2026-10-16");
  });

  it("maps HTTP failures to safe client errors", async () => {
    const respond = (status: number) => browserCalendarTransport(async () => new Response("{}", { status }));
    await expect(respond(404).resync("a")).rejects.toMatchObject({ code: "CALENDAR_NOT_FOUND" });
    await expect(respond(401).events()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(respond(502).disconnect("a")).rejects.toMatchObject({ code: "SAVE_FAILED" });
    await expect(respond(500).accounts()).rejects.toMatchObject({ code: "CALENDAR_UNAVAILABLE" });
    await expect(browserCalendarTransport(async () => { throw new TypeError("offline"); }).events()).rejects.toMatchObject({ code: "CONNECTION_FAILED" });
    const calls: [string, RequestInit][] = [];
    await browserCalendarTransport(async (url, init) => { calls.push([String(url), init!]); return Response.json({ ok: true }); })
      .setVisible("acct/1", { googleCalendarId: "a@b", summary: "Work", color: "#ff0000", visible: true });
    expect(calls[0][0]).toBe("/api/v1/calendar/accounts/acct%2F1/calendars");
    expect(calls[0][1]).toMatchObject({ method: "PATCH", credentials: "same-origin" });
  });
});

describe("calendar settings writes", () => {
  const accounts: CalendarAccountDto[] = [{ id: "a", email: "a@example.test", needsConsent: false, hasSyncError: false, showEvents: true, calendars: [{ id: "work", summary: "Work", color: "#ff0000", enabled: true }] }];
  const transport = (fail = false): CalendarTransport => ({
    events: async () => [], accounts: async () => accounts,
    showEvents: async () => { if (fail) throw new AccountTransportError("SAVE_FAILED"); },
    setVisible: async () => { if (fail) throw new AccountTransportError("SAVE_FAILED"); },
    resync: async () => {}, disconnect: async () => {},
    moveEvent: async () => { if (fail) throw new AccountTransportError("EVENT_READ_ONLY"); },
  });

  it("flips toggles at once, rolls back a failed save and refetches events", async () => {
    const cache = new QueryClient();
    cache.setQueryData(calendarKeys.accounts("u"), accounts);
    cache.setQueryData(calendarKeys.events("u"), []);
    const writes = calendarMutations(transport(true), cache, "u");
    const run = <V,>(options: object, input: V) => cache.getMutationCache().build(cache, options as never).execute(input as never);
    const hiding = run(writes.setVisible, { accountId: "a", calendar: { googleCalendarId: "work", summary: "Work", color: "#ff0000", visible: false } });
    await expect(hiding).rejects.toThrow();
    expect(cache.getQueryData(calendarKeys.accounts("u"))).toEqual(accounts);
    const ok = calendarMutations(transport(false), cache, "u");
    await run(ok.showEvents, { accountId: "a", showEvents: false });
    expect(cache.getQueryData<CalendarAccountDto[]>(calendarKeys.accounts("u"))![0].showEvents).toBe(false);
    expect(cache.getQueryState(calendarKeys.events("u"))!.isInvalidated).toBe(true);
  });
});

describe("moving an event", () => {
  const standup = event("Standup", "2026-12-14T09:00:00.000Z", "2026-12-14T09:30:00.000Z");
  const lunch = event("Lunch", "2026-12-14T12:00:00.000Z", "2026-12-14T13:00:00.000Z", { id: "lunch" });
  const transport = (move: CalendarTransport["moveEvent"]): CalendarTransport => ({
    events: async () => [], accounts: async () => [], showEvents: async () => {}, setVisible: async () => {}, resync: async () => {}, disconnect: async () => {}, moveEvent: move,
  });
  const run = (cache: QueryClient, writes: ReturnType<typeof calendarMutations>, input: unknown) => cache.getMutationCache().build(cache, writes.moveEvent as never).execute(input as never);

  it("moves it at once, keeping its length and the list in time order", async () => {
    const cache = new QueryClient();
    cache.setQueryData(calendarKeys.events("u"), [standup, lunch]);
    let release!: () => void;
    const sent = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
    const moving = run(cache, calendarMutations(transport(sent), cache, "u"), { event: standup, input: { allDay: false, start: "2026-12-14T14:00:00.000Z" } });
    await vi.waitFor(() => expect(sent).toHaveBeenCalledWith(standup.id, { allDay: false, start: "2026-12-14T14:00:00.000Z" }));
    expect(cache.getQueryData<CalendarEventDto[]>(calendarKeys.events("u"))!.map(item => [item.title, item.start, item.end])).toEqual([
      ["Lunch", lunch.start, lunch.end], ["Standup", "2026-12-14T14:00:00.000Z", "2026-12-14T14:30:00.000Z"]]);
    release();
    await moving;
  });

  it("puts it back when Google refuses", async () => {
    const cache = new QueryClient();
    cache.setQueryData(calendarKeys.events("u"), [standup, lunch]);
    const refused = run(cache, calendarMutations(transport(async () => { throw new AccountTransportError("EVENT_READ_ONLY"); }), cache, "u"), { event: standup, input: { allDay: true, start: "2026-12-20" } });
    await expect(refused).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(cache.getQueryData(calendarKeys.events("u"))).toEqual([standup, lunch]);
  });

  it("turns a date-picker change into a move: new day keeps the length, no time is all-day, an end only when set", () => {
    process.env.TZ = "Europe/Zurich";
    const meeting = event("Meeting", "2026-12-14T09:00:00.000Z", "2026-12-14T10:30:00.000Z"); // 10:00–11:30 local
    expect(eventFields(meeting)).toEqual({ date: "2026-12-14", start: "10:00", end: "11:30", recurrence: null });
    expect(pickedMove(meeting, { date: "2026-12-16" })).toEqual({ allDay: false, start: "2026-12-16T09:00:00.000Z" });
    expect(pickedMove(meeting, { start: "", end: "" })).toEqual({ allDay: true, start: "2026-12-14" });
    expect(pickedMove(meeting, { end: "12:00" })).toEqual({ allDay: false, start: "2026-12-14T09:00:00.000Z", end: "2026-12-14T11:00:00.000Z" });
    expect(pickedMove(meeting, { end: "09:00" })).toBeNull(); // before the start: ignored, nothing changes
    expect(pickedMove(meeting, { date: "" })).toBeNull();
    const holiday = event("Holiday", "2026-12-24T00:00:00.000Z", "2026-12-25T00:00:00.000Z", { allDay: true });
    expect(pickedMove(holiday, { date: "2026-12-26" })).toEqual({ allDay: true, start: "2026-12-26" });
    expect(pickedMove(holiday, { date: "2026-12-24", start: "15:00" })).toEqual({ allDay: false, start: "2026-12-24T14:00:00.000Z" });
  });

  it("turns a drop into a move by time, never by a stored order", () => {
    process.env.TZ = "Europe/Zurich";
    const meeting = event("Meeting", "2026-12-14T09:00:00.000Z", "2026-12-14T09:30:00.000Z"); // 10:00 local
    const lunch = { start: "2026-12-15T11:00:00.000Z", end: "2026-12-15T12:00:00.000Z", allDay: false };
    expect(dropMove(meeting, { kind: "grid", day: "2026-12-15", minutes: 14 * 60 + 15 })).toEqual({ allDay: false, start: "2026-12-15T13:15:00.000Z" });
    expect(dropMove(meeting, { kind: "month", day: "2026-12-18" })).toEqual({ allDay: false, start: "2026-12-18T09:00:00.000Z" });
    expect(dropMove(meeting, { kind: "allDay", day: "2026-12-18" })).toEqual({ allDay: true, start: "2026-12-18" });
    expect(dropMove(meeting, { kind: "list", day: "2026-12-15", before: lunch })).toEqual({ allDay: false, start: "2026-12-15T12:00:00.000Z" });
    expect(dropMove(meeting, { kind: "list", day: "2026-12-15", after: lunch })).toEqual({ allDay: false, start: "2026-12-15T10:30:00.000Z" });
    expect(dropMove(meeting, { kind: "list", day: "2026-12-16" })).toEqual({ allDay: false, start: "2026-12-16T09:00:00.000Z" });
    expect(dropMove(meeting, { kind: "list", day: "2026-12-14" })).toBeNull();
    const holiday = event("Holiday", "2026-12-24T00:00:00.000Z", "2026-12-25T00:00:00.000Z", { allDay: true });
    expect(dropMove(holiday, { kind: "list", day: "2026-12-27", before: lunch })).toEqual({ allDay: true, start: "2026-12-27" });
    expect(dropMove(holiday, { kind: "grid", day: "2026-12-24", minutes: 9 * 60 })).toEqual({ allDay: false, start: "2026-12-24T08:00:00.000Z" });
  });

  it("offers the date button on movable events and says why a read-only one can't move", () => {
    const row = (item: CalendarEventDto) => renderToStaticMarkup(createElement(EventMoveProvider, { value: () => {} }, createElement(EventRow, { event: item })));
    expect(row(standup)).toContain('aria-label="Change date of Standup"');
    const fixed = row({ ...standup, readOnly: "organizer" });
    expect(fixed).toContain('title="Only the organizer can move this event."');
    expect(fixed).not.toContain("Change date");
    expect(renderToStaticMarkup(createElement(EventRow, { event: standup }))).not.toContain("Change date"); // no mover: a plain link
  });

  it("keeps only known read-only reasons from the server", () => {
    const parsed = parseEvents({ events: [{ ...standup, readOnly: "organizer" }, { ...lunch, readOnly: "<script>" }] });
    expect(parsed.map(item => item.readOnly)).toEqual(["organizer", undefined]);
  });
});

const nudge = { key: "missedCheckIn:2026-11-22", kind: "missedCheckIn", title: "Check-in missed", body: "Plan today?", goalId: null, taskId: null } as const;

/** A controllable stream: tests drive ready/change/closed by hand. */
function fakeLive() {
  const opened: { listener: LiveListener; closed: boolean }[] = [];
  return { opened, transport: { open(listener: LiveListener) { const entry = { listener, closed: false }; opened.push(entry); return () => { entry.closed = true; }; } } };
}
function fakePage() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    show() { this.visibilityState = "visible"; listeners.forEach(listener => listener()); },
    listeners,
  };
}

describe("live updates", () => {
  const setup = () => {
    vi.useFakeTimers();
    const cache = new QueryClient();
    cache.setQueryData(calendarKeys.events("u"), []);
    cache.setQueryData(["user", "u", "today"], {});
    const live = fakeLive();
    const page = fakePage();
    const onUnauthenticated = vi.fn();
    const stop = startLiveUpdates({ transport: live.transport, cache, userId: "u", onUnauthenticated, delays: [100, 1_000], page: page as never });
    const invalidated = () => cache.getQueryState(calendarKeys.events("u"))!.isInvalidated;
    const reset = () => cache.setQueryData(calendarKeys.events("u"), []);
    return { cache, live, page, onUnauthenticated, stop, invalidated, reset };
  };

  it("refetches on (re)connect and on a calendar change, ignoring unknown topics", () => {
    const { cache, live, invalidated, reset } = setup();
    expect(live.opened).toHaveLength(1);
    live.opened[0].listener.ready();
    expect(invalidated()).toBe(true);
    reset();
    live.opened[0].listener.change("tasks");
    expect(invalidated()).toBe(false);
    expect(cache.getQueryState(["user", "u", "today"])!.isInvalidated).toBe(false);
    live.opened[0].listener.change("calendar");
    expect(invalidated()).toBe(true);
  });

  it("reconnects with backoff after a drop, and resets the backoff once connected", () => {
    const { live } = setup();
    live.opened[0].listener.closed();
    vi.advanceTimersByTime(99);
    expect(live.opened).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(live.opened).toHaveLength(2);
    live.opened[1].listener.closed();
    vi.advanceTimersByTime(999);
    expect(live.opened).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(live.opened).toHaveLength(3);
    live.opened[2].listener.ready();
    live.opened[2].listener.closed();
    vi.advanceTimersByTime(100);
    expect(live.opened).toHaveLength(4);
  });

  it("asks the account instead of retrying when the session expired", () => {
    const { live, onUnauthenticated } = setup();
    live.opened[0].listener.closed(new AccountTransportError("UNAUTHENTICATED"));
    vi.advanceTimersByTime(60_000);
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
    expect(live.opened).toHaveLength(1);
  });

  it("refetches and reconnects when the app returns to the foreground; stop closes everything", () => {
    const { live, page, invalidated, stop } = setup();
    page.show();
    expect(invalidated()).toBe(true);
    expect(live.opened.map(entry => entry.closed)).toEqual([true, false]);
    stop();
    expect(live.opened[1].closed).toBe(true);
    expect(page.listeners.size).toBe(0);
    live.opened[1].listener.closed();
    vi.advanceTimersByTime(60_000);
    expect(live.opened).toHaveLength(2);
  });

  it("hands the live stream's nudges on", () => {
    const live = fakeLive();
    const onNudge = vi.fn();
    const stop = startLiveUpdates({ transport: live.transport, cache: new QueryClient(), userId: "u", onUnauthenticated: vi.fn(), onNudge, page: fakePage() as never });
    live.opened[0].listener.nudge!(nudge);
    expect(onNudge.mock.calls).toEqual([[nudge]]);
    // Notifications allowed: the stream reopens (now asking for nudges); a stopped one stays closed.
    reopenLive();
    expect(live.opened.map(entry => entry.closed)).toEqual([true, false]);
    stop();
    reopenLive();
    expect(live.opened).toHaveLength(2);
  });

  it("reads ready, change and nudge frames from a browser EventSource and reports a closed stream", () => {
    process.env.TZ = "America/New_York";
    const handlers: Record<string, (event: { data?: string }) => void> = {};
    const source = { readyState: 1, onerror: null as null | (() => void), addEventListener: (name: string, handler: (event: { data?: string }) => void) => { handlers[name] = handler; }, close: vi.fn() };
    vi.stubGlobal("EventSource", { CLOSED: 2 });
    const urls: string[] = [];
    const listener = { ready: vi.fn(), change: vi.fn(), closed: vi.fn(), nudge: vi.fn() };
    const transport = browserLiveTransport((url) => { urls.push(url); return source as never; });
    // Only a browser that may show notifications asks for nudges (with its time zone).
    transport.open(listener)();
    vi.stubGlobal("Notification", { permission: "granted" });
    const close = transport.open(listener);
    expect(urls).toEqual(["/api/v1/stream", "/api/v1/stream?timeZone=America%2FNew_York"]);
    handlers.ready({ data: "{}" });
    handlers.change({ data: '{"topic":"calendar"}' });
    handlers.change({ data: "not json" });
    handlers.nudge({ data: JSON.stringify(nudge) });
    handlers.nudge({ data: "not json" });
    handlers.nudge({ data: JSON.stringify({ ...nudge, title: 3 }) });
    handlers.nudge({ data: "null" });
    expect(listener.ready).toHaveBeenCalledTimes(1);
    expect(listener.change.mock.calls).toEqual([["calendar", undefined]]);
    expect(listener.nudge.mock.calls).toEqual([[nudge]]);
    source.readyState = 0; source.onerror!();
    expect(listener.closed).not.toHaveBeenCalled();
    source.readyState = 2; source.onerror!();
    expect(listener.closed).toHaveBeenCalledTimes(1);
    close();
    expect(source.close).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("sends the native stream the time zone only with notifications allowed, and reads its nudge messages, ignoring malformed ones", async () => {
    process.env.TZ = "Europe/Zurich";
    const listener = { ready: vi.fn(), change: vi.fn(), closed: vi.fn(), nudge: vi.fn() };
    const transport = nativeLiveTransport();
    transport.open(listener);
    await vi.waitFor(() => expect(native.invoke).toHaveBeenLastCalledWith("live_stream", { onEvent: native.channel }));
    // canNotify's browser branch stands in for the OS permission (isTauri is false here).
    vi.stubGlobal("Notification", { permission: "granted" });
    transport.open(listener);
    await vi.waitFor(() => expect(native.invoke).toHaveBeenLastCalledWith("live_stream", { onEvent: native.channel, timeZone: "Europe/Zurich" }));
    vi.unstubAllGlobals();
    native.channel!.onmessage({ type: "nudge", nudge });
    native.channel!.onmessage({ type: "nudge", nudge: { ...nudge, key: null } });
    native.channel!.onmessage({ type: "nudge" });
    expect(listener.nudge.mock.calls).toEqual([[nudge]]);
    expect(listener.closed).not.toHaveBeenCalled();
  });
});

describe("events in Today and Upcoming", () => {
  const slots: ScheduleSlots = { row: item => createElement("p", { key: item.id, className: "row" }, item.title), open() {}, complete() {}, remove() {}, slot() {} };
  const render = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, node));
  const at = (day: number, hours = 0, minutes = 0) => new Date(2026, 9, day, hours, minutes).toISOString();
  const now = new Date(2026, 9, 7, 8);
  const tasks = [{ id: "t", title: "Task today", description: null, status: "todo" as const, priority: 4, projectId: null, parentId: null, sectionId: null, dueDate: at(7, 12), dueDateEnd: null, deadline: null, completedAt: null, labelIds: [], recurrence: null, updatedAt: at(1) }];
  const events = [
    event("Standup", at(7, 9), at(7, 9, 30)),
    event("Holiday", "2026-10-07T00:00:00.000Z", "2026-10-08T00:00:00.000Z", { allDay: true, color: "#00ff00" }),
    event("Tomorrow call", at(8, 15), at(8, 16)),
  ];

  it("lists today's events before tasks as read-only links", () => {
    process.env.TZ = "Europe/Zurich";
    const html = render(createElement(TodayView, { state: { status: "success", data: { tasks, openCount: 1 } as never, error: null }, onRetry() {}, now, events }));
    expect(html.indexOf("Standup")).toBeLessThan(html.indexOf("Task today"));
    expect(html).toContain("Holiday");
    expect(html).not.toContain("Tomorrow call");
    expect(html).toContain('href="https://www.google.com/calendar/event?eid=Standup" target="_blank" rel="noreferrer"');
    expect(html).toContain("09:00");
  });

  it("places events first in each Upcoming day, as chips in the month and blocks in the schedule", () => {
    process.env.TZ = "Europe/Zurich";
    const upcoming = render(createElement(UpcomingList, { tasks, events, slots, composer: () => null, now }));
    const day = upcoming.slice(upcoming.indexOf('id="2026-10-07"'), upcoming.indexOf('id="2026-10-08"'));
    expect(day.indexOf("Standup")).toBeLessThan(day.indexOf("Task today"));
    expect(upcoming.slice(upcoming.indexOf('id="2026-10-08"'))).toContain("Tomorrow call");
    const month = render(createElement(CalendarView, { tasks, events, slots, now }));
    expect(month).toContain('class="event-chip"');
    const schedule = render(createElement(TodaySchedule, { tasks, events, slots, now }));
    // 09:00 local = 9 × 48px; the all-day event sits in the all-day row, not the hours.
    expect(schedule).toMatch(/class="event-block" style="top:432px;height:24px/);
    expect(schedule.indexOf("Holiday")).toBeLessThan(schedule.indexOf("schedule-body"));
  });
});

describe("Calendars settings", () => {
  const actions: CalendarActions = { showEvents: vi.fn(), setVisible: vi.fn(), resync: vi.fn(), disconnect: vi.fn() };
  const render = (accounts: CalendarAccountDto[], pending = new Set<string>()) => renderToStaticMarkup(createElement(CalendarSettings, { state: { status: "success", data: accounts, error: null }, onRetry() {}, actions, pending, error: null, link: createElement("button", null, "Link Google account") }));

  it("matches the legacy card: status, resync/disconnect, show switch and eye toggles", () => {
    const html = render([{ id: "a", email: "a@example.test", needsConsent: false, hasSyncError: true, showEvents: false, calendars: [{ id: "work", summary: "Work", color: "#ff0000", enabled: true }, { id: "home", summary: "Home", color: "#00ff00", enabled: false }] }]);
    expect(html).toContain("Error");
    expect(html).toContain(">Resync<");
    expect(html).toContain(">Disconnect<");
    expect(html).toContain("Show events in Today/Upcoming");
    expect(html).toContain('aria-label="Hide Work"');
    expect(html).toContain('aria-label="Show Home"');
    expect(html).not.toMatch(/role="switch" checked/);
  });

  it("offers relinking for an account without calendar access, and an empty state", () => {
    expect(render([{ id: "a", email: "old@example.test", needsConsent: true, hasSyncError: false, showEvents: true, calendars: [] }])).toContain("Grant calendar access to show this account&#x27;s events.");
    expect(render([])).toContain("No Google accounts connected yet.");
    expect(render([{ id: "a", email: "a@example.test", needsConsent: false, hasSyncError: false, showEvents: true, calendars: [] }], new Set(["a"]))).toMatch(/disabled="">Resync/);
  });
});
