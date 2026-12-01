// Home Screen widgets (src-tauri/src/widgets.rs, gen/apple/TodaloWidgets): the app hands
// the widgets a small snapshot of Today, the projects and the season whenever they change.
import { oklchToHex } from "./personalization";
import { goalColors, type GoalColor } from "../../../packages/server/src/goal-dto";
import type { TaskDto } from "../../../packages/server/src/task-dto";
import type { ProjectSummaryDto } from "../../../packages/server/src/project-dto";
import type { CurrentSeasonDto } from "../../../packages/server/src/season-dto";

/** `occurrence` is the task's due instant as the API knows it: sent back when the widget completes it. */
export interface WidgetTask { id: string; title: string; due: string | null; time: string | null; priority: number; occurrence: string | null }
export interface WidgetSnapshot {
  accent: string | null;
  today: WidgetTask[];
  overdue: WidgetTask[];
  projects: { id: string; name: string; color: string | null; count: number }[];
  season: { name: string; daysLeft: number; progress: number; goals: { title: string; color: string | null; progress: number }[] } | null;
}

const pad = (value: number) => String(value).padStart(2, "0");
const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const goalHex = (color: GoalColor) => {
  const [l, c, h] = goalColors[color].match(/[\d.]+/g)!.map(Number);
  return oklchToHex(l!, c!, h!);
};

/** What the widgets show: open top-level tasks split into overdue and today, projects by open count, the season. */
export function widgetSnapshot(input: { tasks: TaskDto[]; projects: ProjectSummaryDto[]; season: CurrentSeasonDto["season"]; accent: string | null }, now = new Date()): WidgetSnapshot {
  const today = dayKey(now);
  const open = input.tasks.filter(task => task.status !== "done" && task.parentId === null);
  const row = (task: TaskDto): WidgetTask => {
    const due = task.dueDate ? new Date(task.dueDate) : null;
    const time = due && (due.getHours() || due.getMinutes()) ? `${pad(due.getHours())}:${pad(due.getMinutes())}` : null;
    return { id: task.id, title: task.title, due: due ? dayKey(due) : null, time, priority: Math.min(4, Math.max(1, task.priority)), occurrence: task.dueDate };
  };
  const rows = open.map(row);
  const season = input.season;
  return {
    accent: input.accent,
    overdue: rows.filter(task => task.due !== null && task.due < today).slice(0, 20),
    // The Today read also carries what is coming up; the widget shows today only.
    today: rows.filter(task => task.due === today).slice(0, 20),
    projects: input.projects.filter(project => !project.archived).slice(0, 12)
      .map(project => ({ id: project.id, name: project.name, color: project.color, count: project.openCount })),
    season: season && season.progress.phase === "running" ? {
      name: season.intention?.trim() || "This season",
      daysLeft: season.progress.daysLeft,
      progress: Math.min(1, Math.max(0, season.progress.day / Math.max(1, season.progress.length))),
      goals: season.goals.filter(goal => !goal.archived).slice(0, 3)
        .map(goal => ({ title: goal.title, color: goalHex(goal.color), progress: Math.min(1, Math.max(0, season.statuses[goal.goalId]?.score ?? 0)) })),
    } : null,
  };
}
