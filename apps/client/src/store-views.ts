import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { evaluateFilter, parseFilterQuery } from "../../../packages/server/src/filter-query";
import { matchesSavedFilter, type FilterDetailDto, type LabelDetailDto, type MetadataDto, type SavedFilterDto } from "../../../packages/server/src/metadata-input";
import type { ProjectDetailDto, ProjectDto, ProjectSummaryDto, SectionDto } from "../../../packages/server/src/project-dto";
import { RECENTLY_COMPLETED_DAYS } from "../../../packages/server/src/task-dto";
import { metadataKeys, metadataQueries, type LabelDto, type MetadataTransport } from "./metadata";
import { organizationKeys } from "./organization";
import { projectKeys, projectQueries, type ProjectTransport } from "./projects";
import { openTodayCount, taskKeys, taskQueries, type TaskDto, type TaskTransport, type TodayDto } from "./tasks";

/**
 * How screens read the sync engine's store (ADR 0009). Every screen keeps its read (reads.today,
 * projectReads.detail …); with the engine running, that read is answered from the rows on this
 * device, at once, and follows every change to them (`publish`). The server still adds what the
 * device doesn't keep: sections, saved filters, project counts and older history. Without the
 * engine every read here is exactly the server's.
 */
export interface StoreRows {
  /** Brings what changed on the server (sync.ts). */
  pull(): Promise<void>;
  /** In manual order. A row stays the same object until it changes, so only changed rows render again. */
  tasks(): TaskDto[];
  task(id: string): TaskDto | undefined;
  /** By name. */
  projects(): ProjectDto[];
  labels(): LabelDto[];
}

const running = new Map<string, StoreRows>();
/** A store is let go with its user's caches; one still opening then must not come back (store.ts). */
let generation = 0;
export const storeGeneration = () => generation;
export const runStore = (userId: string, rows: StoreRows) => { running.set(userId, rows); };
export function letGoOfStores() { generation++; running.clear(); }
export const storeRows = (userId: string) => running.get(userId);

/** Tasks completed before the recent window, shown behind "Show older": `older` is only there with the engine. */
export type Older<T> = T & { older?: TaskDto[] };

/** Of the server's tasks, the older history: anything else missing here was deleted, moved on or is on its way. */
const cutoff = () => new Date(Date.now() - RECENTLY_COMPLETED_DAYS * 86_400_000).toISOString();
const olderOf = (rows: StoreRows, tasks: readonly TaskDto[] | undefined) => {
  const before = cutoff();
  // ponytail: these are the server's, so an edit or delete of one shows only once it answered.
  return (tasks ?? []).filter(task => task.status === "done" && task.completedAt !== null && task.completedAt < before && !rows.task(task.id));
};

export const todayView = (rows: StoreRows): TodayDto => { const tasks = rows.tasks(); return { tasks, openCount: openTodayCount(tasks) }; };

export function projectsView(rows: StoreRows, server: ProjectSummaryDto[] | undefined): ProjectSummaryDto[] {
  const known = new Map(server?.map(project => [project.id, project]));
  const open = new Map<string, number>();
  for (const task of rows.tasks()) if (task.projectId && task.status !== "done") open.set(task.projectId, (open.get(task.projectId) ?? 0) + 1);
  // Completed ones are counted over all time, which only the server knows.
  return rows.projects().map(project => ({ ...project, completedCount: known.get(project.id)?.completedCount ?? 0, openCount: open.get(project.id) ?? 0 }));
}

export function projectView(rows: StoreRows, id: string, server: ProjectDetailDto | null | undefined, sections: readonly SectionDto[] | undefined): ProjectDetailDto | null | undefined {
  const project = rows.projects().find(row => row.id === id) ?? server?.project;
  if (!project) return server;
  return { project, sections: server?.sections ?? (sections ?? []).filter(section => section.projectId === id), tasks: [...rows.tasks().filter(task => task.projectId === id), ...olderOf(rows, server?.tasks)] };
}

export function labelView(rows: StoreRows, id: string, server: Older<LabelDetailDto> | null | undefined): Older<LabelDetailDto> | null | undefined {
  const label = rows.labels().find(row => row.id === id) ?? server?.label;
  return label ? { label, tasks: rows.tasks().filter(task => task.labelIds.includes(id)), older: olderOf(rows, server?.older) } : server;
}

/** Evaluated here, in the viewer's zone (the server uses its own). */
export function filterView(rows: StoreRows, filter: SavedFilterDto, sections: readonly SectionDto[], older: readonly TaskDto[] | undefined, now = new Date()): Older<FilterDetailDto> {
  const all = rows.tasks(), rest = { older: olderOf(rows, older) };
  if (!filter.query) return { filter, tasks: filter.definition ? all.filter(task => matchesSavedFilter(task, filter.definition!, now)) : [], ...rest };
  const parsed = parseFilterQuery(filter.query);
  const groups = parsed.ok ? evaluateFilter(parsed.groups, all, { now, labels: rows.labels(), projects: rows.projects(), sections: [...sections] }) : [];
  const union = new Set(groups.flatMap(group => group.tasks.map(task => task.id)));
  return { filter, tasks: all.filter(task => union.has(task.id)), groups, ...rest };
}

const sectionsIn = (cache: QueryClient, userId: string) => cache.getQueryData<{ sections: SectionDto[] }>(organizationKeys.destinations(userId))?.sections;
const filterIn = (cache: QueryClient, userId: string, id: string) => cache.getQueryData<MetadataDto>(metadataKeys.list(userId))?.filters.find(filter => filter.id === id);

/** Brings every loaded read up to date with the rows (store.ts, after each change to them). */
export function publish(cache: QueryClient, userId: string, rows: StoreRows) {
  const user = taskKeys.user(userId);
  cache.setQueryData(taskKeys.today(userId), todayView(rows));
  for (const query of cache.getQueryCache().findAll({ queryKey: user })) {
    const [, , kind, a, b] = query.queryKey as string[], size = query.queryKey.length, data = query.state.data as any;
    if (!data) continue;
    const next = kind === "projects" && size === 3 ? projectsView(rows, data)
      : kind === "project" && size === 4 ? projectView(rows, a!, data, undefined)
      : kind === "metadata" && a === "list" ? { ...data, labels: rows.labels() }
      : kind === "metadata" && a === "label" ? labelView(rows, b!, data)
      : kind === "metadata" && a === "filter" ? filterView(rows, filterIn(cache, userId, b!) ?? data.filter, sectionsIn(cache, userId) ?? [], data.older)
      : undefined;
    if (next === undefined) continue;
    // The server's part is as old as it was: still due for its next read.
    const { isInvalidated, dataUpdatedAt } = query.state;
    cache.setQueryData(query.queryKey, next, { updatedAt: dataUpdatedAt });
    if (isInvalidated) query.invalidate();
  }
}

/** The reads store rows answer: each module's own, with the store's answer first and on top while it runs. */
export function storeReads({ tasks, projects, metadata, cache, sections }: { tasks: TaskTransport; projects: ProjectTransport; metadata: MetadataTransport; cache: QueryClient; sections(userId: string): Promise<SectionDto[]> }) {
  const server = { tasks: taskQueries(tasks), projects: projectQueries(projects), metadata: metadataQueries(metadata) };
  /** What the store can answer already: the screen opens with it, and still asks the server for the rest (`initialDataUpdatedAt`). */
  const first = <T,>(userId: string, view: (rows: StoreRows) => T | null | undefined) => ({
    initialData: () => { const rows = storeRows(userId); return rows && view(rows) || undefined; }, initialDataUpdatedAt: 0,
  });
  return {
    tasks: { ...server.tasks,
      today: (userId: string) => queryOptions({ queryKey: taskKeys.today(userId), ...first(userId, todayView),
        // With the engine a refetch (the poll, a failed write) asks for changes instead of the whole collection.
        queryFn: async () => { const today = await (storeRows(userId)?.pull() ?? tasks.today()), rows = storeRows(userId); return rows ? todayView(rows) : today ?? tasks.today(); } }),
    },
    projects: {
      list: (userId: string) => queryOptions({ queryKey: projectKeys.list(userId),
        queryFn: async () => { const list = await projects.projects(), rows = storeRows(userId); return rows ? projectsView(rows, list) : list; } }),
      detail: (userId: string, id: string) => queryOptions({ queryKey: projectKeys.detail(userId, id), ...first(userId, rows => projectView(rows, id, undefined, sectionsIn(cache, userId))),
        queryFn: async () => { const detail = await projects.project(id), rows = storeRows(userId); return rows && detail ? projectView(rows, id, detail, undefined)! : detail; } }),
    },
    metadata: {
      list: (userId: string) => queryOptions({ queryKey: metadataKeys.list(userId),
        queryFn: async () => { const list = await metadata.metadata(), rows = storeRows(userId); return rows ? { ...list, labels: rows.labels() } : list; } }),
      label: (userId: string, id: string) => queryOptions({ queryKey: metadataKeys.label(userId, id), ...first(userId, rows => labelView(rows, id, undefined)),
        queryFn: async (): Promise<Older<LabelDetailDto> | null> => {
          const engine = storeRows(userId), detail = await metadata.label(id, engine && cutoff()), rows = storeRows(userId);
          return rows && detail ? labelView(rows, id, { ...detail, older: detail.tasks })! : detail;
        } }),
      filter: (userId: string, id: string) => queryOptions({ queryKey: metadataKeys.filter(userId, id),
        ...first(userId, rows => { const filter = filterIn(cache, userId, id), known = sectionsIn(cache, userId); return filter && known && filterView(rows, filter, known, undefined); }),
        queryFn: async (): Promise<Older<FilterDetailDto> | null> => {
          const engine = storeRows(userId);
          const [detail, known] = await Promise.all([metadata.filter(id, engine && cutoff()), engine ? sections(userId) : []]), rows = storeRows(userId);
          return engine && rows && detail ? filterView(rows, detail.filter, known, detail.tasks) : detail;
        } }),
    },
  };
}
