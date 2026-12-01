import { invoke, isTauri } from "@tauri-apps/api/core";
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { canRate, ratingFor, taskOccurrence, type EnergyRatingsDto, type EnergyValue } from "../../../packages/server/src/energy";
import { AccountTransportError, nativeAccountError } from "./errors";

export type { EnergyRatingDto, EnergyRatingsDto, EnergyValue } from "../../../packages/server/src/energy";
export { canRate, energyLabels, ratingFor, taskOccurrence } from "../../../packages/server/src/energy";

/** What a rating is for: a task's or a calendar event's current occurrence (the server picks it). */
export type EnergyTarget = { taskId: string } | { eventId: string };

/** Goals ticket 26: Energy ratings. */
export interface EnergyTransport {
  list(): Promise<EnergyRatingsDto>;
  /** `rating: null` clears it. */
  rate(target: EnergyTarget, rating: EnergyValue | null): Promise<EnergyRatingsDto>;
}

const gone = new AccountTransportError("TASK_NOT_FOUND");

export function browserEnergyTransport(fetcher: typeof fetch = fetch): EnergyTransport {
  async function request(method: string, body?: unknown): Promise<EnergyRatingsDto | null> {
    let response: Response;
    try {
      response = await fetcher("/api/v1/energy", {
        method, credentials: "same-origin", cache: "no-store",
        ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
    } catch { throw new AccountTransportError("CONNECTION_FAILED"); }
    if (response.status === 401) throw new AccountTransportError("UNAUTHENTICATED");
    if (response.status === 400) throw new AccountTransportError("INVALID_INPUT");
    if (response.status === 409) throw new AccountTransportError("ENERGY_NOT_STARTED");
    if (response.status === 404) return null;
    if (!response.ok) throw new AccountTransportError(method === "GET" ? "TASKS_UNAVAILABLE" : "SAVE_FAILED");
    try { return await response.json() as EnergyRatingsDto; }
    catch { throw new AccountTransportError("INVALID_RESPONSE"); }
  }
  return {
    list: async () => (await request("GET")) ?? { ratings: [] },
    rate: async (target, rating) => { const result = await request("PUT", { ...target, rating }); if (!result) throw gone; return result; },
  };
}

export function energyTransport(): EnergyTransport {
  if (!isTauri()) return browserEnergyTransport();
  const command = async <T,>(name: string, args?: Record<string, unknown>): Promise<T> => {
    try { return await invoke<T>(name, args); }
    catch (error) { throw nativeAccountError(error); }
  };
  // Fixed native commands; Rust attaches the Keychain bearer.
  return {
    list: () => command("energy_ratings"),
    rate: async (target, rating) => {
      const result = await command<EnergyRatingsDto | null>("rate_energy", { taskId: "taskId" in target ? target.taskId : null, eventId: "eventId" in target ? target.eventId : null, rating });
      if (!result) throw gone;
      return result;
    },
  };
}

export const energy = energyTransport();
export const energyKeys = { all: (userId: string) => ["user", userId, "energy"] as const };
export const energyQuery = (userId: string) => queryOptions({ queryKey: energyKeys.all(userId), queryFn: () => energy.list() });

/** b then e / b then d: rates the task's current occurrence (the same rating again clears it). */
export async function rateTaskEnergy(cache: QueryClient, userId: string, task: { id: string; dueDate: string | null; completedAt: string | null; status: string }, rating: EnergyValue, now = new Date()) {
  const occurrence = taskOccurrence(task);
  if (!canRate(occurrence, now, task.status === "done")) throw new AccountTransportError("ENERGY_NOT_STARTED");
  const { ratings } = await cache.fetchQuery(energyQuery(userId));
  return rateEnergy(cache, userId)({ target: { taskId: task.id }, rating, current: ratingFor(ratings, { taskId: task.id }, occurrence) });
}

/** A rating puts the list the server returns in the cache; choosing the current rating again clears it. */
export function rateEnergy(cache: QueryClient, userId: string) {
  return async ({ target, rating, current }: { target: EnergyTarget; rating: EnergyValue; current: EnergyValue | null }) => {
    const result = await energy.rate(target, rating === current ? null : rating);
    cache.setQueryData(energyKeys.all(userId), result);
    return result;
  };
}
