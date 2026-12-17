// Legacy search semantics (apps/web /search page and the Quick Find dialog).
// Pure on purpose: the legacy client dialog, the API and the QA server import it.
import type { TaskDto } from "./task-dto";

/** The /search page reads at most this much of `q` (longer input is cut, not rejected). */
export const SEARCH_QUERY_MAX = 200;
/** Quick Find lists at most this many matches. */
export const FIND_LIMIT = 40;

export const searchQuery = (value: unknown) => (typeof value === "string" ? value : "").slice(0, SEARCH_QUERY_MAX);

const folds = (text: string, query: string) => text.toLocaleLowerCase().includes(query.toLocaleLowerCase());

/** /search: case-insensitive substring of "title description", in the given (sortOrder) order. Empty matches all. */
export function searchTasks<T extends { title: string; description: string | null }>(tasks: readonly T[], query: string): T[] {
  return tasks.filter(task => folds(`${task.title} ${task.description ?? ""}`, query));
}

export interface FindItem {
  id: string; title: string; href: string; kind: "Task" | "Project" | "Section";
  /** Where it lives: "Inbox", "Project", "Project / Section" (tasks and sections; absent on older servers). */
  where?: string;
  /** A completed task. */
  done?: boolean;
}
export interface FindDto { items: FindItem[] }
/** `GET /api/v1/search?q=`: the query as applied (cut to 200) and the matches. */
export interface SearchDto { query: string; tasks: TaskDto[] }

/** Quick Find candidates in legacy order: tasks (sortOrder), projects (name), sections (sortOrder, name). */
export function findItems(
  tasks: readonly { id: string; title: string; projectId?: string | null; sectionId?: string | null; status?: string }[],
  projects: readonly { id: string; name: string }[],
  sections: readonly { id: string; projectId: string | null; name: string }[],
): FindItem[] {
  const projectNames = new Map(projects.map(project => [project.id, project.name]));
  const sectionNames = new Map(sections.map(section => [section.id, section.name]));
  const place = (projectId: string | null | undefined) => projectId ? projectNames.get(projectId) ?? "Project" : "Inbox";
  return [
    ...tasks.map(task => {
      const section = task.sectionId ? sectionNames.get(task.sectionId) : undefined;
      return { id: task.id, title: task.title, href: `/tasks/${encodeURIComponent(task.id)}`, kind: "Task" as const,
        where: section ? `${place(task.projectId)} / ${section}` : place(task.projectId), ...(task.status === "done" && { done: true }) };
    }),
    ...projects.map(project => ({ id: project.id, title: project.name, href: `/projects/${project.id}`, kind: "Project" as const })),
    ...sections.map(section => ({ id: section.id, title: section.name, href: `${section.projectId ? `/projects/${section.projectId}` : "/inbox"}#section-${section.id}`, kind: "Section" as const, where: place(section.projectId) })),
  ];
}

/** Quick Find: title-only substring match, first FIND_LIMIT; `sectionsOnly` is the "Navigate sections" mode. */
export function matchFindItems(items: readonly FindItem[], query: string, sectionsOnly = false): FindItem[] {
  return items.filter(item => (!sectionsOnly || item.kind === "Section") && folds(item.title, query)).slice(0, FIND_LIMIT);
}
