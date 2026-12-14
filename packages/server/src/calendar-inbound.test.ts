import { describe, expect, it, vi } from "vitest";
import { eventReadOnly, googleTimes, inboundPatch, listEventChanges, type InboundEvent, type InboundTask } from "./calendar-inbound";
import { calendarEventMoveInput, movedEvent } from "./calendar-input";

const edited = "2026-11-07T12:00:00.000Z";
const before = new Date("2026-11-07T11:00:00.000Z");
// A timed task (a schedule block) 9:00–10:00 UTC, and an all-day task on Nov 9 (server-local midnight).
const block: InboundTask = { title: "Write", dueDate: new Date("2026-11-09T09:00:00.000Z"), dueDateEnd: new Date("2026-11-09T10:00:00.000Z"), updatedAt: before };
const allDay: InboundTask = { title: "Pay rent", dueDate: new Date(2026, 10, 9), dueDateEnd: null, updatedAt: before };
const timed = (start: string, end: string, extra: Partial<InboundEvent> = {}): InboundEvent => ({ id: "e", summary: "Write", start: { dateTime: start }, end: { dateTime: end }, updated: edited, ...extra });

describe("Google event edits flowing back into tasks", () => {
  it.each<[string, InboundTask, InboundEvent, ReturnType<typeof inboundPatch>]>([
    ["moved", block, timed("2026-11-09T13:00:00Z", "2026-11-09T14:00:00Z"), { dueDate: new Date("2026-11-09T13:00:00Z"), dueDateEnd: new Date("2026-11-09T14:00:00Z") }],
    ["resized", block, timed("2026-11-09T09:00:00Z", "2026-11-09T11:30:00Z"), { dueDateEnd: new Date("2026-11-09T11:30:00Z") }],
    ["renamed", block, timed("2026-11-09T09:00:00Z", "2026-11-09T10:00:00Z", { summary: "Write chapter 2" }), { title: "Write chapter 2" }],
    ["deleted: the task stays, unscheduled", block, { id: "e", status: "cancelled", updated: edited }, { dueDate: null, dueDateEnd: null, googleCalendarEventId: null }],
    ["all-day moved by days keeps its stored time", allDay, { id: "e", summary: "Pay rent", start: { date: "2026-11-11" }, end: { date: "2026-11-12" }, updated: edited }, { dueDate: new Date(2026, 10, 11) }],
    ["all-day given a time becomes a block", allDay, timed("2026-11-09T15:00:00Z", "2026-11-09T15:30:00Z", { summary: "Pay rent" }), { dueDate: new Date("2026-11-09T15:00:00Z"), dueDateEnd: new Date("2026-11-09T15:30:00Z") }],
    ["block moved to all day", block, { id: "e", summary: "Write", start: { date: "2026-11-10" }, end: { date: "2026-11-11" }, updated: edited }, { dueDate: new Date(2026, 10, 10), dueDateEnd: null }],
    // Echo suppression: our own push comes back with the task's values.
    ["echo of a timed push", block, timed("2026-11-09T09:00:00.000Z", "2026-11-09T10:00:00.000Z"), null],
    ["echo of an all-day push", allDay, { id: "e", summary: "Pay rent", start: { date: "2026-11-09" }, end: { date: "2026-11-10" }, updated: edited }, null],
    // Last write wins: an app edit after the Google edit keeps the task (and is pushed over it).
    ["older than the task's last edit", { ...block, updatedAt: new Date("2026-11-07T13:00:00Z") }, timed("2026-11-09T13:00:00Z", "2026-11-09T14:00:00Z"), null],
    ["deleted before the task's last edit", { ...block, updatedAt: new Date("2026-11-07T13:00:00Z") }, { id: "e", status: "cancelled", updated: edited }, null],
    ["blank title is not applied", block, timed("2026-11-09T09:00:00Z", "2026-11-09T10:00:00Z", { summary: "  " }), null],
  ])("%s", (_name, task, event, expected) => {
    expect(inboundPatch(task, event)).toEqual(expected);
  });
});

describe("incremental event listing", () => {
  const page = (items: InboundEvent[], next: { nextPageToken?: string; nextSyncToken?: string }) => ({ data: { items, ...next } });

  it("follows pages with the sync token and keeps the last token", async () => {
    const list = vi.fn()
      .mockResolvedValueOnce(page([{ id: "a" }], { nextPageToken: "p2" }))
      .mockResolvedValueOnce(page([{ id: "b" }], { nextSyncToken: "sync-2" }));
    expect(await listEventChanges(list, "primary", "sync-1")).toEqual({ items: [{ id: "a" }, { id: "b" }], nextSyncToken: "sync-2", reset: false });
    expect(list.mock.calls.map(([params]) => [params.syncToken, params.pageToken, params.timeMin])).toEqual([["sync-1", undefined, undefined], ["sync-1", "p2", undefined]]);
  });

  it("an expired token (410) restarts as a full listing over the window and says so", async () => {
    const list = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error("Gone"), { code: 410 }))
      .mockResolvedValueOnce(page([{ id: "a" }], { nextSyncToken: "fresh" }));
    const result = await listEventChanges(list, "primary", "stale", Date.UTC(2026, 10, 7));
    expect(result).toEqual({ items: [{ id: "a" }], nextSyncToken: "fresh", reset: true });
    expect(list.mock.calls[1][0].syncToken).toBeUndefined();
    expect(list.mock.calls[1][0]).toMatchObject({ timeMin: "2026-09-08T00:00:00.000Z", singleEvents: true });
  });

  it("other failures (and a 410 on a full listing) are the caller's", async () => {
    await expect(listEventChanges(vi.fn().mockRejectedValue(Object.assign(new Error("x"), { code: 500 })), "primary", "t")).rejects.toThrow("x");
    await expect(listEventChanges(vi.fn().mockRejectedValue(Object.assign(new Error("y"), { code: 410 })), "primary", null)).rejects.toThrow("y");
  });
});

describe("moving events from Todalo", () => {
  it("lets writers move their own events, not readers, invitees or birthdays", () => {
    const mine = { organizer: { self: true } };
    expect(eventReadOnly(mine, "owner")).toBeNull();
    expect(eventReadOnly(mine, "writer")).toBeNull();
    expect(eventReadOnly({}, null)).toBeNull();
    expect(eventReadOnly(mine, "reader")).toBe("calendar");
    expect(eventReadOnly(mine, "freeBusyReader")).toBe("calendar");
    expect(eventReadOnly({ organizer: { self: false, email: "boss@example.test" } }, "owner")).toBe("organizer");
    expect(eventReadOnly({ organizer: { self: false }, guestsCanModify: true }, "owner")).toBeNull();
    expect(eventReadOnly({ ...mine, eventType: "birthday" }, "owner")).toBe("type");
    expect(eventReadOnly({ ...mine, eventType: "fromGmail" }, "owner")).toBe("type");
    expect(eventReadOnly({ ...mine, locked: true }, "owner")).toBe("type");
    expect(eventReadOnly({ ...mine, eventType: "focusTime" }, "owner")).toBeNull();
  });

  const timed = { start: "2026-12-14T09:00:00.000Z", end: "2026-12-14T09:45:00.000Z", allDay: false };
  const twoDays = { start: "2026-12-14T00:00:00.000Z", end: "2026-12-16T00:00:00.000Z", allDay: true };
  it.each([
    ["timed keeps its length", timed, { allDay: false, start: "2026-12-15T13:00:00.000Z" }, { start: "2026-12-15T13:00:00.000Z", end: "2026-12-15T13:45:00.000Z", allDay: false }],
    ["timed takes a given end", timed, { allDay: false, start: "2026-12-15T13:00:00Z", end: "2026-12-15T15:00:00Z" }, { start: "2026-12-15T13:00:00.000Z", end: "2026-12-15T15:00:00.000Z", allDay: false }],
    ["all-day keeps its days", twoDays, { allDay: true, start: "2026-12-20" }, { start: "2026-12-20T00:00:00.000Z", end: "2026-12-22T00:00:00.000Z", allDay: true }],
    ["timed made all-day lasts a day", timed, { allDay: true, start: "2026-12-20" }, { start: "2026-12-20T00:00:00.000Z", end: "2026-12-21T00:00:00.000Z", allDay: true }],
    ["all-day given a time lasts an hour", twoDays, { allDay: false, start: "2026-12-20T08:00:00.000Z" }, { start: "2026-12-20T08:00:00.000Z", end: "2026-12-20T09:00:00.000Z", allDay: false }],
  ] as const)("%s", (_name, event, input, expected) => {
    expect(movedEvent(event, calendarEventMoveInput.parse(input))).toEqual(expected);
  });

  it("writes Google's start/end, clearing the other form so patch can't mix them", () => {
    expect(googleTimes({ start: "2026-12-20T00:00:00.000Z", end: "2026-12-22T00:00:00.000Z", allDay: true })).toEqual({
      start: { date: "2026-12-20", dateTime: null, timeZone: null }, end: { date: "2026-12-22", dateTime: null, timeZone: null } });
    expect(googleTimes({ start: "2026-12-20T08:00:00.000Z", end: "2026-12-20T09:00:00.000Z", allDay: false })).toEqual({
      start: { dateTime: "2026-12-20T08:00:00.000Z", date: null }, end: { dateTime: "2026-12-20T09:00:00.000Z", date: null } });
  });

  it("reports the calendar's access role from the listing", async () => {
    const list = vi.fn().mockResolvedValueOnce({ data: { items: [], accessRole: "reader", nextSyncToken: "s" } });
    expect((await listEventChanges(list, "c", null)).accessRole).toBe("reader");
  });
});
