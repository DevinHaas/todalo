import { invoke, isTauri } from "@tauri-apps/api/core";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { FindDto, FindItem, SearchDto } from "../../../packages/server/src/search";
import type { CompletedDto } from "../../../packages/server/src/task-dto";
import { AccountTransportError, nativeAccountError } from "./errors";
import { taskKeys } from "./tasks";

export type { CompletedDto, FindDto, FindItem, SearchDto };
// Shared legacy rules (title-only Quick Find matching, 40 results, 200-character query).
export { matchFindItems, searchQuery } from "../../../packages/server/src/search";

export interface SearchTransport {
  search(query: string): Promise<SearchDto>;
  find(): Promise<FindDto>;
  /** Reporting: a page of completed tasks, latest first; `before` is the last page's `next`. */
  completed(before: string | null): Promise<CompletedDto>;
}

export function browserSearchTransport(fetcher: typeof fetch = fetch): SearchTransport {
  async function read<T>(path: string): Promise<T> {
    let response: Response;
    try { response = await fetcher(path, { credentials: "same-origin", cache: "no-store" }); }
    catch { throw new AccountTransportError("CONNECTION_FAILED"); }
    if (response.status === 401) throw new AccountTransportError("UNAUTHENTICATED");
    if (!response.ok) throw new AccountTransportError("TASKS_UNAVAILABLE");
    try { return await response.json() as T; }
    catch { throw new AccountTransportError("INVALID_RESPONSE"); }
  }
  return {
    search: (query) => read<SearchDto>(`/api/v1/search?${new URLSearchParams({ q: query })}`),
    find: () => read<FindDto>("/api/v1/find"),
    completed: (before) => read<CompletedDto>(`/api/v1/completed${before ? `?${new URLSearchParams({ before })}` : ""}`),
  };
}

export function searchTransport(): SearchTransport {
  if (!isTauri()) return browserSearchTransport();
  const command = async <T,>(name: string, args?: Record<string, unknown>): Promise<T> => {
    try { return await invoke<T>(name, args); }
    catch (error) { throw nativeAccountError(error); }
  };
  // Fixed read-only commands; Rust encodes the query and attaches the Keychain bearer.
  return {
    search: (query) => command<SearchDto>("search_tasks", { query }),
    find: () => command<FindDto>("quick_find"),
    completed: (before) => command<CompletedDto>("completed_tasks", { before }),
  };
}

/** Under ["user", id, "search"]; task writes invalidate it (taskMutations settle). */
export const searchKeys = {
  all: (userId: string) => [...taskKeys.user(userId), "search"] as const,
  results: (userId: string, query: string) => [...taskKeys.user(userId), "search", "results", query] as const,
  find: (userId: string) => [...taskKeys.user(userId), "search", "find"] as const,
  completed: (userId: string) => [...taskKeys.user(userId), "search", "completed"] as const,
};

export function searchQueries(transport: SearchTransport) {
  return {
    results: (userId: string, query: string) => queryOptions({ queryKey: searchKeys.results(userId, query), queryFn: () => transport.search(query) }),
    find: (userId: string) => queryOptions({ queryKey: searchKeys.find(userId), queryFn: () => transport.find() }),
    completed: (userId: string) => infiniteQueryOptions({
      queryKey: searchKeys.completed(userId), queryFn: ({ pageParam }) => transport.completed(pageParam),
      initialPageParam: null as string | null, getNextPageParam: (page: CompletedDto) => page.next,
    }),
  };
}
