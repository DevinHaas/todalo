import type { LabelDto } from "../../../packages/server/src/metadata-input";
import type { ProjectDto } from "../../../packages/server/src/project-dto";
import { recentCollection, type TaskDto } from "../../../packages/server/src/task-dto";
import { STORE_DB } from "./sync-engine";

/**
 * The store's copy on this device (IndexedDB, ADR 0009): the rows the server confirmed and the sync
 * cursor they are complete up to, always written together. Optimistic changes are never kept here.
 */

/** Raise it when a kept row's shape changes: the old copy is dropped and read again, never migrated. */
export const STORE_VERSION = 1;

export interface Rows { tasks: TaskDto[]; projects: ProjectDto[]; labels: LabelDto[] }
export type Table = keyof Rows;
export const TABLES: readonly Table[] = ["tasks", "projects", "labels"];
export interface RowChanges { rows: Partial<Rows>; deleted?: Partial<Record<Table, string[]>> }
interface Meta { userId: string; cursor: string }

export interface Disk {
  /** null: nothing kept for this user. */
  load(): Promise<(Rows & { cursor: string }) | null>;
  /** Everything, complete up to `cursor`: replaces what was kept, whoever's it was. */
  replace(rows: Rows, cursor: string): Promise<void>;
  /** What changed from `since` to `cursor`. */
  merge(changes: RowChanges, since: string, cursor: string): Promise<void>;
}

const settled = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onabort = tx.onerror = () => reject(tx.error);
});

function connect(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(STORE_DB, STORE_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name);
      for (const table of TABLES) db.createObjectStore(table, { keyPath: "id" });
      db.createObjectStore("meta");
    };
    request.onsuccess = () => {
      // Another tab signs out or runs a newer version: let go, and go on in memory until the next start.
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    // An older tab still holds the previous version: this one goes without rather than wait.
    request.onblocked = () => reject(new Error("The local store is in use by an older tab"));
  });
}

export async function openDisk(userId: string): Promise<Disk> {
  const db = await connect();
  const begin = () => {
    const tx = db.transaction([...TABLES, "meta"], "readwrite");
    return { tx, done: settled(tx), meta: tx.objectStore("meta") };
  };
  return {
    async load() {
      const { tx, done, meta } = begin();
      const kept = meta.get("sync") as IDBRequest<Meta | undefined>;
      const [tasks, projects, labels] = TABLES.map(table => tx.objectStore(table).getAll());
      let recent: TaskDto[] = [];
      // Completed tasks leave the recent window as days pass. In this transaction, so another tab's merge can't come between.
      // ponytail: a long-done task reopened later comes back without its long-done sub-tasks until the next full read.
      labels.onsuccess = () => {
        const all = tasks.result as TaskDto[];
        recent = recentCollection(all);
        const keep = new Set(recent.map(task => task.id));
        for (const task of all) if (!keep.has(task.id)) tx.objectStore("tasks").delete(task.id);
      };
      await done;
      if (kept.result?.userId !== userId) return null;
      return { tasks: recent, projects: projects.result as ProjectDto[], labels: labels.result as LabelDto[], cursor: kept.result.cursor };
    },
    async replace(rows, cursor) {
      const { tx, done, meta } = begin();
      for (const table of TABLES) {
        const store = tx.objectStore(table);
        store.clear();
        for (const row of rows[table]) store.put(row);
      }
      meta.put({ userId, cursor } satisfies Meta, "sync");
      return done;
    },
    async merge({ rows, deleted }, since, cursor) {
      const { tx, done, meta } = begin();
      const request = meta.get("sync") as IDBRequest<Meta | undefined>;
      request.onsuccess = () => {
        const kept = request.result;
        // Tabs share this copy, each with its own cursor. Only a change that overlaps what is kept and
        // reaches at least as far may land: otherwise it would leave a gap, or bring back older rows.
        if (kept?.userId !== userId || Number(since) > Number(kept.cursor) || Number(cursor) < Number(kept.cursor)) return;
        for (const table of TABLES) {
          const store = tx.objectStore(table);
          for (const row of rows[table] ?? []) store.put(row);
          for (const id of deleted?.[table] ?? []) store.delete(id);
        }
        meta.put({ userId, cursor } satisfies Meta, "sync");
      };
      return done;
    },
  };
}
