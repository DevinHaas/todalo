import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { bindingFromEvent, contextsOverlap, defaultPreferences, effectiveBindings, validatePreferences } from "@todalo/ramble/keyboard";
import { applyMove, changesAnything, levelSlot, moveMutation, moveSlots, sidebarPlan, stepSlot, type ListOrder, type MoveGroup, type MoveSlot } from "./keyboard-move";
import { ComposerChoices } from "./composer";
import { MoveList, movePlaces } from "./move-menu";
import { taskKeys, type TaskDto } from "./tasks";

const task = (id: string, extra: Partial<TaskDto> = {}): TaskDto => ({
  id, title: id, description: null, status: "todo", priority: 4, projectId: "work", sectionId: null, parentId: null,
  dueDate: null, dueDateEnd: null, deadline: null, completedAt: null, labelIds: [], recurrence: null, updatedAt: "v1", ...extra,
});
const at = (day: string, time = "00:00") => new Date(`${day}T${time}:00`).toISOString();
/** "a", "-b" (one level in), "--c" (two). */
const group = (target: string | null, ...rows: string[]): MoveGroup => ({ target, rows: rows.map(row => ({ id: row.replace(/^-+/, ""), depth: row.match(/^-*/)![0].length })) });
const show = (slots: MoveSlot[]) => slots.map(slot => `${slot.group}:${slot.index}:${slot.depth}${slot.origin ? "*" : ""}`);
const slot = (slots: MoveSlot[], key: string) => slots[show(slots).findIndex(item => item.replace("*", "") === key)]!;
const slotsOf = (id: string, groups: MoveGroup[], tasks: TaskDto[], order: ListOrder = "manual") => moveSlots(id, groups, tasks, order);

describe("move by keyboard", () => {
  it("offers every place between the rows, as a sibling or a sub-task", () => {
    const tasks = [task("a"), task("b"), task("c")];
    const slots = slotsOf("c", [group("section:", "a", "b", "c")], tasks);
    expect(show(slots)).toEqual(["0:0:0", "0:1:0", "0:1:1", "0:2:0*", "0:2:1"]);
    expect(slot(slots, "0:0:0").plan).toMatchObject({ reorder: { anchorId: "a", position: "before" } });
    expect(slot(slots, "0:2:1").plan).toMatchObject({ organize: { parentId: "b" }, place: { projectId: "work", sectionId: null } });
    // Up keeps the level wanted where it can; right makes it a sub-task, left takes it out again.
    const origin = slot(slots, "0:2:0");
    expect(show([stepSlot(slots, origin, -1, 0)!])).toEqual(["0:1:0"]);
    expect(show([stepSlot(slots, slot(slots, "0:2:1"), -1, 1)!])).toEqual(["0:1:1"]);
    expect(show([levelSlot(slots, origin, 1)!])).toEqual(["0:2:1"]);
    expect(show([levelSlot(slots, slot(slots, "0:2:1"), -1)!])).toEqual(["0:2:0*"]);
    expect(levelSlot(slots, origin, -1)).toBeUndefined();
    expect(stepSlot(slots, origin, 1, 0)).toBeUndefined();
  });

  it("stops at two levels, counting the sub-tasks it carries", () => {
    const tasks = [task("a"), task("b", { parentId: "a" }), task("c", { parentId: "b" }), task("d"), task("e"), task("f", { parentId: "e" })];
    const rows = group("section:", "a", "-b", "--c", "d", "e", "-f");
    // d: next to c (level two) but never under it.
    expect(show(slotsOf("d", [rows], tasks)).filter(key => key.startsWith("0:3:"))).toEqual(["0:3:0*", "0:3:1", "0:3:2"]);
    // e brings f, so it fits under a (f is then level two) and not under b.
    expect(show(slotsOf("e", [rows], tasks)).filter(key => key.startsWith("0:3:"))).toEqual(["0:3:0", "0:3:1"]);
    expect(show(slotsOf("a", [rows], tasks))).toEqual(["0:0:0*", "0:1:0", "0:3:0"]);
  });

  it("changes section across groups, and the day in Today and Upcoming", () => {
    const tasks = [task("a"), task("b", { sectionId: "s" })];
    const sections = slotsOf("a", [group("section:", "a"), group("section:s", "b")], tasks);
    expect(slot(sections, "1:1:0").plan).toMatchObject({ organize: { projectId: "work", sectionId: "s" }, reorder: { anchorId: "b", position: "after" } });
    const days = [task("a", { dueDate: at("2026-12-20", "09:00") }), task("b", { dueDate: at("2026-12-22", "08:00") }), task("c", { dueDate: at("2026-12-22", "10:00") })];
    // Its 09:00 only fits between 08:00 and 10:00; Overdue (null) takes nothing.
    expect(show(slotsOf("a", [group(null, "a"), group("day:2026-12-22", "b", "c")], days, "smart")).filter(key => /^1:.:0/.test(key))).toEqual(["1:1:0"]);
    expect(slotsOf("b", [group(null, "a"), group("day:2026-12-22", "b", "c")], days, "smart").some(item => item.group === 0)).toBe(false);
  });

  it("only nests or changes group in a sorted list, and never under a done task", () => {
    expect(show(slotsOf("c", [group("section:", "a", "b", "c")], [task("a"), task("b", { status: "done" }), task("c")], "sorted"))).toEqual(["0:1:1", "0:2:0*"]);
  });

  it("drops on the sidebar's Inbox, Today and projects only", () => {
    const item = task("a", { dueDate: at("2026-12-20", "09:00") });
    expect(sidebarPlan(item, "/projects/home", "2026-12-22")).toMatchObject({ organize: { projectId: "home", sectionId: null } });
    expect(sidebarPlan(item, "/today", "2026-12-22")).toMatchObject({ day: "2026-12-22" });
    expect(changesAnything(sidebarPlan(item, "/projects/work", "2026-12-22")!)).toBe(false);
    for (const path of ["/upcoming", "/filters", "/goals/x"]) expect(sidebarPlan(item, path, "2026-12-22")).toBeNull();
  });

  it("shows the move at once and writes date, parent, order in turn, each on the version before it", async () => {
    const cache = new QueryClient();
    const tasks = [task("a"), task("b"), task("c", { sectionId: "s" })];
    cache.setQueryData(taskKeys.today("u"), { tasks, openCount: 3 });
    const calls: unknown[] = [];
    const plan = { task: tasks[2]!, day: "2026-12-22", organize: { parentId: "a" }, place: { projectId: "work", sectionId: null }, reorder: { anchorId: "b", position: "before" as const } };
    expect(applyMove(plan)(tasks).map(item => [item.id, item.parentId, item.sectionId])).toEqual([["a", null, null], ["c", "a", null], ["b", null, null]]);
    const mutation = new MutationObserver(cache, moveMutation({
      tasks: { update: async (id: string) => { calls.push(["update", id]); return { ...tasks[2]!, updatedAt: "v2" }; } },
      organization: { organize: async (id: string, change: unknown) => { calls.push(["organize", id, change]); return tasks[2]!; } },
      bulk: { reorder: async (id: string, change: unknown) => { calls.push(["reorder", id, change]); return true; } },
    } as never, cache, "u"));
    await mutation.mutate(plan);
    expect(calls).toEqual([["update", "c"], ["organize", "c", { parentId: "a", updatedAt: "v2" }], ["reorder", "c", { anchorId: "b", position: "before" }]]);
  });

  it("has the default keys, which clash with nothing", () => {
    const keys = Object.fromEntries(["pick-up", "up", "down", "out", "in", "sidebar", "drop", "cancel"].map(id => [id, effectiveBindings(`move.${id}`, defaultPreferences(), "mac")]));
    expect(keys).toEqual({ "pick-up": ["Shift+Space"], up: ["ArrowUp"], down: ["ArrowDown"], out: ["ArrowLeft"], in: ["ArrowRight"], sidebar: ["F6"], drop: ["Space"], cancel: ["Escape"] });
    expect(validatePreferences(defaultPreferences())).toEqual([]);
    expect(contextsOverlap("global", "move")).toBe(false);
    const press = (shiftKey: boolean) => bindingFromEvent({ key: " ", repeat: false, shiftKey, metaKey: false, ctrlKey: false, altKey: false });
    expect([press(true), press(false)]).toEqual(["Shift+Space", "Space"]);
  });
});

describe("the move menu", () => {
  const choices = {
    owner: { name: "Ada", image: null },
    projects: [{ id: "work", name: "Work", color: "red" }, { id: "old", name: "Old", archived: true }, { id: "home", name: "Home" }],
    sections: [{ id: "s", projectId: "work", name: "Doing" }, { id: "i", projectId: null, name: "Later" }],
  };
  it("lists Inbox, then projects with their sections, and searches both", () => {
    const names = (query?: string) => movePlaces(choices, query).map(place => `${place.nested ? "-" : ""}${place.name}`);
    expect(names()).toEqual(["Inbox", "-Later", "Work", "-Doing", "Home"]);
    expect(names("doi")).toEqual(["Work", "-Doing"]);
    expect(names("home")).toEqual(["Home"]);
  });
  it("ticks and highlights the current place", () => {
    const html = renderToStaticMarkup(createElement(ComposerChoices.Provider, { value: choices }, createElement(MoveList, { at: { projectId: "work", sectionId: "s" }, onPick() {} })));
    expect(html).toContain("My Projects");
    expect(html).toMatch(/aria-selected="true" aria-current="true"[^>]*>.*?Doing/);
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  });
});
