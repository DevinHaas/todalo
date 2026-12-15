import { invoke, isTauri } from "@tauri-apps/api/core";
import { queryOptions, type MutationOptions, type QueryClient, type QueryFilters } from "@tanstack/react-query";
import { change, optimistic, type Write } from "./optimistic";
import type { DestinationsDto, SectionDto } from "../../../packages/server/src/project-dto";
import type { TaskOrganizationInput } from "../../../packages/server/src/organization-input";
import { AccountTransportError, nativeAccountError } from "./errors";
import { projectKeys, type ProjectDetailDto } from "./projects";
import { taskChanges, taskKeys, type TaskDto } from "./tasks";
import { taskTree, validateTaskParent } from "../../../packages/db/src/task-parent-validation";

export type { DestinationsDto, SectionDto };
/** One task's move (project + section) or parent change, with the copy it started from. */
export type TaskOrganization = TaskOrganizationInput;
/** What the user chose: a destination (Inbox is `projectId: null`) or a parent (null un-nests). */
export type OrganizationChange = { projectId: string | null; sectionId: string | null } | { parentId: string | null };

export interface OrganizationTransport {
  destinations(): Promise<DestinationsDto>;
  /** null when the project is missing or not the signed-in user's; projectId null adds an Inbox section. */
  createSection(projectId: string | null, name: string, after?: string | null): Promise<SectionDto | null>;
  /** null when the section is missing or not the signed-in user's. */
  renameSection(id: string, name: string): Promise<SectionDto | null>;
  /** false when the section is missing or not the signed-in user's (already gone). */
  removeSection(id: string): Promise<boolean>;
  /** null when the task, destination or parent is missing or not the user's; TASK_CHANGED when edited elsewhere. */
  organize(id: string, change: TaskOrganization): Promise<TaskDto | null>;
}

/** The project path ID that adds an Inbox section (api project-routes INBOX). */
const INBOX = "inbox";

export function browserOrganizationTransport(fetcher: typeof fetch = fetch): OrganizationTransport {
  async function request<T>(method: string, path: string, body?: unknown): Promise<T | null> {
    let response: Response;
    try {
      // Same-origin cookie session; the API also checks Origin on writes.
      response = await fetcher(path, {
        method, credentials: "same-origin", cache: "no-store",
        ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
    } catch { throw new AccountTransportError("CONNECTION_FAILED"); }
    if (response.status === 401) throw new AccountTransportError("UNAUTHENTICATED");
    if (response.status === 404) return null;
    if (response.status === 400) throw new AccountTransportError("INVALID_INPUT");
    if (response.status === 412) throw new AccountTransportError("TASK_CHANGED");
    if (!response.ok) throw new AccountTransportError(method === "GET" ? "TASKS_UNAVAILABLE" : "SAVE_FAILED");
    try { return await response.json() as T; }
    catch { throw new AccountTransportError("INVALID_RESPONSE"); }
  }
  return {
    destinations: async () => {
      const destinations = await request<DestinationsDto>("GET", "/api/v1/destinations");
      if (!destinations) throw new AccountTransportError("TASKS_UNAVAILABLE");
      return destinations;
    },
    createSection: async (projectId, name, after) => (await request<{ section: SectionDto }>("POST", `/api/v1/projects/${encodeURIComponent(projectId ?? INBOX)}/sections`, after === undefined ? { name } : { name, after }))?.section ?? null,
    renameSection: async (id, name) => (await request<{ section: SectionDto }>("PATCH", `/api/v1/sections/${encodeURIComponent(id)}`, { name }))?.section ?? null,
    removeSection: async (id) => (await request<{ id: string }>("DELETE", `/api/v1/sections/${encodeURIComponent(id)}`)) !== null,
    organize: async (id, change) => (await request<{ task: TaskDto }>("PATCH", `/api/v1/tasks/${encodeURIComponent(id)}`, change))?.task ?? null,
  };
}

export function organizationTransport(): OrganizationTransport {
  if (!isTauri()) return browserOrganizationTransport();
  const command = async <T,>(name: string, args?: Record<string, unknown>): Promise<T> => {
    try { return await invoke<T>(name, args); }
    catch (error) { throw nativeAccountError(error); }
  };
  // One fixed native command per operation; Rust attaches the Keychain bearer.
  return {
    destinations: () => command<DestinationsDto>("destinations"),
    createSection: async (projectId, name, after) => (await command<{ section: SectionDto } | null>("create_section", after === undefined ? { projectId: projectId ?? INBOX, name } : { projectId: projectId ?? INBOX, name, position: { after } }))?.section ?? null,
    renameSection: async (id, name) => (await command<{ section: SectionDto } | null>("rename_section", { id, name }))?.section ?? null,
    removeSection: async (id) => (await command<{ id: string } | null>("delete_section", { id })) !== null,
    organize: async (id, change) => (await command<{ task: TaskDto } | null>("organize_task", { id, change }))?.task ?? null,
  };
}

export interface Organize { task: TaskDto; change: OrganizationChange }
/** A new section; `after` places it after that section (null: first), absent appends. */
export interface NewSection { projectId: string | null; name: string; after?: string | null }

/** Same convention as taskKeys: every key starts with ["user", userId]. */
export const organizationKeys = {
  destinations: (userId: string) => ["user", userId, "destinations"] as const,
};

export const organizationQueries = (transport: OrganizationTransport) => ({
  destinations: (userId: string) => queryOptions({ queryKey: organizationKeys.destinations(userId), queryFn: () => transport.destinations() }),
});

// Same retry rule as task edits: a move or parent change is recognised by the
// values it already wrote, so an unclear failure may be repeated.
const retry = (failures: number, error: unknown) => failures < 2 && error instanceof AccountTransportError && (error.code === "CONNECTION_FAILED" || error.code === "SAVE_FAILED");
const retryDelay = (failures: number) => 300 * 2 ** failures;

/**
 * Section and hierarchy writes, optimistic (optimistic.ts): the section or
 * the moved task shows at once and a failure takes back only that change. A
 * move also changes carried sub-tasks, and a section delete un-sections its
 * tasks, so both then refresh every cached task, project and Today read.
 */
export function organizationMutations(transport: OrganizationTransport, cache: QueryClient, userId: string) {
  const user = taskKeys.user(userId);
  const tasksChanged: QueryFilters[] = [{ queryKey: taskKeys.today(userId) }, { queryKey: [...user, "task"] }, { queryKey: [...user, "project"] }];
  // An Inbox section (projectId null) lives only in the destinations read (the Inbox page's sections).
  const sectionsChanged = (projectId: string | null): QueryFilters[] => [...projectId ? [{ queryKey: projectKeys.detail(userId, projectId) }] : [], { queryKey: organizationKeys.destinations(userId) }];
  const sections = (projectId: string | null, edit: (sections: SectionDto[]) => SectionDto[]) => {
    const mine = (list: SectionDto[]) => { const others = list.filter(section => section.projectId !== projectId); return [...others, ...edit(list.filter(section => section.projectId === projectId))]; };
    return [
      ...projectId ? [change<ProjectDetailDto | null | undefined>(projectKeys.detail(userId, projectId), data => data && { ...data, sections: edit(data.sections) })] : [],
      change<DestinationsDto | undefined>(organizationKeys.destinations(userId), data => data && { ...data, sections: mine(data.sections) }),
    ];
  };
  const organized = optimistic<Organize, TaskDto>(cache, {
    apply: ({ task, change }) => taskChanges(userId, tasks => tasks.map(item => item.id === task.id ? { ...item, ...change } : item)),
    reconcile: (moved) => taskChanges(userId, tasks => tasks.map(item => item.id === moved.id ? moved : item)),
    refresh: () => tasksChanged,
  });
  const draft = ({ projectId, name }: NewSection): SectionDto => ({ id: `draft-section-${projectId}-${name}`, projectId, name });
  // `after` places it (after that section, first for null); absent appends, as legacy shows it until the refresh.
  const placed = (list: SectionDto[], input: NewSection) => {
    const at = input.after === undefined ? list.length : input.after === null ? 0 : list.findIndex(item => item.id === input.after) + 1 || list.length;
    return [...list.slice(0, at), draft(input), ...list.slice(at)];
  };
  return {
    createSection: {
      mutationFn: async ({ projectId, name, after }: NewSection) => {
        const section = await transport.createSection(projectId, name, after);
        if (!section) throw new AccountTransportError("PROJECT_NOT_FOUND");
        return section;
      },
      ...optimistic<NewSection, SectionDto>(cache, {
        apply: (input) => sections(input.projectId, list => placed(list, input)),
        reconcile: (section, input) => sections(input.projectId, list => list.map(item => item.id === draft(input).id ? section : item)),
        refresh: ({ projectId }) => sectionsChanged(projectId),
      }),
      meta: { action: ({ name }: { name: string }) => `add the section "${name}"` },
    } satisfies MutationOptions<SectionDto, Error, NewSection, Write>,
    renameSection: {
      mutationFn: async ({ section, name }: { section: SectionDto; name: string }) => {
        const renamed = await transport.renameSection(section.id, name);
        if (!renamed) throw new AccountTransportError("PROJECT_NOT_FOUND");
        return renamed;
      },
      retry, retryDelay,
      ...optimistic<{ section: SectionDto; name: string }, SectionDto>(cache, {
        apply: ({ section, name }) => sections(section.projectId, list => list.map(item => item.id === section.id ? { ...item, name } : item)),
        refresh: ({ section }) => sectionsChanged(section.projectId),
      }),
      meta: { action: ({ section }: { section: SectionDto }) => `rename the section "${section.name}"` },
    } satisfies MutationOptions<SectionDto, Error, { section: SectionDto; name: string }, Write>,
    removeSection: {
      mutationFn: (section: SectionDto) => transport.removeSection(section.id),
      retry, retryDelay,
      ...optimistic<SectionDto>(cache, {
        apply: (section) => [...sections(section.projectId, list => list.filter(item => item.id !== section.id)),
          ...taskChanges(userId, tasks => tasks.map(task => task.sectionId === section.id ? { ...task, sectionId: null } : task))],
        refresh: (section) => [...sectionsChanged(section.projectId), ...tasksChanged],
      }),
      meta: { action: (section: SectionDto) => `delete the section "${section.name}"` },
    } satisfies MutationOptions<boolean, Error, SectionDto, Write>,
    organize: {
      // `updatedAt` from the copy the user acted on, so another device's change is never overwritten.
      mutationFn: async ({ task, change }: Organize) => {
        const moved = await transport.organize(task.id, { ...change, updatedAt: task.updatedAt ?? "" });
        if (!moved) throw new AccountTransportError("TASK_NOT_FOUND");
        return moved;
      },
      retry, retryDelay,
      ...organized,
      onSuccess: (moved: TaskDto, input: Organize, write?: Write) => { organized.onSuccess(moved, input, write); cache.setQueryData(taskKeys.task(userId, moved.id), moved); },
      meta: { action: ({ task, change }: Organize) => "parentId" in change ? (change.parentId ? `nest "${task.title}"` : `un-nest "${task.title}"`) : `move "${task.title}"` },
    } satisfies MutationOptions<TaskDto, Error, Organize, Write>,
  };
}

/**
 * Parents a task may nest under: open tasks of the same collection that pass
 * the server's rules (no cycles, the moved subtree within MAX_SUBTASK_DEPTH).
 */
export function parentCandidates(task: TaskDto, tasks: TaskDto[]): TaskDto[] {
  const tree = taskTree(tasks);
  return tasks.filter(item => item.id !== task.id && item.status !== "done" && item.projectId === task.projectId && fits(task, item.id, tree));
}

function fits(task: TaskDto, parentId: string, tree: ReturnType<typeof taskTree>) {
  try { validateTaskParent({ userId: "", taskId: task.id, parentId }, tree); return true; }
  catch { return false; }
}
