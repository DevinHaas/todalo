import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import { defaultProjectDisplay } from "../../../packages/server/src/project-dto";
import { reorderTasks } from "./bulk";
import { attachStore, begin, optimisticWrite, settle, writing } from "./optimistic";
import { projectMutations } from "./projects";
import { openStore, type Store, type StoreReads } from "./store";
import { openDisk } from "./store-disk";
import { letGoOfStores, storeReads, storeRows } from "./store-views";
import { rememberSyncEngine, switchSyncEngine, syncEngineOn, wipeStore } from "./sync-engine";
import { createSync, type SyncDelta } from "./sync";
import { taskChanges, taskKeys, taskMutations, type NewTask, type TaskDto, type TaskTransport, type TodayDto } from "./tasks";

const V = (minute: number) => `2026-12-21T10:${String(minute).padStart(2, "0")}:00.000Z`;
const task = (id: string, extra: Partial<TaskDto> = {}): TaskDto => ({
  id, title: id, description: null, status: "todo", priority: 4, projectId: null, sectionId: null, parentId: null, dueDate: null, dueDateEnd: null,
  deadline: null, completedAt: null, labelIds: [], recurrence: null, updatedAt: V(0), commentCount: 0, sortOrder: 0, ...extra,
});
const project = { id: "p", name: "Work", color: null, description: null, favorite: false, archived: false, display: defaultProjectDisplay };
const label = { id: "l", name: "Home", color: null, favorite: false };
const delta = ({ deleted, ...extra }: Omit<Partial<SyncDelta>, "deleted"> & { deleted?: Partial<SyncDelta["deleted"]> } = {}): SyncDelta => ({
  cursor: "20", full: false, tasks: [], projects: [], labels: [], filters: [], comments: [], changed: [], ...extra,
  deleted: { task: [], project: [], label: [], filter: [], comment: [], ...deleted },
});
const deferred = <T,>() => { let resolve!: (value: T) => void, reject!: (error: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const settle10 = () => new Promise(resolve => setTimeout(resolve, 10));

let server: TaskDto[];
let cache: QueryClient;
const reads: StoreReads = {
  today: async () => ({ tasks: server, openCount: 0 }),
  projects: async () => [{ ...project, completedCount: 3, openCount: 1 }],
  metadata: async () => ({ labels: [label], filters: [] }),
};
const open = (userId = "u") => openStore({ userId, reads, cache });
const titles = (store: Store) => Object.fromEntries([...store.tasks.values()].map(row => [row.id, row.title]));
beforeEach(async () => {
  letGoOfStores();
  cache = new QueryClient();
  server = [task("a"), task("b")];
  wipeStore();
  await settle10();
});

describe("the kept copy", () => {
  it("starts from what was kept, with its cursor, and without the project counts", async () => {
    const first = await open();
    expect(first.cursor).toBeNull();
    await first.snapshot("10");
    await first.apply(delta({ tasks: [task("c")], deleted: { task: ["a"] } }), "10");
    const again = await open();
    expect(again.cursor).toBe("20");
    expect(titles(again)).toEqual({ b: "b", c: "c" });
    expect(again.projects.get("p")).toMatchObject(project);
    expect(again.projects.get("p")).not.toHaveProperty("openCount");
    expect(again.labels.get("l")).toMatchObject(label);
  });

  it("is never another user's, and signing out deletes it while a tab still has it open", async () => {
    const store = await open();
    await store.snapshot("10");
    expect((await open("other")).cursor).toBeNull();
    wipeStore();
    await settle10();
    expect((await open()).cursor).toBeNull();
    // The tab that had it open goes on in memory and brings nothing back.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await store.apply(delta({ tasks: [task("c")] }), "10");
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    expect(store.has("c")).toBe(true);
    expect((await open()).cursor).toBeNull();
  });

  it("takes another tab's delta only when it leaves no gap and goes no further back", async () => {
    const disk = await openDisk("u");
    const kept = async () => { const all = await disk.load(); return [all!.cursor, all!.tasks.map(row => row.id).sort().join()]; };
    await disk.replace({ tasks: [task("a")], projects: [], labels: [] }, "30");
    await disk.merge({ rows: { tasks: [task("gap")] } }, "31", "40");
    await disk.merge({ rows: { tasks: [task("old")] } }, "10", "29");
    expect(await kept()).toEqual(["30", "a"]);
    await disk.merge({ rows: { tasks: [task("b")] } }, "20", "40");
    expect(await kept()).toEqual(["40", "a,b"]);
  });

  it("drops tasks that left the recent window, for good", async () => {
    const disk = await openDisk("u");
    const done = (days: number) => ({ status: "done" as const, completedAt: new Date(Date.now() - days * 86_400_000).toISOString() });
    await disk.replace({ tasks: [task("open"), task("fresh", done(2)), task("old", done(40)), task("child", { ...done(40), parentId: "open" })], projects: [], labels: [] }, "1");
    for (const _ of [1, 2]) expect((await disk.load())!.tasks.map(row => row.id).sort()).toEqual(["child", "fresh", "open"]);
  });

  it("works in memory when nothing can be kept", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = await openStore({ userId: "u", reads, cache, disk: Promise.reject(new Error("private mode")) });
    await store.snapshot("10");
    await store.apply(delta({ tasks: [task("c")] }), "10");
    expect(Object.keys(titles(store)).sort()).toEqual(["a", "b", "c"]);
    warn.mockRestore();
  });
});

describe("screens on the store", () => {
  const today = () => cache.getQueryData<TodayDto>(taskKeys.today("u"))!;
  const shown = () => today().tasks.map(row => row.title);
  const pull = vi.fn(async () => {});
  let store: Store;
  beforeEach(async () => {
    pull.mockClear();
    server = [task("a", { sortOrder: 1 }), task("b", { sortOrder: 5 }), task("c", { sortOrder: 9 })];
    store = await open(); await store.snapshot("10"); await store.attach(pull);
  });
  /** Every list of titles Today showed, in order. */
  const watch = () => { const seen = [shown().join()]; cache.getQueryCache().subscribe(() => { const now = shown().join(); if (seen.at(-1) !== now) seen.push(now); }); return seen; };
  const rename = (id: string, title: string, answer: Promise<TaskDto>) => {
    const edit = (row: Partial<TaskDto>) => taskChanges("u", tasks => tasks.map(item => item.id === id ? { ...item, ...row } : item));
    return optimisticWrite(cache, edit({ title }), () => answer, [], edit);
  };

  it("shows a change at once, goes straight to the server's row, and keeps the other rows as they are", async () => {
    const seen = watch(), answer = deferred<TaskDto>(), b = today().tasks[1];
    const write = rename("a", "mine", answer.promise);
    expect(shown()).toEqual(["mine", "b", "c"]);
    answer.resolve(task("a", { title: "Mine", updatedAt: V(1), sortOrder: 1 }));
    await write; await settle10();
    expect(seen).toEqual(["a,b,c", "mine,b,c", "Mine,b,c"]);
    expect(today().tasks[1]).toBe(b);
    expect(today().tasks[0]).toEqual(task("a", { title: "Mine", updatedAt: V(1), sortOrder: 1 }));
    expect(pull).toHaveBeenCalledOnce();
  });

  it("keeps a confirmed change while a slower write is open, and a failure takes back only its own", async () => {
    const seen = watch(), slow = deferred<TaskDto>();
    const other = rename("b", "slow", slow.promise);
    await rename("a", "mine", Promise.resolve(task("a", { title: "mine", updatedAt: V(1), sortOrder: 1 })));
    await settle10();
    slow.reject(new Error("TASK_CHANGED"));
    await expect(other).rejects.toThrow("TASK_CHANGED");
    await settle10();
    expect(seen).toEqual(["a,b,c", "a,slow,c", "mine,slow,c", "mine,b,c"]);
  });

  it("a later write to the same task stays when the earlier one fails", async () => {
    const seen = watch(), bad = deferred<TaskDto>(), good = deferred<TaskDto>();
    const first = rename("a", "one", bad.promise), second = rename("a", "two", good.promise);
    bad.reject(new Error("no"));
    await expect(first).rejects.toThrow("no");
    good.resolve(task("a", { title: "two", updatedAt: V(1), sortOrder: 1 }));
    await second; await settle10();
    expect(seen).toEqual(["a,b,c", "one,b,c", "two,b,c"]);
  });

  it("creates where the server will put it, and deletes without a ghost", async () => {
    const seen = watch();
    const mutations = taskMutations({ create: async (input: NewTask) => task(input.id, { title: input.title, sortOrder: 2, updatedAt: V(1) }), remove: async () => true } as unknown as TaskTransport, cache, "u");
    const run = <V,>(options: unknown, input: V) => new MutationObserver<unknown, Error, V>(cache, options as never).mutate(input);
    await run(mutations.create, { id: "n", title: "n", dueDate: null, placement: { edge: "below", anchorId: "a" } });
    await settle10();
    expect(seen).toEqual(["a,b,c", "a,n,b,c"]);
    await run(mutations.remove, today().tasks.find(row => row.id === "n")!);
    await settle10();
    expect(seen).toEqual(["a,b,c", "a,n,b,c", "a,b,c"]);
  });

  it("moves rows by number, and takes the server's numbers once they are read", async () => {
    const seen = watch();
    await optimisticWrite(cache, taskChanges("u", tasks => reorderTasks(tasks, "c", "a", "before")), async () => {});
    await settle10();
    expect(seen).toEqual(["a,b,c", "c,a,b"]);
    // The server counts an old task that isn't here, and only says what it renumbered.
    await store.apply(delta({ tasks: [task("c", { sortOrder: 0 })] }), "10");
    expect(today().tasks.map(row => row.sortOrder)).toEqual([0, 1, 5]);
    expect(seen).toHaveLength(2);
  });

  it("answers project, label and list pages from the rows, with older history on the side", async () => {
    const long = { status: "done" as const, completedAt: "2026-01-01T10:00:00.000Z" };
    await store.apply(delta({ tasks: [task("w", { projectId: "p", labelIds: ["l"] }), task("d", { projectId: "p", status: "done", completedAt: new Date().toISOString() })] }), "10");
    const transport = { ...reads, today: vi.fn(reads.today), project: async () => ({ project, sections: [], tasks: [task("w", { projectId: "p" }), task("d", { projectId: "p", status: "done", completedAt: new Date().toISOString() }), task("old", { projectId: "p", ...long })] }),
      label: vi.fn(async (_id: string, _before?: string) => ({ label, tasks: [task("old", { labelIds: ["l"], ...long })] })),
      filter: async () => ({ filter: { id: "f", name: "Mine", color: null, favorite: false, query: "@Home", definition: null }, tasks: [] }) };
    const views = storeReads({ tasks: transport as never, projects: transport as never, metadata: transport as never, cache, sections: async () => [] });
    const ids = (rows: TaskDto[] | undefined) => rows?.map(row => row.id);
    const label1 = new QueryObserver(cache, views.metadata.label("u", "l"));
    expect(ids(label1.getCurrentResult().data?.tasks)).toEqual(["w"]); // before the server answers
    const answered = await cache.fetchQuery(views.metadata.label("u", "l"));
    expect([ids(answered?.tasks), ids(answered?.older)]).toEqual([["w"], ["old"]]);
    expect(transport.label.mock.calls[0]![1]).toBeTruthy();
    expect(ids((await cache.fetchQuery(views.projects.detail("u", "p")))?.tasks)).toEqual(["d", "w", "old"]);
    expect((await cache.fetchQuery(views.projects.list("u")))[0]).toMatchObject({ completedCount: 3, openCount: 1 });
    expect(ids((await cache.fetchQuery(views.metadata.filter("u", "f")))?.tasks)).toEqual(["w"]);
    // One change reaches every page; a deleted recent task is no older history.
    await store.apply(delta({ tasks: [task("w", { projectId: "p" })], deleted: { task: ["d"] } }), "20");
    expect(ids(cache.getQueryData<{ tasks: TaskDto[] }>(["user", "u", "project", "p"])?.tasks)).toEqual(["w", "old"]);
    expect(ids(cache.getQueryData<{ tasks: TaskDto[] }>(["user", "u", "metadata", "label", "l"])?.tasks)).toEqual([]);
    expect(ids(cache.getQueryData<{ tasks: TaskDto[] }>(["user", "u", "metadata", "filter", "f"])?.tasks)).toEqual([]);
    await cache.fetchQuery({ ...views.tasks.today("u"), staleTime: 0 });
    expect(transport.today).not.toHaveBeenCalled();
    expect(pull).toHaveBeenCalledOnce();
  });

  it("adds a project to the sidebar at once and swaps in the server's", async () => {
    cache.setQueryData(["user", "u", "projects"], await reads.projects());
    const made = deferred<unknown>(), names = () => cache.getQueryData<{ id: string; name: string }[]>(["user", "u", "projects"])!.map(row => `${row.id}:${row.name}`);
    const create = projectMutations({ create: () => made.promise } as never, cache, "u").create({ name: "Zoo" });
    expect(names()).toEqual(["p:Work", expect.stringMatching(/^draft-project-\d+:Zoo$/)]);
    made.resolve({ ...project, id: "z", name: "Zoo" });
    await create; await settle10();
    expect(names()).toEqual(["p:Work", "z:Zoo"]);
    expect(store.projects.get("z")).not.toHaveProperty("openCount");
  });

  it("a change it can't show doesn't stop the write", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await optimisticWrite(cache, taskChanges("u", () => { throw new Error("bug"); }), async () => 1)).toBe(1);
    expect(warn).toHaveBeenCalled();
    expect(writing(cache)).toBe(false);
    expect(shown()).toEqual(["a", "b", "c"]);
    warn.mockRestore();
  });

  it("lets go when the user signs out, and doesn't come back late", async () => {
    const late = await open();
    letGoOfStores(); attachStore(cache, undefined); cache.clear();
    await late.attach(pull);
    await store.apply(delta({ tasks: [task("x")] }), "10");
    expect(storeRows("u")).toBeUndefined();
    expect(cache.getQueryCache().getAll()).toEqual([]);
  });
});

describe("fed by the live sync", () => {
  const syncing = async (answers: (since: string | null) => SyncDelta | Promise<SyncDelta>) => {
    const asked: (string | null)[] = [];
    const store = await open();
    const sync = createSync({ transport: { changes: async since => { asked.push(since); return answers(since); } }, cache, userId: "u", opening: Promise.resolve(store) });
    return { store, sync, asked };
  };

  it("reads everything once, then only changes; the next start goes on from the kept cursor", async () => {
    const today = vi.spyOn(reads, "today");
    const answers = (since: string | null) => since === null ? delta({ cursor: "10", full: true }) : delta({ cursor: String(Number(since) + 1), tasks: [task(`t${since}`)] });
    const one = await syncing(answers);
    await one.sync.pull(); await one.sync.pull(); await settle10();
    expect(one.asked).toEqual([null, "10"]);
    const two = await syncing(answers);
    await two.sync.pull();
    expect(two.asked).toEqual(["11"]);
    expect(Object.keys(titles(two.store)).sort()).toEqual(["a", "b", "t10", "t11"]);
    expect(today).toHaveBeenCalledOnce();
    today.mockRestore();
  });

  it("does not move the cursor when the full read fails", async () => {
    const { sync, asked, store } = await syncing(since => delta({ cursor: "10", full: since === null }));
    const today = vi.spyOn(reads, "today").mockRejectedValueOnce(new Error("offline"));
    await expect(sync.pull()).rejects.toThrow("offline");
    await sync.pull();
    expect(asked).toEqual([null, null]);
    expect(store.has("a")).toBe(true);
    today.mockRestore();
  });

  it("answers Today from the store, and a refetch of it only asks for changes", async () => {
    const today = vi.spyOn(reads, "today");
    const { sync, asked } = await syncing(since => since === null ? delta({ cursor: "10", full: true }) : delta({ cursor: "11", tasks: [task("c")] }));
    const { tasks } = storeReads({ tasks: reads as never, projects: {} as never, metadata: {} as never, cache, sections: async () => [] });
    const stop = new QueryObserver(cache, { ...tasks.today("u"), staleTime: Infinity }).subscribe(() => {});
    await sync.pull(); await settle10();
    today.mockClear();
    await sync.reload(); await settle10(); // everything is read again, Today through the pull itself
    expect(asked.slice(0, 1).concat(asked.includes("10") ? ["10"] : [])).toEqual([null, "10"]);
    expect(cache.getQueryData<TodayDto>(taskKeys.today("u"))!.tasks.map(row => row.id)).toEqual(["a", "b", "c"]);
    expect(today).toHaveBeenCalledOnce();
    stop(); today.mockRestore();
  });

  it("⌘R reads everything again, after the pull in flight", async () => {
    const { sync, asked, store } = await syncing(since => delta({ cursor: since === null ? "10" : "11", full: since === null, tasks: since === null ? [] : [task("gone")] }));
    await sync.pull();
    const pull = sync.pull();
    server = [task("only")];
    await Promise.all([pull, sync.reload()]);
    expect(asked).toEqual([null, "10", null]);
    expect(Object.keys(titles(store))).toEqual(["only"]);
  });

  it("reads again when a write was open meanwhile and the delta brings an unknown task", async () => {
    const slow = deferred<SyncDelta>();
    let calls = 0;
    const { sync, store } = await syncing(since => since === null ? delta({ cursor: "10", full: true }) : ++calls === 1 ? slow.promise : delta({ deleted: { task: ["ghost"] } }));
    await sync.pull();
    const pull = sync.pull();
    await settle10();
    const write = await begin(cache);
    slow.resolve(delta({ tasks: [task("ghost")] }));
    void settle(write);
    await pull;
    expect(calls).toBe(2);
    expect(store.has("ghost")).toBe(false);
  });

  it("keeps a newer copy over an older frame, and shows a live frame at once", async () => {
    const { sync, store } = await syncing(() => delta({ cursor: "10", full: true }));
    server = [task("a", { title: "newer", updatedAt: V(5) })];
    await sync.pull();
    await sync.apply({ tasks: [task("a", { title: "older", updatedAt: V(4) }), task("live")] });
    expect(titles(store)).toEqual({ a: "newer", live: "live" });
  });
});

describe("the engine's switch", () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); }, removeItem: (key: string) => { kept.delete(key); } });
  });

  it("changes only on a new answer, per user, and never when it can't be kept", () => {
    expect([rememberSyncEngine("u", false), rememberSyncEngine("u", true), rememberSyncEngine("u", true)]).toEqual([false, true, false]);
    expect([syncEngineOn("u"), syncEngineOn("other")]).toEqual([true, false]);
    expect(rememberSyncEngine("other", false)).toBe(false);
    expect(syncEngineOn("u")).toBe(true);
    expect([rememberSyncEngine("u", false), syncEngineOn("u")]).toEqual([true, false]);
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("full"); } });
    expect(rememberSyncEngine("u", true)).toBe(false);
  });

  it("reloads only once nothing is being written or edited", async () => {
    const steps: string[] = [];
    let busy = 2;
    await switchSyncEngine({ busy: () => { steps.push("busy?"); return busy-- > 0; }, announce: () => steps.push("announce"), reload: () => steps.push("reload"), every: 1, notice: 1 });
    expect(steps).toEqual(["busy?", "busy?", "busy?", "announce", "reload"]);
  });
});
