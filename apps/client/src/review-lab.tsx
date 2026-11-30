// Dev-only lab (review.html): the Evening review with a seeded cache and no server,
// so every step can be checked in a browser. Writes fail quietly (no backend).
import "@fontsource-variable/geist";
import "./ui/styles.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { EveningReview } from "./evening-review";
import { ritualKeys, type EveningReviewDto } from "./rituals";
import { taskKeys, type TaskDto } from "./tasks";
import { projectKeys } from "./projects";

const userId = "lab";
const at = (days: number, h = 0, m = 0) => { const date = new Date(); date.setDate(date.getDate() + days); date.setHours(h, m, 0, 0); return date.toISOString(); };
const task = (id: string, title: string, projectId: string | null, dueDate: string | null, dueDateEnd: string | null = null): TaskDto => ({
  id, title, description: null, status: "todo", priority: 4, projectId, sectionId: null, parentId: null, dueDate, dueDateEnd, deadline: null,
  completedAt: null, labelIds: [], recurrence: null, updatedAt: at(0), horizon: null, createdAt: at(-5),
});
const evening: EveningReviewDto = {
  period: at(0).slice(0, 10), status: null, ratings: [], reflection: null,
  goals: [
    { goalId: "qc", checkIns: [], completed: 2, scheduledMinutes: 150, keptMinutes: 150 },
    { goalId: "family", checkIns: [], completed: 1, scheduledMinutes: 0, keptMinutes: 0 },
    { goalId: "run", checkIns: [], completed: 0, scheduledMinutes: 0, keptMinutes: 0 },
  ],
  day: [
    { kind: "task", id: "d1", title: "Morning run", start: at(0, 8, 30), end: at(0, 9, 5), projectId: "health" },
    { kind: "event", id: "e1", title: "Team sync", start: at(0, 10), end: at(0, 10, 45), projectId: null },
    { kind: "task", id: "d2", title: "QC exercises 4 to 6", start: at(0, 11), end: at(0, 12, 40), projectId: "qc" },
    { kind: "task", id: "d3", title: "Moodle practice exam 1", start: at(0, 13, 30), end: at(0, 14, 20), projectId: "qc" },
    { kind: "task", id: "d4", title: "Write to Urgrosi", start: at(0, 17, 15), end: null, projectId: "family" },
  ],
  lastStop: { period: at(-1).slice(0, 10), items: ["Working after 21:00"] },
};
const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false }, mutations: { retry: false } } });
cache.setQueryData(ritualKeys.evening(userId), evening);
cache.setQueryData(taskKeys.today(userId), { tasks: [
  task("o1", "Book dentist", "health", at(-2)), task("o2", "Call the insurance", null, at(-1)),
  task("o3", "QC exercise 7", "qc", at(0)), task("o4", "Read chapter 5", "qc", at(0, 16), at(0, 17)),
] });
cache.setQueryData(projectKeys.list(userId), [
  { id: "qc", name: "QC", color: "#c0392b" }, { id: "health", name: "Health", color: "#3f9c5a" }, { id: "family", name: "Family", color: "#8b5cd6" },
].map(project => ({ ...project, description: null, favorite: false, archived: false, display: { layout: "list" }, completedCount: 0, openCount: 1 })));

function Lab() {
  const [open, setOpen] = useState(true);
  if (!open) return <button type="button" style={{ margin: 40 }} onClick={() => setOpen(true)}>Open the Evening review</button>;
  return <EveningReview userId={userId} period={evening.period} status={null} pending={false}
    goals={[{ goalId: "qc", title: "Pass the QC exam", color: "red" }, { goalId: "family", title: "Be there for family", color: "violet" }, { goalId: "run", title: "Run a half marathon", color: "green" }]}
    onFinish={(ratings, reflection) => { (window as unknown as { saved: unknown }).saved = { ratings, reflection }; console.info("finish", JSON.stringify({ ratings, reflection })); }}
    onSkip={() => setOpen(false)} onClose={() => setOpen(false)} />;
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={cache}><MemoryRouter><Lab /></MemoryRouter></QueryClientProvider>);
