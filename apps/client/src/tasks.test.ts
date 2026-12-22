import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { AccountTransportError } from "./errors";
import { localZone } from "./seasons";
import {
  browserTaskTransport, dueLabel, editedTask, inboxTasks, operationId, taskKeys, taskMutations, todayHeading, todayRows, todaySections,
  type NewTask, type TaskDetails, type TaskDto, type TaskTransport, type TodayDto,
} from "./tasks";
import { Composer, TaskEditor, TodayView } from "./views";
import { dateInputValue, localInstant, repeatChoice, repeatLabel, timeInputValue, treeDepths, treeOrder } from "./tasks";

const local = (day: number, hours = 0, minutes = 0) => new Date(2026, 9, day, hours, minutes).toISOString();
const task = (id: string, extra: Partial<TaskDto> = {}): TaskDto => ({
  id, title: id, description: null, status: "todo", priority: 4, projectId: null, sectionId: null, parentId: null,
  dueDate: null, dueDateEnd: null, deadline: null, completedAt: null, labelIds: [], recurrence: null, updatedAt: null, ...extra,
});
const now = new Date(2026, 9, 4, 10);
const respond = (status: number, body?: unknown) => (async () => new Response(body === undefined ? null : JSON.stringify(body), { status })) as unknown as typeof fetch;
const render = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, node));
const noop = () => {};
const TAP = "0b6f2f8e-1c1a-4f4e-8a55-3a3d6e1c2b10";
const details: TaskDetails = {
  updatedAt: "2026-10-04T08:00:00.000Z", title: "Plan", description: "", priority: 2, deadline: null,
  dueDate: local(5, 9), dueDateEnd: local(5, 10), recurrence: { n: 1, unit: "week", basedOn: "scheduled" },
};

describe("task trees", () => {
  it("orders every sub-task level depth-first under its visible parent and indents it", () => {
    const n = (id: string, parentId: string | null = null) => ({ id, parentId });
    const list = [n("c", "b"), n("x"), n("b", "a"), n("a"), n("d", "c"), n("orphan", "hidden")];
    expect(treeOrder(list).map(item => item.id)).toEqual(["x", "a", "b", "c", "d", "orphan"]);
    expect(Object.fromEntries(treeDepths(list))).toEqual({ a: 0, b: 1, c: 2, d: 3, x: 0, orphan: 0 });
  });
});

describe("Today read model", () => {
  it("groups open tasks into overdue and today in the viewer's local day, keeping subtasks under parents", () => {
    const tasks = [
      task("child", { parentId: "parent", dueDate: local(4, 19) }),
      task("overdue", { dueDate: local(3, 23, 59) }),
      task("midnight", { dueDate: local(4) }),
      task("parent", { dueDate: local(4, 18) }),
      task("tomorrow", { dueDate: local(5) }),
      task("undated"),
      task("done-overdue", { dueDate: local(1), status: "done" }),
    ];
    const sections = todaySections(tasks, now);
    expect(sections.overdue.map(item => item.id)).toEqual(["overdue"]);
    expect(sections.today.map(item => item.id)).toEqual(["midnight", "parent", "child"]);
  });

  it("lists a task's other sub-tasks too once one of them is due today, whatever section the task is in", () => {
    const tasks = [
      task("talk", { dueDate: local(4, 13) }), task("ask", { parentId: "talk", dueDate: local(4, 13) }),
      task("show", { parentId: "talk" }), task("sent", { parentId: "talk", status: "done" }), task("send", { parentId: "talk", dueDate: local(6) }),
      task("late", { dueDate: local(3) }), task("late-today", { parentId: "late", dueDate: local(4, 20) }), task("late-undated", { parentId: "late" }),
      task("closed", { dueDate: local(4, 14) }), task("closed-undated", { parentId: "closed" }),
    ];
    const rows = todayRows(tasks, now);
    // "closed" has no listed sub-task: its chevron opens them inline.
    expect(rows.today.map(item => item.id)).toEqual(["talk", "ask", "show", "send", "late-today", "closed"]);
    expect(rows.overdue.map(item => item.id)).toEqual(["late", "late-undated"]);
    expect(rows.overdueCount).toBe(1);
    // What is due (the Evening review reads it) stays what is due.
    expect(todaySections(tasks, now).today.map(item => item.id)).toEqual(["talk", "ask", "late-today", "closed"]);
  });

  it("lists what was completed today in Done, latest first, whatever its date; none with Show completed on", () => {
    const tasks = [
      task("early", { status: "done", completedAt: local(4, 8), dueDate: local(4) }),
      task("late", { status: "done", completedAt: local(4, 9, 30), dueDate: local(9) }),
      task("yesterday", { status: "done", completedAt: local(3, 23, 59) }),
      task("open", { dueDate: local(4) }),
    ];
    expect(todaySections(tasks, now).done.map(item => item.id)).toEqual(["late", "early"]);
    expect(todaySections(tasks, now, true).done).toEqual([]);
  });

  it("keeps completed, dated and project tasks out of the Inbox; reopening brings them back", () => {
    const tasks = [
      task("open"), task("dated", { dueDate: local(9) }),
      task("done", { status: "done", completedAt: local(4, 8) }),
      task("done-dated", { status: "done", dueDate: local(9) }),
      task("parent"), task("done-child", { parentId: "parent", status: "done" }), task("child", { parentId: "parent" }),
      task("in-project", { projectId: "p" }), task("deadline-only", { deadline: local(9) }),
    ];
    expect(inboxTasks(tasks).map(item => item.id)).toEqual(["open", "parent", "child", "deadline-only"]);
    const reopened = editedTask(tasks[2]!, { ...details, dueDate: null, dueDateEnd: null, recurrence: null, status: "todo" });
    expect(inboxTasks([reopened]).map(item => item.id)).toEqual(["done"]);
  });

  it("reopens optimistically: back to todo with no completion time", () => {
    const reopened = editedTask(task("t", { status: "done", completedAt: local(4, 8) }), { ...details, status: "todo" });
    expect([reopened.status, reopened.completedAt]).toEqual(["todo", null]);
  });

  it("moves a timed task to overdue once its slot (or its time) has passed, as Todoist", () => {
    const at = (hour: number) => new Date(local(4, hour));
    const slot = task("slot", { dueDate: local(4, 9), dueDateEnd: local(4, 10) });
    const timed = task("timed", { dueDate: local(4, 9) });
    const allDay = task("all-day", { dueDate: local(4) });
    expect(todaySections([slot, timed, allDay], at(8)).overdue).toEqual([]);
    const midSlot = todaySections([slot, timed, allDay], new Date(local(4, 9, 30)));
    expect(midSlot.overdue.map(item => item.id)).toEqual(["timed"]);
    expect(midSlot.today.map(item => item.id)).toEqual(["slot", "all-day"]);
    expect(todaySections([slot, timed, allDay], at(23)).overdue.map(item => item.id)).toEqual(["slot", "timed"]);
  });

  it("formats legacy date labels", () => {
    expect(dueLabel(local(4))).toBe("4 Oct");
    expect(dueLabel(local(3, 12))).toBe("3 Oct 12:00");
    expect(todayHeading(now)).toBe("4 Oct · Today · Sunday");
  });

  it("scopes every cache key to the signed-in user", () => {
    expect(taskKeys.today("alice")).toEqual(["user", "alice", "today"]);
    expect(taskKeys.task("alice", "t1").slice(0, 2)).toEqual(taskKeys.user("alice"));
    expect(taskKeys.today("bob")).not.toEqual(taskKeys.today("alice"));
  });
});

describe("browser task transport", () => {
  it("maps not-found to null and failures to safe errors", async () => {
    expect(await browserTaskTransport(respond(404, { code: "NOT_FOUND" })).task("other-user-task")).toBeNull();
    await expect(browserTaskTransport(respond(401)).today()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(browserTaskTransport(respond(500)).today()).rejects.toMatchObject({ code: "TASKS_UNAVAILABLE" });
    await expect(browserTaskTransport((async () => { throw new TypeError("offline"); }) as unknown as typeof fetch).today())
      .rejects.toMatchObject({ code: "CONNECTION_FAILED" });
  });

  it("encodes task IDs into one path segment", async () => {
    let requested = "";
    const fetcher = (async (path: string) => { requested = path; return new Response(JSON.stringify({ task: task("x") })); }) as unknown as typeof fetch;
    expect((await browserTaskTransport(fetcher).task("../account"))?.id).toBe("x");
    expect(requested).toBe("/api/v1/tasks/..%2Faccount");
  });
});

describe("Today and task screens", () => {
  it("renders loading, error, empty and populated Today states", () => {
    expect(render(createElement(TodayView, { state: { status: "pending", error: null }, onRetry: noop, now }))).toMatch(/data-skeleton=""[^]*Loading tasks/);
    const failed = render(createElement(TodayView, { state: { status: "error", error: new Error("Cannot reach todalo."), }, onRetry: noop, now }));
    expect(failed).toContain("Cannot reach todalo.");
    expect(failed).toContain("Try again");
    expect(render(createElement(TodayView, { state: { status: "success", data: { tasks: [], openCount: 0 }, error: null }, onRetry: noop, now })))
      .toContain("A clear day ahead");
    const full = render(createElement(TodayView, { state: { status: "success", error: null, data: { openCount: 2, tasks: [
      task("late", { title: "Review the migration checklist", dueDate: local(3, 12), priority: 2 }),
      task("now", { title: "Plan the first shared screen", dueDate: local(4, 14, 30), labelIds: ["l"] }),
    ] } }, onRetry: noop, now }));
    expect(full).toContain("2 tasks");
    expect(full).toContain("Overdue");
    expect(full).toContain('href="/tasks/now"');
    expect(full).toContain("P2");
    expect(full).not.toContain("A clear day ahead");
  });

});

describe("browser task writes", () => {
  it("sends the basic task, the completion occurrence and tap ID, and edits; maps write failures", async () => {
    const sent: { method: string; path: string; body: unknown }[] = [];
    const fetcher = (async (path: string, init: RequestInit) => {
      sent.push({ method: init.method!, path, body: init.body ? JSON.parse(init.body as string) : undefined });
      return new Response(JSON.stringify(init.method === "DELETE" ? { id: "t" } : { task: task("t") }));
    }) as unknown as typeof fetch;
    const transport = browserTaskTransport(fetcher);
    const input: NewTask = { id: operationId(), title: "Plan", dueDate: local(4) };
    expect((await transport.create(input)).id).toBe("t");
    expect((await transport.complete("a/b", local(4), TAP))?.id).toBe("t");
    expect((await transport.update("a/b", details))?.id).toBe("t");
    expect(await transport.remove("t")).toBe(true);
    expect(sent).toEqual([
      { method: "POST", path: "/api/v1/tasks", body: input },
      { method: "POST", path: `/api/v1/tasks/a%2Fb/complete?timeZone=${encodeURIComponent(localZone())}`, body: { occurrence: local(4), operationId: TAP } },
      { method: "PATCH", path: "/api/v1/tasks/a%2Fb", body: details },
      { method: "DELETE", path: "/api/v1/tasks/t", body: undefined },
    ]);
    await expect(browserTaskTransport(respond(412, { code: "TASK_CHANGED" })).update("t", details)).rejects.toMatchObject({ code: "TASK_CHANGED" });
    await expect(browserTaskTransport(respond(412, { code: "TASK_CHANGED" })).complete("t", null, TAP)).rejects.toMatchObject({ code: "TASK_CHANGED" });
    expect(await browserTaskTransport(respond(404, { code: "NOT_FOUND" })).update("gone", details)).toBeNull();
    expect(await browserTaskTransport(respond(404, { code: "NOT_FOUND" })).remove("gone")).toBe(false);
    expect(await browserTaskTransport(respond(404, { code: "NOT_FOUND" })).complete("gone", null, TAP)).toBeNull();
    await expect(browserTaskTransport(respond(400)).create(input)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(browserTaskTransport(respond(500)).create(input)).rejects.toMatchObject({ code: "SAVE_FAILED" });
    await expect(browserTaskTransport(respond(401)).remove("t")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("generates RFC 4122 v4 operation IDs without crypto.randomUUID", () => {
    expect(operationId((bytes) => bytes.fill(255))).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
    expect(operationId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(operationId()).not.toBe(operationId());
  });
});

describe("task mutations", () => {
  const today = taskKeys.today("alice");
  const setup = (transport: Partial<TaskTransport>, data: TodayDto = { openCount: 2, tasks: [task("a", { dueDate: local(4) }), task("b", { dueDate: local(4) })] }) => {
    const cache = new QueryClient();
    cache.setQueryData(today, data);
    const writes = taskMutations(transport as TaskTransport, cache, "alice");
    return { cache, writes };
  };

  it("retries a create whose response was lost with the same operation ID and gets one task", async () => {
    const calls: string[] = [];
    const saved = new Map<string, TaskDto>();
    const { cache, writes } = setup({
      create: async (input) => {
        calls.push(input.id);
        const first = !saved.has(input.id);
        saved.set(input.id, saved.get(input.id) ?? task(input.id, { title: input.title, dueDate: input.dueDate }));
        if (first) throw new AccountTransportError("CONNECTION_FAILED"); // applied, answer lost
        return saved.get(input.id)!;
      },
    });
    const id = operationId();
    const created = await new MutationObserver(cache, writes.create).mutate({ id, title: "Plan", dueDate: local(4) });
    expect(created.id).toBe(id);
    expect(calls).toEqual([id, id]);
    expect(saved.size).toBe(1);
    expect(cache.getQueryData(taskKeys.task("alice", id))).toEqual(created);
    expect(cache.getQueryState(today)?.isInvalidated).toBe(false); // reconciled from the answer; the live sync pull brings the rest
  });

  it("does not retry a rejected create, so the composer can keep the input", async () => {
    let calls = 0;
    const { cache, writes } = setup({ create: async () => { calls += 1; throw new AccountTransportError("INVALID_INPUT"); } });
    await expect(new MutationObserver(cache, writes.create).mutate({ id: operationId(), title: "x", dueDate: null })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(calls).toBe(1);
  });

  it("completes optimistically (row and sidebar count), sends the seen occurrence, and rolls back on failure", async () => {
    let release!: (error: Error) => void;
    const occurrences: (string | null)[] = [];
    const { cache, writes } = setup({ complete: (_id, occurrence) => { occurrences.push(occurrence); return new Promise((_, reject) => { release = reject; }); } });
    const before = cache.getQueryData<TodayDto>(today)!;
    const pending = new MutationObserver(cache, writes.complete).mutate({ task: before.tasks[0], operationId: TAP });
    await Promise.resolve(); await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(cache.getQueryData<TodayDto>(today)).toMatchObject({ openCount: 1, tasks: [{ id: "a", status: "done" }, { id: "b", status: "todo" }] });
    expect(occurrences).toEqual([local(4)]);
    release(new AccountTransportError("UNAUTHENTICATED"));
    await expect(pending).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(cache.getQueryData(today)).toEqual(before);
    expect(occurrences).toHaveLength(1);
  });

  it("retries a completion with the same tap ID, and rolls back a stale tap without retrying it", async () => {
    const taps: string[] = [];
    const { cache, writes } = setup({ complete: async (_id, _occurrence, operation) => { taps.push(operation); if (taps.length === 1) throw new AccountTransportError("CONNECTION_FAILED"); return task("a", { dueDate: local(5) }); } });
    await new MutationObserver(cache, { ...writes.complete, retryDelay: 0 }).mutate({ task: task("a", { dueDate: local(4) }), operationId: TAP });
    expect(taps).toEqual([TAP, TAP]);
    const stale = setup({ complete: async () => { taps.push("stale"); throw new AccountTransportError("TASK_CHANGED"); } });
    const before = stale.cache.getQueryData(today);
    await expect(new MutationObserver(stale.cache, stale.writes.complete).mutate({ task: task("a", { dueDate: local(4) }), operationId: TAP })).rejects.toMatchObject({ code: "TASK_CHANGED" });
    expect(taps.filter(tap => tap === "stale")).toHaveLength(1);
    expect(stale.cache.getQueryData(today)).toEqual(before);
    expect(stale.cache.getQueryState(today)?.isInvalidated).toBe(true);
  });

  it("saves an edit, retries a lost response with the same body, and refreshes the task and project lists", async () => {
    const bodies: TaskDetails[] = [];
    const { cache, writes } = setup({ update: async (_id, body) => { bodies.push(body); if (bodies.length === 1) throw new AccountTransportError("SAVE_FAILED"); return task("a", { title: body.title, updatedAt: "2026-10-04T09:00:00.000Z" }); } });
    cache.setQueryData(["user", "alice", "project", "p1"], { project: {}, tasks: [] });
    cache.setQueryData(["user", "alice", "metadata", "list"], { labels: [], filters: [] });
    cache.setQueryData(["user", "alice", "metadata", "label", "l1"], { label: {}, tasks: [] });
    const saved = await new MutationObserver(cache, { ...writes.update, retryDelay: 0 }).mutate({ id: "a", details });
    expect(bodies).toEqual([details, details]);
    expect(cache.getQueryData(taskKeys.task("alice", "a"))).toEqual(saved);
    expect(cache.getQueryState(today)?.isInvalidated).toBe(false); // reconciled, not refetched (a failed write refetches it)
    expect(cache.getQueryState(["user", "alice", "project", "p1"])?.isInvalidated).toBe(true);
    // Label pages list tasks; the sidebar's labels-and-filters list doesn't change with a task.
    expect(cache.getQueryState(["user", "alice", "metadata", "label", "l1"])?.isInvalidated).toBe(true);
    expect(cache.getQueryState(["user", "alice", "metadata", "list"])?.isInvalidated).toBe(false);
  });

  it("does not retry a stale or missing edit", async () => {
    let calls = 0;
    const changed = setup({ update: async () => { calls += 1; throw new AccountTransportError("TASK_CHANGED"); } });
    await expect(new MutationObserver(changed.cache, changed.writes.update).mutate({ id: "a", details })).rejects.toMatchObject({ code: "TASK_CHANGED" });
    const missing = setup({ update: async () => { calls += 1; return null; } });
    await expect(new MutationObserver(missing.cache, missing.writes.update).mutate({ id: "a", details })).rejects.toMatchObject({ code: "TASK_NOT_FOUND" });
    expect(calls).toBe(2);
  });

  it("queues a second edit started before the first settled and rebases it onto the first's version", async () => {
    // A server with the real stale check: an edit citing an older version is refused.
    let version = "v1";
    const sent: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const { cache, writes } = setup({ update: async (_id, body) => {
      sent.push(body.updatedAt);
      if (sent.length === 1) await gate;
      if (body.updatedAt !== version) throw new AccountTransportError("TASK_CHANGED");
      version = `v${sent.length + 1}`;
      return task("a", { dueDateEnd: body.dueDateEnd, updatedAt: version });
    } });
    cache.setQueryData<TodayDto>(today, { tasks: [task("a", { updatedAt: "v1" })], openCount: 0 });
    // Two resizes from the same stale copy (v1), the second while the first is in flight.
    const first = new MutationObserver(cache, writes.update).mutate({ id: "a", details: { ...details, updatedAt: "v1", dueDateEnd: local(5, 10) } });
    const second = new MutationObserver(cache, writes.update).mutate({ id: "a", details: { ...details, updatedAt: "v1", dueDateEnd: local(5, 11) } });
    release();
    await first;
    expect((await second).dueDateEnd).toBe(local(5, 11));
    expect(sent).toEqual(["v1", "v2"]);
    expect(cache.getQueryData<TodayDto>(today)?.tasks[0]?.updatedAt).toBe("v3");
    // Another device's version still conflicts.
    version = "elsewhere";
    await expect(new MutationObserver(cache, writes.update).mutate({ id: "a", details: { ...details, updatedAt: "v3" } })).rejects.toMatchObject({ code: "TASK_CHANGED" });
  });

  it("sends a delete, completion or edit of a task still being created only after its create (else the server misses it, then creates it)", async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const { cache, writes } = setup({
      create: async (input) => { await gate; order.push("create"); return task(input.id, { title: input.title }); },
      remove: async () => { order.push("remove"); return true; },
      complete: async () => { order.push("complete"); return task("new", { status: "done" }); },
      update: async (_id, body) => { order.push("update"); return task("new", { title: body.title }); },
    });
    const created = new MutationObserver(cache, writes.create).mutate({ id: "new", title: "Plan", dueDate: null });
    await new Promise(resolve => setTimeout(resolve, 0));
    const draft = cache.getQueryData<TodayDto>(today)!.tasks.find(row => row.id === "new")!;
    const others = [
      new MutationObserver(cache, writes.update).mutate({ id: "new", details: { ...details, updatedAt: "" } }),
      new MutationObserver(cache, writes.complete).mutate({ task: draft, operationId: TAP }),
      new MutationObserver(cache, writes.remove).mutate(draft),
    ];
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(order).toEqual([]);
    release();
    await Promise.all([created, ...others]);
    expect(order[0]).toBe("create");
    expect([...order].sort()).toEqual(["complete", "create", "remove", "update"]);
    expect(cache.getQueryData<TodayDto>(today)!.tasks.map(row => row.id)).toEqual(["a", "b"]);
  });

  it("deletes optimistically and treats a task already gone after a retry as deleted", async () => {
    let calls = 0;
    const { cache, writes } = setup({ remove: async () => { calls += 1; if (calls === 1) throw new AccountTransportError("SAVE_FAILED"); return false; } });
    const removed = await new MutationObserver(cache, writes.remove).mutate(task("a", { dueDate: local(4) }));
    expect(removed).toBe(false);
    expect(calls).toBe(2);
    expect(cache.getQueryData<TodayDto>(today)).toMatchObject({ openCount: 1, tasks: [{ id: "b" }] });
  });
});

describe("task write controls", () => {
  const data = { openCount: 1, tasks: [task("now", { title: "Plan", dueDate: local(4, 9) })] };
  it("activates the completion checkbox, delete and composer only when writes are wired", () => {
    const inert = render(createElement(TodayView, { state: { status: "success", error: null, data }, onRetry: noop, now }));
    expect(inert).toContain('aria-disabled="true"');
    expect(inert).not.toContain('role="checkbox"');
    const live = render(createElement(TodayView, {
      state: { status: "success", error: null, data }, onRetry: noop, now,
      actions: { complete: noop, remove: noop }, composer: createElement(Composer, { dueDate: () => local(4), onCreate: async () => {} }),
    }));
    expect(live).toContain('aria-label="Complete Plan"');
    expect(live).toContain('aria-label="Delete Plan"');
    expect(live).not.toContain("could not be saved");
    expect(live).toMatch(/<button type="button" class="composer">/);
  });

  it("opens the composer with a title input filed to Today or the Inbox", () => {
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const todayForm = render(createElement(Composer, { startOpen: true, dueDate: () => midnight.toISOString(), onCreate: async () => {} }));
    expect(todayForm).toContain('aria-label="Task name"');
    expect(todayForm).toContain("Today");
    expect(render(createElement(Composer, { startOpen: true, dueDate: () => null, onCreate: async () => {} }))).toContain("Inbox");
  });
});

describe("task editor", () => {
  it("reads and writes dates in the viewer's zone, keeping all-day tasks untimed", () => {
    expect(dateInputValue(local(31, 23, 30))).toBe("2026-10-31");
    expect(timeInputValue(local(4))).toBe("");
    expect(timeInputValue(local(4, 9, 5))).toBe("09:05");
    expect(timeInputValue(local(4), false)).toBe("00:00");
    expect(localInstant("2026-10-04")).toBe(local(4));
    expect(localInstant("2026-10-04", "14:30")).toBe(local(4, 14, 30));
    expect(dateInputValue(localInstant("2026-03-29"))).toBe("2026-03-29");
  });

  it("maps recurrences to the legacy presets and describes anything else", () => {
    expect(repeatChoice(null)).toBe("none");
    expect(repeatChoice({ n: 1, unit: "week", basedOn: "scheduled", until: null })).toBe("weekly");
    expect(repeatChoice({ n: 1, unit: "day", basedOn: "completed", until: null })).toBe("custom");
    expect(repeatChoice({ n: 1, unit: "month", basedOn: "scheduled", until: local(31) })).toBe("custom");
    expect(repeatLabel({ n: 3, unit: "day", basedOn: "completed", until: local(31) })).toBe("Every 3 days after completion until 31 Oct 2026");
    expect(repeatLabel({ n: 1, unit: "year", basedOn: "scheduled", until: null })).toBe("Every year");
  });

  it("opens with the task's details, schedule and a kept custom repeat", () => {
    const html = render(createElement(TaskEditor, {
      task: task("t", { title: "Plan", description: "Notes", priority: 2, dueDate: local(5, 9), dueDateEnd: local(5, 10, 30), deadline: local(9), recurrence: { n: 2, unit: "week", basedOn: "scheduled", until: null }, updatedAt: "v1" }),
      onSave: async () => {}, onClose: noop,
    }));
    for (const fragment of ['role="dialog"', ">Plan</textarea>", ">Notes</textarea>", "09:00-10:30</span>", 'aria-label="Deadline: 9 Oct 2026"', 'aria-label="Every 2 weeks"', 'aria-label="Priority: Priority 2"', ">Save</button>"]) {
      expect(html).toContain(fragment);
    }
    const allDay = render(createElement(TaskEditor, { task: task("t", { dueDate: local(5), recurrence: { n: 1, unit: "day", basedOn: "scheduled", until: null } }), onSave: async () => {}, onClose: noop }));
    expect(allDay).not.toContain("09:00");
    expect(allDay).toContain(`aria-label="${repeatLabel({ n: 1, unit: "day", basedOn: "scheduled", until: null })}"`);
    expect(render(createElement(TaskEditor, { task: task("t"), onSave: async () => {}, onClose: noop }))).toContain('aria-label="Add date"');
  });

});

describe("treeOrder matches the previous (quadratic) definition", () => {
  const reference = <T extends { id: string; parentId: string | null }>(tasks: T[]): T[] => {
    const ids = new Set(tasks.map(task => task.id));
    const seen = new Set<string>();
    const visit = (task: T): T[] => {
      if (seen.has(task.id)) return [];
      seen.add(task.id);
      return [task, ...tasks.filter(child => child.parentId === task.id).flatMap(visit)];
    };
    return tasks.filter(task => !task.parentId || !ids.has(task.parentId)).flatMap(visit);
  };
  it("on random lists with nesting, orphans and cycles", () => {
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let round = 0; round < 200; round++) {
      const size = 1 + Math.floor(random() * 40);
      const list = Array.from({ length: size }, (_, i) => ({ id: `t${i}`, parentId: null as string | null }));
      // Parents: none, another task in the list (cycles possible), or one outside it (an orphan).
      for (const task of list) { const pick = random(); task.parentId = pick < 0.4 ? null : pick < 0.9 ? `t${Math.floor(random() * size)}` : "outside"; }
      list.sort(() => random() - 0.5);
      expect(treeOrder(list).map(task => task.id)).toEqual(reference(list).map(task => task.id));
    }
  });
});

describe("completedByDay", () => {
  it("groups completed tasks by local day, latest first, and names today", async () => {
    const { completedByDay } = await import("./tasks");
    const at = (iso: string, id: string) => ({ id, completedAt: iso, status: "done" }) as never;
    const now = new Date(2026, 11, 6, 20);
    const days = completedByDay([at(new Date(2026, 11, 1, 9).toISOString(), "a"), at(new Date(2026, 11, 6, 9).toISOString(), "b"), at(new Date(2026, 11, 6, 18).toISOString(), "c"), { id: "open", completedAt: null } as never], now);
    expect(days.map(day => day.heading)).toEqual(["6 Dec · Today · Sunday", "1 Dec · Tuesday"]);
    expect(days[0]!.tasks.map(task => task.id)).toEqual(["c", "b"]);
  });
});
