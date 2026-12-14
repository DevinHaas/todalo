import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient } from "@tanstack/react-query";
import { AccountTransportError } from "./errors";
import { MemoryRouter } from "react-router";
import { Composer, ComposerChoices, CustomRepeatDialog, priorityOptions } from "./composer";
import { ProjectView } from "./project-views";
import { DatePicker, confirmOnEnter } from "./date-sheet";
import { TaskEditor } from "./views";
import type { TaskDto } from "./tasks";
import { browserSettingsTransport, settingsKeys, settingsMutations, type SettingsTransport } from "./settings";
import { SmartDatesSetting } from "./settings-views";

const render = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(node);
const noop = () => {};

describe("smart quick add composer", () => {
  it("renders the highlight backdrop, date pill and legacy Inbox pill", () => {
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const html = render(createElement(Composer, { startOpen: true, dueDate: () => midnight.toISOString(), onCreate: async () => {} }));
    expect(html).toContain('class="quick-add-backdrop" aria-hidden="true"');
    expect(html).toContain('aria-label="Date: Today"');
    expect(html).toContain('aria-label="Clear date"');
    expect(html).toContain("Inbox");
    // A schedule slot keeps its time range and label.
    const slot = render(createElement(Composer, { startOpen: true, destination: "Fri 16 Oct", dueDate: () => new Date(2026, 9, 16, 9).toISOString(), dueDateEnd: () => new Date(2026, 9, 16, 10).toISOString(), onCreate: async () => {} }));
    expect(slot).toContain('aria-label="Date: Fri 16 Oct 09:00-10:00"');
    expect(render(createElement(Composer, { startOpen: true, dueDate: () => null, onCreate: async () => {} }))).toContain('aria-label="Date: No Date"');
  });

  it("offers a custom project dropdown (not a native select) and the chips, with no more-actions button", () => {
    const choices = { projects: [{ id: "work", name: "Work" }, { id: "errands", name: "Errands" }], labels: [{ id: "design", name: "Design" }] };
    const html = render(createElement(ComposerChoices.Provider, { value: choices }, createElement(Composer, { startOpen: true, dueDate: () => null, projectId: "work", sectionId: "doing", placement: { edge: "bottom" }, onCreate: async () => {} })));
    expect(html).toContain('aria-label="Project: Work"');
    expect(html).not.toContain("<select");
    expect(html).not.toContain('aria-label="Additional actions"');
    expect(html).toContain('aria-label="More options"');
    expect(html).toContain('aria-label="Deadline: none"');
    expect(html).toContain('aria-label="Priority: Priority 4 — normal"');
    expect(html).toContain(">Priority<");
    expect(html).toContain('aria-label="Position: bottom"');
    // An insert next to a task has no top/bottom toggle; projects still loading keep the composer's own.
    const insert = render(createElement(Composer, { startOpen: true, dueDate: () => null, projectId: "work", placement: { edge: "below", anchorId: "t" }, onCreate: async () => {} }));
    expect(insert).not.toContain("Position:");
    expect(insert).toContain('aria-label="Project: This project"');
  });

  it("inline: the compact Todoist row (title, one line of chips, close and send), description behind +", () => {
    const html = render(createElement(Composer, { startOpen: true, dueDate: () => null, onCreate: async () => {} }));
    expect(html).toContain('class="dialog quick-add inline-quick-add"');
    expect(html).not.toContain('aria-label="Description"');
    for (const gone of ["Add description", "Cancel", "Attachment", ">Add task<"]) expect(html).not.toContain(gone);
    expect(html).toContain('class="chip chip-icon" disabled="" aria-label="Reminders"');
    expect(html).toContain('aria-label="Close"');
  });

  it("quick add: chips, Inbox chip, and Ramble (empty) with no description/Cancel/Add task text buttons", () => {
    const html = render(createElement(MemoryRouter, null, createElement(Composer, { variant: "modal", dueDate: () => new Date(new Date().setHours(0, 0, 0, 0)).toISOString(), onCreate: async () => {} })));
    expect(html).toContain('class="composer-form quick"');
    for (const name of ["More options", "Date: Today", "Clear date", "Deadline: none", "Priority: Priority 4 — normal", "Project: Inbox", "Close", "Open Ramble"]) expect(html).toContain(`aria-label="${name}"`);
    for (const chip of [">Deadline<", ">Priority<", 'aria-label="Reminders"']) expect(html).toContain(chip);
    for (const gone of ["Add description", "Cancel", "Attachment", ">Add task<", 'type="submit"']) expect(html).not.toContain(gone);
  });

  it("offers priority choices with colored flags, highest first", () => {
    expect(priorityOptions.map(option => option.value)).toEqual([1, 2, 3, 4]);
    expect(priorityOptions[0]!.label).toBe("Priority 1 — highest");
    expect(render(createElement("div", null, priorityOptions[0]!.icon))).toContain('data-priority="1"');
  });

  it("activates Add task in every project section", () => {
    const work = { id: "work", name: "Work", color: null } as never;
    const props = { state: { status: "success" as const, data: { project: work, sections: [{ id: "doing", projectId: "work", name: "Doing", sortOrder: 0 }], tasks: [] }, error: null }, onRetry: noop, write: { pending: false } };
    const html = render(createElement(MemoryRouter, null, createElement(ProjectView, { ...props, onCreate: async () => {} } as never)));
    expect(html.match(/<button type="button" class="composer">/g)).toHaveLength(2);
    expect(render(createElement(MemoryRouter, null, createElement(ProjectView, props as never)))).toContain('<span class="composer" aria-disabled="true">');
  });

  it("shows Save and add above/below in the editor only when it can insert", () => {
    const task = { id: "t", title: "Plan", description: null, status: "todo", priority: 4, projectId: "work", sectionId: null, parentId: null, dueDate: null, dueDateEnd: null, deadline: null, completedAt: null, labelIds: [], recurrence: null, updatedAt: "2026-10-20T00:00:00.000Z" } as unknown as TaskDto;
    const html = render(createElement(TaskEditor, { task, onSave: async () => {}, onClose: noop, onInsert: noop }));
    expect(html).toContain('data-insert="above"');
    expect(html).toContain(">Save and add below<");
    expect(render(createElement(TaskEditor, { task, onSave: async () => {}, onClose: noop }))).not.toContain("Save and add");
  });

  it("opens the legacy custom repeat dialog seeded from the current rule", () => {
    const html = render(createElement(CustomRepeatDialog, { recurrence: { n: 3, unit: "week", basedOn: "completed", until: new Date(2026, 11, 31) }, onClose: noop, onConfirm: noop }));
    for (const fragment of ["Custom repeat", 'value="3"', 'aria-label="Repeat unit: weeks"', 'aria-pressed="true">Completed date', 'aria-pressed="true">On date', 'value="2026-12-31"']) {
      expect(html).toContain(fragment);
    }
  });
});

describe("account settings", () => {
  const respond = (status: number, body?: unknown) => {
    const calls: RequestInit[] = [];
    const fetcher = (async (_path: string, init: RequestInit) => { calls.push(init); return new Response(body === undefined ? null : JSON.stringify(body), { status }); }) as unknown as typeof fetch;
    return { calls, transport: browserSettingsTransport(fetcher) };
  };

  it("reads and saves only the allow-listed preference with the shared error codes", async () => {
    const read = respond(200, { settings: { smartDateRecognition: false, userId: "bob" } });
    expect(await read.transport.get()).toEqual({ smartDateRecognition: false, shareEventTitles: false });
    expect(read.calls[0]).toMatchObject({ method: "GET", credentials: "same-origin", cache: "no-store" });
    const save = respond(200, { settings: { smartDateRecognition: true, shareEventTitles: false } });
    await save.transport.update({ smartDateRecognition: true, shareEventTitles: true });
    expect(save.calls[0]).toMatchObject({ method: "PATCH", body: '{"smartDateRecognition":true,"shareEventTitles":true}' });
    await expect(respond(401).transport.get()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(respond(500).transport.get()).rejects.toMatchObject({ code: "SETTINGS_UNAVAILABLE" });
    await expect(respond(500).transport.update({ smartDateRecognition: true, shareEventTitles: false })).rejects.toMatchObject({ code: "SAVE_FAILED" });
    await expect(respond(200, { settings: {} }).transport.get()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("flips the cached setting at once and rolls it back when the save fails", async () => {
    const cache = new QueryClient();
    const key = settingsKeys.settings("alice");
    expect(key).toEqual(["user", "alice", "settings"]);
    cache.setQueryData(key, { smartDateRecognition: true, shareEventTitles: false });
    const failing: SettingsTransport = { get: async () => ({ smartDateRecognition: true, shareEventTitles: false }), update: async () => { throw new AccountTransportError("SAVE_FAILED"); } };
    const { update } = settingsMutations(failing, cache, "alice");
    const snapshot = await update.onMutate({ smartDateRecognition: false, shareEventTitles: false });
    expect(cache.getQueryData(key)).toEqual({ smartDateRecognition: false, shareEventTitles: false });
    update.onError(new AccountTransportError("SAVE_FAILED"), { smartDateRecognition: false, shareEventTitles: false }, snapshot);
    expect(cache.getQueryData(key)).toEqual({ smartDateRecognition: true, shareEventTitles: false });
    expect(update.retry(0, new AccountTransportError("SAVE_FAILED"))).toBe(true);
    expect(update.retry(0, new AccountTransportError("INVALID_INPUT"))).toBe(false);
  });

  it("shows the setting, a loading state and a retryable load failure", () => {
    const props = { onRetry: noop, onChange: noop, pending: false, error: null };
    expect(render(createElement(SmartDatesSetting, { ...props, state: { status: "success", data: { smartDateRecognition: true, shareEventTitles: false }, error: null } }))).toMatch(/role="switch"[^>]*checked=""/);
    expect(render(createElement(SmartDatesSetting, { ...props, state: { status: "success", data: { smartDateRecognition: false, shareEventTitles: false }, error: null } }))).not.toContain("checked");
    expect(render(createElement(SmartDatesSetting, { ...props, state: { status: "pending", error: null } }))).toContain("Loading preferences");
    const failed = render(createElement(SmartDatesSetting, { ...props, state: { status: "error", error: new Error("x") } }));
    expect(failed).toContain("Your preferences could not be loaded.");
    expect(failed).toContain("Try again");
    expect(render(createElement(SmartDatesSetting, { ...props, error: "Your changes could not be saved. Try again. The setting was not changed.", state: { status: "success", data: { smartDateRecognition: true, shareEventTitles: false }, error: null } }))).toContain('role="alert"');
  });
});

describe("date picker", () => {
  const fields = (date: string, start = "") => ({ date, start, end: "", recurrence: null });
  it("shows no date, no selected day and an Add time button until a date is set", () => {
    const empty = render(createElement(DatePicker, { popover: true, label: "No Date", value: fields(""), onChange: noop, close: noop }));
    expect(empty).toContain(">No date<");
    expect(empty).toContain(">Add time<");
    expect(empty).not.toContain('aria-label="Start time"');
    expect(empty).not.toContain('aria-pressed="true"');
    expect(empty).toContain("data-today"); // today is still marked, just not picked
    const set = render(createElement(DatePicker, { popover: true, label: "16 Oct 09:00", value: fields("2026-10-16", "09:00"), onChange: noop, close: noop }));
    expect(set).toContain('aria-label="Start time"');
    expect(set).toContain('value="09:00"');
    expect(set).not.toContain(">Add time<");
  });

  it("Enter in a field confirms and closes instead of submitting the composer's form", () => {
    let closed = 0;
    const press = (key: string, tagName: string) => {
      const event = { key, target: { tagName }, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
      confirmOnEnter(() => closed++)(event as never);
      return event;
    };
    expect(press("Enter", "INPUT")).toMatchObject({ prevented: true, stopped: true });
    expect(closed).toBe(1);
    // Buttons keep Enter as a click; other keys pass through.
    expect(press("Enter", "BUTTON")).toMatchObject({ prevented: false, stopped: false });
    expect(press("a", "INPUT")).toMatchObject({ prevented: false });
    expect(closed).toBe(1);
  });
});
