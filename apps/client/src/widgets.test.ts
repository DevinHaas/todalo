import { describe, expect, it } from "vitest";
import { widgetSnapshot } from "./widgets";
import type { TaskDto } from "../../../packages/server/src/task-dto";

const now = new Date(2026, 10, 24, 15);
const task = (id: string, due: Date | null, extra: Partial<TaskDto> = {}) => ({
  id, title: id, description: null, status: "todo", priority: 4, projectId: null, sectionId: null, parentId: null,
  dueDate: due?.toISOString() ?? null, dueDateEnd: null, deadline: null, completedAt: null, labelIds: [], recurrence: null, updatedAt: null, ...extra,
}) as TaskDto;

describe("widgetSnapshot", () => {
  it("splits open top-level tasks into overdue and today, with local dates and times", () => {
    const snapshot = widgetSnapshot({
      tasks: [
        task("late", new Date(2026, 10, 22)),
        task("call", new Date(2026, 10, 24, 18, 30), { priority: 1 }),
        task("done", new Date(2026, 10, 24), { status: "done" }),
        task("child", new Date(2026, 10, 24), { parentId: "call" }),
        task("later", new Date(2026, 10, 26)),
      ],
      projects: [], season: null, accent: "#2f6fa6",
    }, now);
    expect(snapshot.overdue).toEqual([{ id: "late", title: "late", due: "2026-11-22", time: null, priority: 4, occurrence: new Date(2026, 10, 22).toISOString() }]);
    expect(snapshot.today).toEqual([{ id: "call", title: "call", due: "2026-11-24", time: "18:30", priority: 1, occurrence: new Date(2026, 10, 24, 18, 30).toISOString() }]);
    expect(snapshot.accent).toBe("#2f6fa6");
  });

  it("shows only a running season, goals coloured and scored", () => {
    const season = {
      id: "s", startDate: "2026-11-01", lengthDays: 56, intention: "Winter focus", endedAt: null,
      goals: [{ id: "sg", goalId: "g", title: "Ship", color: "blue", icon: "target", archived: false, tier: "primary", target: "", carriedFromId: null, baseline: null }],
      progress: { phase: "running", day: 14, length: 56, daysLeft: 42, startsIn: 0 },
      statuses: { g: { band: "on_track", score: 0.7 } },
    } as never;
    const snapshot = widgetSnapshot({ tasks: [], projects: [], season, accent: null }, now);
    expect(snapshot.season).toMatchObject({ name: "Winter focus", daysLeft: 42, progress: 0.25, goals: [{ title: "Ship", progress: 0.7 }] });
    expect(snapshot.season?.goals[0]?.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(widgetSnapshot({ tasks: [], projects: [], season: { ...(season as object), progress: { phase: "over" } } as never, accent: null }, now).season).toBeNull();
  });
});
