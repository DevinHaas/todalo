import { Elysia } from "elysia";
import { toTaskDto, type CompletedDto, type TaskRecord } from "@todalo/server/task-dto";
import { findItems, searchQuery, searchTasks, type FindDto, type SearchDto } from "@todalo/server/search";

/** Every read is the session user's own rows; the routes never see another user's. */
export interface SearchStore {
  verify(headers: Headers): Promise<string | null>;
  /** getTasksForUser: every task of the user, sortOrder. */
  tasks(userId: string): Promise<TaskRecord[]>;
  /** getTaskTitles: every task's ID, title, place and status (Quick Find lists nothing else). */
  titles(userId: string): Promise<{ id: string; title: string; projectId: string | null; sectionId?: string | null; status: string }[]>;
  /** The user's projects by name and sections by sortOrder, name (Quick Find). */
  projects(userId: string): Promise<{ id: string; name: string }[]>;
  sections(userId: string): Promise<{ id: string; projectId: string | null; name: string }[]>;
  /** getCompletedTasks: up to `limit` completed tasks, latest first, completed before `before`. */
  completed(userId: string, before: Date | null, limit: number): Promise<TaskRecord[]>;
}

/** Reporting's page size. */
export const COMPLETED_PAGE = 200;

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;

/** Read-only legacy search: `GET /search?q=` (the /search page) and `GET /find` (Quick Find candidates). */
export function createSearchRoutes(store: SearchStore) {
  return new Elysia({ prefix: "/api/v1" })
    .onBeforeHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .get("/search", async ({ request, query, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      const q = searchQuery(query.q);
      return { query: q, tasks: searchTasks(await store.tasks(userId), q).map(toTaskDto) } satisfies SearchDto;
    })
    // Reporting: completed tasks, latest first; `before` (the last page's `next`) pages back in time.
    .get("/completed", async ({ request, query, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      const at = query.before ? new Date(query.before) : null;
      const tasks = (await store.completed(userId, at && !Number.isNaN(at.getTime()) ? at : null, COMPLETED_PAGE)).map(toTaskDto);
      return { tasks, next: tasks.length === COMPLETED_PAGE ? tasks.at(-1)!.completedAt : null } satisfies CompletedDto;
    })
    .get("/find", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      const [tasks, projects, sections] = await Promise.all([store.titles(userId), store.projects(userId), store.sections(userId)]);
      return { items: findItems(tasks, projects, sections) } satisfies FindDto;
    });
}
