import type { QueryClient, QueryFilters, QueryKey } from "@tanstack/react-query";

/**
 * Optimistic writes, one shared pattern for every mutation.
 *
 * A write patches every cached read it affects at once (`begin`), then either
 * keeps its patch with the server's result applied on top (`commit`), or
 * takes back exactly its own patch (`rollback`). Each affected read is tracked
 * as a base value plus the patches ("layers") of the writes still open on it,
 * so undoing one write re-applies the others' patches instead of restoring a
 * snapshot that would wipe them. Reads are refetched only once no write is in
 * flight (`settle`), so a refetch can't drop another write's pending patch.
 */
export interface Change {
  filters: QueryFilters;
  /** Gets the cached value (possibly null); returns the patched value. Must not mutate it. */
  patch: (data: any, key: QueryKey) => unknown;
  /** The same change on the sync engine's rows (store.ts), when it runs. */
  rows?: RowEdit;
  /** The read is derived from those rows while the engine runs: this patch is for the query caches alone. */
  derived?: boolean;
}
export interface RowEdit { table: "tasks" | "projects" | "labels"; edit: (rows: any[]) => any[] }
/**
 * The sync engine's side of a write (store.ts): shows the edits at once; then keeps them with the
 * server's rows on top (`commit`), or takes back exactly them (`rollback`).
 */
export interface StoreWrites {
  begin(edits: RowEdit[]): { commit(edits: RowEdit[]): void; rollback(): void };
  /** No write is open any more: the server may have changed more than its answers said. */
  settled(): void;
}
/** A change to one exact query key. */
export const change = <T,>(queryKey: QueryKey, patch: (data: T) => T): Change => ({ filters: { queryKey, exact: true }, patch });

interface Layer { patches: Map<string, (data: unknown) => unknown>; done: boolean }
interface Entry { key: QueryKey; base: unknown; layers: Layer[]; last: unknown }
interface Book { entries: Map<string, Entry>; inflight: number; begun: number; stale: QueryFilters[]; idle: (() => void)[]; store?: StoreWrites }
/** An open write, returned by `begin` (TanStack: the onMutate context). */
export interface Write { cache: QueryClient; layer: Layer; stored?: ReturnType<StoreWrites["begin"]>; settled?: boolean }

const books = new WeakMap<QueryClient, Book>();
const book = (cache: QueryClient) => {
  let found = books.get(cache);
  if (!found) books.set(cache, found = { entries: new Map(), inflight: 0, begun: 0, stale: [], idle: [] });
  return found;
};
/** The sync engine takes over the reads derived from its rows (undefined: it lets go). Only while no write is open (`idle`). */
export const attachStore = (cache: QueryClient, store: StoreWrites | undefined) => { book(cache).store = store; };
/** The changes the query caches still take themselves. */
export const cacheChanges = (cache: QueryClient, changes: Change[]) => book(cache).store ? changes.filter(change => !change.derived) : changes;
const rowEdits = (changes: Change[]) => changes.flatMap(change => change.rows ?? []);
const dataOf = (cache: QueryClient, hash: string) => cache.getQueryCache().get(hash)?.state.data;

function rebuild(cache: QueryClient, hash: string, entry: Entry) {
  const value = entry.layers.reduce((data, layer) => { const patch = layer.patches.get(hash); return patch ? patch(data) : data; }, entry.base);
  cache.setQueryData(entry.key, value);
  entry.last = dataOf(cache, hash);
  forget(cache, hash, entry);
}
// Once every write on a read has finished, its current value is simply the new base.
const forget = (cache: QueryClient, hash: string, entry: Entry) => { if (entry.layers.every(layer => layer.done)) book(cache).entries.delete(hash); };

function track(cache: QueryClient, layer: Layer, changes: Change[]) {
  const { entries } = book(cache);
  const touched = new Set<string>();
  for (const { filters, patch } of changes) for (const query of cache.getQueryCache().findAll(filters)) {
    const data = query.state.data;
    if (data === undefined) continue; // never loaded: nothing to show yet
    const hash = query.queryHash, key = query.queryKey;
    let entry = entries.get(hash);
    // Something outside this book (a refetch) replaced the read: it is the new base.
    if (!entry || entry.last !== data) entries.set(hash, entry = { key, base: data, layers: [], last: data });
    // ponytail: a read whose shape a patch doesn't expect is left as it is; the settle refetch fixes it.
    const safe = (value: unknown) => { try { return patch(value, key); } catch { return value; } };
    const earlier = layer.patches.get(hash);
    layer.patches.set(hash, earlier ? (value) => safe(earlier(value)) : safe);
    if (!entry.layers.includes(layer)) entry.layers.push(layer);
    touched.add(hash);
  }
  for (const hash of touched) rebuild(cache, hash, entries.get(hash)!);
}

/** Starts a write: cancels in-flight reads of what it changes, then patches them. */
export async function begin(cache: QueryClient, changes: Change[] = []): Promise<Write> {
  const state = book(cache);
  state.inflight++; state.begun++;
  const layer: Layer = { patches: new Map(), done: false };
  const edits = rowEdits(changes);
  const stored = edits.length ? state.store?.begin(edits) : undefined;
  const cached = cacheChanges(cache, changes);
  await Promise.all(cached.map(({ filters }) => cache.cancelQueries(filters)));
  track(cache, layer, cached);
  return { cache, layer, stored };
}

/** The write failed: take back exactly its patch, keeping every other open write's. */
export function rollback({ cache, layer, stored }: Write) {
  layer.done = true;
  const { entries } = book(cache);
  for (const hash of layer.patches.keys()) {
    const entry = entries.get(hash);
    const index = entry ? entry.layers.indexOf(layer) : -1;
    if (!entry || index < 0 || dataOf(cache, hash) !== entry.last) {
      // ponytail: a refetch replaced this read mid-write, so the patch can't be peeled off; reload it instead.
      const key = cache.getQueryCache().get(hash)?.queryKey;
      if (key) void cache.invalidateQueries({ queryKey: key, exact: true });
      continue;
    }
    entry.layers.splice(index, 1);
    rebuild(cache, hash, entry);
  }
  // Last: it replaces the reads derived from its rows, which then no longer match what was tracked here.
  stored?.rollback();
}

/** The write succeeded: keep its patch, then apply the server's result (`changes`) on top of it. */
export function commit({ cache, layer, stored }: Write, changes: Change[] = []) {
  stored?.commit(rowEdits(changes));
  layer.done = true;
  track(cache, layer, cacheChanges(cache, changes));
  const { entries } = book(cache);
  for (const hash of layer.patches.keys()) { const entry = entries.get(hash); if (entry) forget(cache, hash, entry); }
}

/** Ends a write; `refresh` is refetched once no write is in flight (batched with the others'). */
export function settle(write: Write, refresh: QueryFilters[] = []): Promise<unknown> {
  const state = book(write.cache);
  if (!write.settled) { write.settled = true; state.inflight--; }
  state.stale.push(...refresh);
  if (state.inflight > 0) return Promise.resolve();
  for (const resolve of state.idle.splice(0)) resolve();
  state.store?.settled();
  const stale = state.stale.splice(0);
  const unique = [...new Map(stale.map(filters => [JSON.stringify(filters.queryKey ?? null) + String(filters.exact ?? false), filters])).values()];
  return Promise.all(unique.map(filters => write.cache.invalidateQueries(filters)));
}

/**
 * Waits until no write is in flight, as refetches do: server changes from
 * elsewhere (sync.ts) land only then, so they never replace a pending write's patch.
 * Resolves at once when idle; a caller applying changes should do so synchronously.
 */
export async function idle(cache: QueryClient): Promise<void> {
  const state = book(cache);
  while (state.inflight > 0) await new Promise<void>(resolve => state.idle.push(resolve));
}

/** Whether a write is open (begun, not yet settled). */
export const writing = (cache: QueryClient) => book(cache).inflight > 0;

/**
 * Marks the start of a server read that doesn't go through the cache (sync.ts deltas); `overlapped`
 * then says whether a write was open meanwhile, so the read may predate it (a task deleted just
 * after its create would come back) and should be read again.
 */
export function readMark(cache: QueryClient) {
  const state = book(cache), begun = state.inflight > 0 ? -1 : state.begun;
  return { overlapped: () => begun < 0 || state.begun !== begun };
}

/** The pattern as TanStack mutation callbacks: spread into the mutation's options. */
export function optimistic<V, R = unknown>(cache: QueryClient, plan: {
  apply?: (input: V) => Change[];
  reconcile?: (result: R, input: V) => Change[];
  /** `failed`: the write was refused or lost (the screen's copy may be stale). */
  refresh?: (input: V, failed: boolean) => QueryFilters[];
}) {
  return {
    onMutate: (input: V) => begin(cache, plan.apply?.(input)),
    onError: (_error: Error, _input: V, write?: Write) => { if (write) rollback(write); },
    onSuccess: (result: R, input: V, write?: Write) => { if (write) commit(write, plan.reconcile?.(result, input)); },
    // Not returned: mutateAsync resolves with the server's answer, and the follow-up refetch
    // (every read the write touched, Today included) runs behind it.
    onSettled: (_result: unknown, error: Error | null, input: V, write?: Write) => { if (write) void settle(write, plan.refresh?.(input, error !== null)); },
  };
}

/** The pattern for a plain async write (goals, seasons, projects, labels). */
export async function optimisticWrite<R>(cache: QueryClient, changes: Change[], run: () => Promise<R>, refresh: QueryFilters[] = [], reconcile?: (result: R) => Change[]): Promise<R> {
  const write = await begin(cache, changes);
  try { const result = await run(); commit(write, reconcile?.(result)); return result; }
  catch (error) { rollback(write); throw error; }
  finally { void settle(write, refresh); } // the refetch runs behind the answer
}
