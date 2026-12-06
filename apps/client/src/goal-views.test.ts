import { describe, expect, it } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import type { TaskDto } from "./tasks";
import { GoalView, MilestoneToggle, type GoalTaskSlots, type MilestoneSlots } from "./goal-views";
import { milestoneTaskIds, type GoalDetailDto, type GoalDto } from "./goals";
import { MilestoneTasks } from "./task-tree";
import { TaskRow } from "./views";
import { TaskEditor } from "./task-sheet";
import { seasonRange } from "./season-views";

const render = (node: ReactNode) => renderToStaticMarkup(createElement(MemoryRouter, null, node));
const goal = (extra: Partial<GoalDto> = {}): GoalDto => ({ id: "todalo", title: "Finish Todalo", description: null, color: "teal", icon: "target", archived: false, ...extra });
const task: TaskDto = {
  id: "beta", title: "Ship beta", description: null, status: "todo", priority: 4, projectId: null, sectionId: null, parentId: null,
  dueDate: null, dueDateEnd: null, deadline: null, completedAt: null, labelIds: [], recurrence: null, updatedAt: "2026-11-06T00:00:00.000Z",
};
const page = (detail: Partial<GoalDetailDto>, season: { tier: "primary" | "secondary"; target: string } | null = null, rows?: GoalTaskSlots) => render(createElement(GoalView, {
  state: { status: "success", error: null, data: { goal: goal(), projects: [], tasks: [], milestones: [], ...detail } }, season,
  onRetry: () => undefined, onSave: async () => undefined, onArchive: () => undefined, onUnlink: () => undefined, write: { pending: false, error: null }, rows,
}));
const rows: GoalTaskSlots = { actions: { complete: () => undefined, remove: () => undefined }, projectNames: {}, onCreate: async () => undefined };
const slots = (extra: Partial<MilestoneSlots> = {}): MilestoneSlots => ({ goals: [goal()], all: [goal()], milestone: null, onChange: () => undefined, error: null, ...extra });

describe("goal page", () => {
  // The user's report: a text typed as the season target showed under the goal on the
  // season page, but the goal page said "No description yet". The target lives on the
  // season, so the goal page must show it (labelled) and keep the description separate.
  it("shows the goal's season target, labelled, apart from its description", () => {
    const html = page({}, { tier: "primary", target: "A testable version for others" });
    expect(html).toContain('aria-label="This season"');
    expect(html).toContain("This season · Primary");
    expect(html).toMatch(/data-slot="season-target"[^>]*><span[^>]*>Target<\/span>A testable version for others/);
    expect(html).toContain("Add a description");
  });

  it("shows the description itself, its icon on its colour, and no season card outside a season", () => {
    const html = page({ goal: goal({ description: "Why it matters", icon: "book-open" }) });
    expect(html).toMatch(/data-slot="goal-description"[^>]*>Why it matters<\/p>/);
    expect(html).not.toContain("Add a description");
    expect(html).not.toContain("This season");
    expect(html).toMatch(/data-slot="goal-icon"[^>]*style="background:oklch\(0.65 0.11 190\)"><svg[^>]*lucide-book-open/);
  });

  // The user's report: the goal page listed plain links (Escape then left the legacy task page) and could not add work.
  it("lists milestones and tasks as the shared task rows, each once, with Add milestone and Add task", () => {
    const html = render(createElement(MilestoneTasks.Provider, { value: new Set(["beta"]) }, createElement(GoalView, {
      state: { status: "success", error: null, data: { goal: goal(), projects: [], tasks: [task, { ...task, id: "plain", title: "Plain" }], milestones: [{ task, criteria: [], reached: false }] } },
      onRetry: () => undefined, onSave: async () => undefined, onArchive: () => undefined, onUnlink: () => undefined, write: { pending: false, error: null }, rows,
    })));
    expect(html.match(/class="task-row/g)).toHaveLength(2);
    expect(html.match(/data-task-id="beta"/g)).toHaveLength(1);
    expect(html.match(/class="milestone-mark"/g)).toHaveLength(1);
    expect(html).toContain("No criteria");
    expect(html).toContain('aria-label="Unlink Plain"');
    expect(html).toMatch(/class="composer"[^>]*>.*Add milestone<\/button>/);
    expect(html).toMatch(/class="composer"[^>]*>.*Add task<\/button>/);
  });

  it("adds nothing to an archived goal", () => {
    expect(page({ goal: goal({ archived: true }) }, null, rows)).not.toContain('class="composer"');
  });
});

describe("milestone in the task sheet", () => {
  it("explains that a milestone needs a goal when there is none", () => {
    const html = render(createElement(MilestoneToggle, { slots: slots({ goals: [], all: [] }) }));
    expect(html).toMatch(/role="switch"[^>]*disabled/);
    expect(html).toContain("Create a goal first");
  });

  // The user's report: with no goal linked the switch was dead. It now links a goal itself.
  it("stays a working switch when no goal is linked yet", () => {
    const html = render(createElement(MilestoneToggle, { slots: slots({ goals: [] }) }));
    expect(html).not.toContain("data-disabled=");
    expect(html).not.toContain("Create a goal first");
  });

  it("is a switch for the only linked goal", () => {
    expect(render(createElement(MilestoneToggle, { slots: slots() }))).toContain("Not a milestone");
    const on = render(createElement(MilestoneToggle, { slots: slots({ milestone: { goalId: "todalo", criteria: [] } }) }));
    expect(on).toMatch(/role="switch"[^>]*aria-checked="true"/);
    expect(on).toContain("for Finish Todalo");
  });

  it("lists done criteria in a collapsible section with visible, editable text and a count", () => {
    const milestone = slots({ milestone: { goalId: "todalo", criteria: [{ text: "Register", done: true }, { text: "Taper", done: false }] } });
    const html = render(createElement(TaskEditor, { task, onSave: async () => undefined, onClose: () => undefined, milestone }));
    expect(html).toContain('aria-label="Done criteria"');
    expect(html).toContain('aria-label="1 of 2 ticked"');
    expect(html).toMatch(/data-slot="criterion-text"[^>]*value="Register"|value="Register"[^>]*data-slot="criterion-text"/);
    expect(html).toContain('aria-label="New done criterion"');
    // Not a milestone: no section.
    expect(render(createElement(TaskEditor, { task, onSave: async () => undefined, onClose: () => undefined, milestone: slots() }))).not.toContain("Done criteria");
  });
});

describe("milestone flags on rows", () => {
  it("come from goal links marked as milestones", () => {
    const ids = milestoneTaskIds({ projects: [], tasks: [{ goalId: "g", taskId: "beta", milestone: true }, { goalId: "g", taskId: "plain", milestone: false }] });
    expect([...ids]).toEqual(["beta"]);
    const row = (value: ReadonlySet<string>) => render(createElement(MilestoneTasks.Provider, { value }, createElement(TaskRow, { task, now: new Date() })));
    expect(row(ids)).toContain('class="milestone-mark"');
    expect(row(new Set())).not.toContain("milestone-mark");
  });
});

describe("season range", () => {
  it.each([
    [{ startDate: "2026-01-05", lengthDays: 84 }, "5 Jan – 29 Mar 2026"],
    [{ startDate: "2026-11-07", lengthDays: 84 }, "7 Nov 2026 – 29 Jan 2027"],
  ])("%o reads %s", (season, label) => expect(seasonRange(season)).toBe(label));
});
