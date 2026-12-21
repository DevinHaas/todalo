/**
 * Which store this device runs (ADR 0009): the sync engine, or the query caches alone. PostHog's
 * `sync-engine` flag decides per user, but it only answers a while after start, so the last answer
 * is kept on the device and read at once. A changed answer reloads the app: only one store ever runs.
 */
export const SYNC_ENGINE_FLAG = "sync-engine";
/** The store's IndexedDB database (store-disk.ts); named here so signing out can delete it without loading the engine. */
export const STORE_DB = "todalo-store";
const KEY = "todalo.syncEngine";

export function syncEngineOn(userId: string) {
  try { return localStorage.getItem(KEY) === userId; } catch { return false; }
}

/** Keeps the flag's answer; true when it changed what this device runs (never when it can't be kept: that would reload forever). */
export function rememberSyncEngine(userId: string, on: boolean) {
  if (on === syncEngineOn(userId)) return false;
  try { if (on) localStorage.setItem(KEY, userId); else localStorage.removeItem(KEY); } catch { return false; }
  if (!on) wipeStore();
  return on === syncEngineOn(userId);
}

/** Deletes the store's copy on this device (sign-out, engine off). Open tabs let go of it (store-disk.ts `versionchange`). */
export function wipeStore() {
  try { indexedDB.deleteDatabase(STORE_DB); } catch { /* no IndexedDB: nothing was kept */ }
}

/** Something a reload would lose: focus in a field, or an open dialog. */
export const editing = (page: Document = document) => {
  const field = page.activeElement as HTMLElement | null;
  return Boolean(field?.matches("input, textarea, select") || field?.isContentEditable || page.querySelector("[role=dialog], [role=alertdialog]"));
};

/** Reloads into the other store as soon as nothing would be lost by it. */
export async function switchSyncEngine({ busy, announce, reload, every = 1000, notice = 800 }: { busy(): boolean; announce(): void; reload(): void; every?: number; notice?: number }) {
  while (busy()) await new Promise(resolve => setTimeout(resolve, every));
  announce();
  await new Promise(resolve => setTimeout(resolve, notice));
  reload();
}
