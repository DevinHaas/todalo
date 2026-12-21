import { BasicIndex, createCollection, createTransaction, type SyncConfig, type Transaction } from "@tanstack/db";
import type { QueryClient } from "@tanstack/react-query";
import type { MetadataDto } from "../../../packages/server/src/metadata-input";
import type { ProjectSummaryDto } from "../../../packages/server/src/project-dto";
import type { SyncDelta } from "../../../packages/server/src/sync-delta";
import { attachStore, idle, readMark, type RowEdit, type StoreWrites } from "./optimistic";
import { openDisk, TABLES, type Disk, type RowChanges, type Rows, type Table } from "./store-disk";
import { publish, runStore, storeGeneration, storeRows, type StoreRows } from "./store-views";
import type { TaskDto, TodayDto } from "./tasks";

/**
 * The sync engine's store (ADR 0009): the user's tasks, projects and labels as TanStack DB
 * collections. sync.ts feeds it the server's changes, store-disk.ts keeps it between starts, and
 * once it is attached every screen reads it (store-views.ts) and every write shows in it at once
 * (optimistic.ts). Loaded only when the engine is on.
 */
export interface StoreReads {
  today(): Promise<TodayDto>;
  projects(): Promise<ProjectSummaryDto[]>;
  metadata(): Promise<MetadataDto>;
}

type Row = { id: string };
/** TanStack DB adds its own $ fields to the rows it hands out; the same row is always the same plain object. */
const plains = new WeakMap<object, object>();
function plain<T extends object>(row: T): T {
  let found = plains.get(row);
  if (!found) plains.set(row, found = Object.fromEntries(Object.entries(row).filter(([key]) => key[0] !== "$")));
  return found as T;
}

function table<T extends Row>(id: Table, order: (a: T, b: T) => number) {
  let sync!: Parameters<SyncConfig<T, string>["sync"]>[0];
  const rows = createCollection<T, string>({
    id: `store-${id}`, getKey: row => row.id, autoIndex: "eager", defaultIndexType: BasicIndex,
    // The store lives as long as the app, watched by a screen or not.
    gcTime: 0, startSync: true,
    sync: { rowUpdateMode: "full", sync: params => { sync = params; } },
  });
  /** What the server confirmed, without the changes still open on top of it (those are only in `rows`). */
  const confirmed = new Map<string, T>();
  return {
    rows, confirmed,
    /** As shown, and as confirmed, in the server's order. */
    shown: (): T[] => [...rows.values()].map(plain).sort(order),
    settled: (): T[] => [...confirmed.values()].sort(order),
    /** The server's rows: merged by ID, or (`snapshot`) all there are. */
    put(upserts: readonly T[], deleted: readonly string[] = [], snapshot = false) {
      if (!snapshot && !upserts.length && !deleted.length) return;
      if (snapshot) confirmed.clear();
      sync.begin({ snapshot });
      for (const value of upserts) { confirmed.set(value.id, value); sync.write({ type: snapshot ? "insert" : "update", value }); }
      for (const key of deleted) { confirmed.delete(key); sync.write({ type: "delete", key }); }
      void sync.commit();
    },
    ready: () => sync.markReady(),
  };
}

const text = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
/** Manual order, as the server's (today.ts byManualOrder). */
const manually = (a: TaskDto, b: TaskDto) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || text(a.createdAt ?? "", b.createdAt ?? "") || text(a.id, b.id);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/**
 * Edits of the task list move rows by their place in it (bulk.ts reorderTasks); the store's rows
 * carry a number instead. A project (or the Inbox) whose rows were moved is numbered through, as
 * the server does it (bulk.ts reorderTask).
 */
function numbered(before: readonly TaskDto[], after: TaskDto[]): TaskDto[] {
  const was = new Map(before.map((task, index) => [task.id, { index, projectId: task.projectId }]));
  const last = new Map<string | null, number>(), moved = new Set<string | null>();
  for (const { id, projectId } of after) {
    const place = was.get(id);
    if (!place || place.projectId !== projectId) continue;
    if (place.index < (last.get(projectId) ?? -1)) moved.add(projectId);
    last.set(projectId, place.index);
  }
  if (!moved.size) return after;
  const next = new Map<string | null, number>();
  return after.map(task => {
    if (!moved.has(task.projectId)) return task;
    const sortOrder = next.get(task.projectId) ?? 0;
    next.set(task.projectId, sortOrder + 1);
    return task.sortOrder === sortOrder ? task : { ...task, sortOrder };
  });
}

/** What an edited list changed, by reference: an edit keeps the rows it leaves alone. */
function difference<T extends Row>(before: readonly T[], after: readonly T[]) {
  const was = new Map(before.map(row => [row.id, row])), left = new Set(after.map(row => row.id));
  return { upserts: after.filter(row => was.get(row.id) !== row), deleted: before.filter(row => !left.has(row.id)).map(row => row.id) };
}

/** Counts are the sidebar's (store-views.ts projectsView), not the project's. */
const project = ({ completedCount: _done, openCount: _open, ...rest }: Rows["projects"][number] & Partial<ProjectSummaryDto>): Rows["projects"][number] => rest;

const fromDelta = (delta: SyncDelta): Required<RowChanges> => ({
  rows: { tasks: delta.tasks, projects: delta.projects, labels: delta.labels },
  deleted: { tasks: delta.deleted.task, projects: delta.deleted.project, labels: delta.deleted.label },
});

export async function openStore({ userId, reads, cache, disk: opening = openDisk(userId) }: { userId: string; reads: StoreReads; cache: QueryClient; disk?: Promise<Disk> }) {
  const generation = storeGeneration();
  const tasks = table<TaskDto>("tasks", manually), projects = table<Rows["projects"][number]>("projects", byName), labels = table<Rows["labels"][number]>("labels", byName);
  const tables = { tasks, projects, labels };
  // Without IndexedDB (private mode, a full disk) the store works in memory and reads everything at each start.
  // One failure is enough: what is kept stays complete up to its own cursor, and the next start goes on from there.
  let disk: Disk | null = null;
  const lost = (error: unknown) => { console.warn("The local store is not kept on this device", error); return disk = null; };
  disk = await opening.catch(lost);
  const kept = disk && await disk.load().catch(lost);

  // What screens read. One change to the store is one publish, however many rows and tables it touches.
  let list: TaskDto[] | undefined;
  let holding = 0, changed = false;
  const rows: StoreRows = {
    pull: () => pull(),
    tasks: () => list ??= tasks.shown(),
    task: id => { const row = tasks.rows.get(id); return row && plain(row); },
    projects: projects.shown, labels: labels.shown,
  };
  let pull: () => Promise<void> = async () => {};
  const show = () => { changed = false; if (storeRows(userId) === rows) publish(cache, userId, rows); };
  const together = <R>(run: () => R): R => { holding++; try { return run(); } finally { if (!--holding && changed) show(); } };
  const heard = () => { list = undefined; changed = true; if (!holding) show(); };
  tasks.rows.subscribeChanges(heard); projects.rows.subscribeChanges(heard); labels.rows.subscribeChanges(heard);

  const all = (rows: Rows) => together(() => {
    guessed.clear();
    tasks.put(rows.tasks, [], true); projects.put(rows.projects, [], true); labels.put(rows.labels, [], true);
    for (const name of TABLES) tables[name].ready();
  });
  /** The server's rows on top; a task read before this device's own newer write keeps the newer copy (updatedAt). */
  const merge = ({ rows, deleted }: RowChanges) => together(() => {
    const older = (task: TaskDto) => { const mine = tasks.confirmed.get(task.id)?.updatedAt; return Boolean(mine && task.updatedAt && mine > task.updatedAt); };
    tasks.put((rows.tasks ?? []).filter(task => !older(task)), deleted?.tasks);
    projects.put(rows.projects ?? [], deleted?.projects);
    labels.put(rows.labels ?? [], deleted?.labels);
  });

  // Writes still open, oldest first, each a TanStack DB transaction over the confirmed rows.
  interface Open { edits: RowEdit[]; layer: Transaction }
  const open: Open[] = [];
  /**
   * Order numbers this device worked out for rows no answer named, with the confirmed ones: the
   * server's own (it also counts tasks that aren't here) come with the next delta, which leaves out
   * the rows it didn't renumber. Those then go back, or they would drift apart from the server's.
   */
  const guessed = new Map<string, number | undefined>();
  const edited = ({ table, edit }: RowEdit, before: Row[]): Row[] => table === "tasks" ? numbered(before as TaskDto[], edit(before)) : table === "projects" ? edit(before).map(row => before.includes(row) ? row : project(row)) : edit(before);
  /** A change the store can't show must not stop the write: the pull after it brings the server's rows. */
  const guarded = (run: () => void) => { try { run(); } catch (error) { console.warn("A change doesn't show in the local store yet", error); } };
  const overlay = (edits: RowEdit[]) => {
    const layer = createTransaction({ autoCommit: false, mutationFn: async () => {} });
    layer.when("settled").catch(() => {}); // taken back; the write itself tells the user
    guarded(() => layer.mutate(() => {
      for (const edit of edits) {
        const target = tables[edit.table], before = target.shown(), { upserts, deleted } = difference<Row>(before, edited(edit, before));
        const [updates, inserts] = [upserts.filter(row => target.rows.has(row.id)), upserts.filter(row => !target.rows.has(row.id))];
        if (updates.length) (target.rows.update as (keys: string[], change: (drafts: object[]) => void) => void)(updates.map(row => row.id), drafts => drafts.forEach((draft, index) => Object.assign(draft, updates[index])));
        if (inserts.length) target.rows.insert(inserts as never);
        if (deleted.length) target.rows.delete(deleted);
      }
    }));
    return layer;
  };
  let wrote = false;
  const writes: StoreWrites = {
    begin(edits) {
      wrote = true;
      const write: Open = { edits, layer: together(() => overlay(edits)) };
      open.push(write);
      const close = () => open.splice(open.indexOf(write), 1);
      return {
        // The confirmed rows take the change first, then its layer goes: nothing jumps back in between.
        // ponytail: from the confirmed rows alone, so a write answered before an earlier one it builds
        // on (they are sent in order) shows without that one until the pull that follows.
        commit: answer => together(() => {
          for (const edit of [...edits, ...answer]) guarded(() => {
            const target = tables[edit.table], before = target.settled(), { upserts, deleted } = difference<Row>(before, edited(edit, before));
            if (edit.table === "tasks") for (const task of upserts as TaskDto[]) {
              const mine = tasks.confirmed.get(task.id);
              if (mine && mine.sortOrder !== task.sortOrder && !guessed.has(task.id)) guessed.set(task.id, mine.sortOrder);
            }
            target.put(upserts as never, deleted);
          });
          close();
          void write.layer.commit().catch(() => {});
        }),
        rollback: () => together(() => {
          const later = open.slice(open.indexOf(write) + 1);
          close();
          write.layer.rollback();
          // TanStack DB takes back later writes to the same rows too; those are still on their way.
          for (const other of later) if (other.layer.state === "failed") other.layer = overlay(other.edits);
        }),
      };
    },
    // Repeats, cascades and order are the server's: the delta brings them.
    settled() { if (wrote) { wrote = false; void pull().catch(() => {}); } },
  };

  if (kept) all(kept);

  return {
    tasks: tasks.rows, projects: projects.rows, labels: labels.rows,
    /** What the kept copy is complete up to; null when everything must be read first. */
    cursor: kept ? kept.cursor : null,

    /** Reads everything; `cursor` was taken before, so what changes meanwhile comes with the next delta. */
    async snapshot(cursor: string) {
      for (;;) {
        const mark = readMark(cache);
        const [today, list, metadata] = await Promise.all([reads.today(), reads.projects(), reads.metadata()]);
        await idle(cache);
        // A write was open meanwhile, so these reads may predate it.
        if (mark.overlapped()) continue;
        const rows: Rows = { tasks: today.tasks, projects: list.map(project), labels: metadata.labels };
        all(rows);
        await disk?.replace(rows, cursor).catch(lost);
        return;
      }
    },

    /**
     * A delta from `since`, applied at once (sync.ts waits until no write is open); then kept.
     * `after`: it was read after every write of this device, so it has their order numbers.
     */
    async apply(delta: SyncDelta, since: string, after = true) {
      const changes = fromDelta(delta);
      together(() => {
        if (after) {
          const named = new Set(delta.tasks.map(task => task.id));
          tasks.put([...guessed].flatMap(([id, sortOrder]) => { const task = tasks.confirmed.get(id); return task && !named.has(id) ? [{ ...task, sortOrder }] : []; }));
          guessed.clear();
        }
        merge(changes);
      });
      await disk?.merge(changes, since, delta.cursor).catch(lost);
    },
    /** A live frame's tasks, ahead of the delta that follows it: shown, not kept. */
    live(written: { tasks?: TaskDto[]; deleted?: string[] }) { merge({ rows: { tasks: written.tasks }, deleted: { tasks: written.deleted } }); },
    has: (id: string) => tasks.confirmed.has(id),

    /** From here on screens read the store and writes go into it; `pull` (sync.ts) asks the server for changes. */
    async attach(pulling: () => Promise<void>) {
      if (storeRows(userId) === rows) return;
      await idle(cache); // a write begun on the query caches ends there
      if (generation !== storeGeneration()) return; // signed out meanwhile
      pull = pulling;
      attachStore(cache, writes);
      runStore(userId, rows);
      show();
    },
  };
}
export type Store = Awaited<ReturnType<typeof openStore>>;
