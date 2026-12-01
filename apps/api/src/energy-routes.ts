import { Elysia } from "elysia";
import { ENERGY_LIST_DAYS, canRate, energyInput, taskOccurrence, type EnergyRatingDto, type EnergyRatingsDto, type EnergySubject, type EnergyValue } from "@todalo/server/energy";
import { writeUser } from "./project-routes";

export interface EnergyStore {
  verify(headers: Headers): Promise<string | null>;
  allowedOrigins: ReadonlySet<string>;
  /** Null when the user has no such task. */
  task(userId: string, id: string): Promise<{ dueDate: Date | null; completedAt: Date | null; status: string } | null>;
  /** Null when the user has no such event. */
  event(userId: string, id: string): Promise<{ start: Date } | null>;
  save(userId: string, subject: EnergySubject, rating: EnergyValue | null, at: Date): Promise<void>;
  list(userId: string, since: Date): Promise<EnergyRatingDto[]>;
  now?: () => Date;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;
const INVALID = { code: "INVALID_INPUT", message: "Check your entry and try again." } as const;
const NOT_FOUND = { code: "NOT_FOUND", message: "This task or event is no longer there." } as const;
const NOT_STARTED = { code: "NOT_STARTED", message: "Rate it once it has started or is done." } as const;

/**
 * Goals ticket 26: Energy ratings. The server picks the occurrence (a task's
 * due date or completion, an event's start) so a rating always lands on the
 * one the user sees; one that has not started yet is refused.
 */
export function createEnergyRoutes(store: EnergyStore) {
  const now = store.now ?? (() => new Date());
  const list = async (userId: string): Promise<EnergyRatingsDto> =>
    ({ ratings: await store.list(userId, new Date(now().getTime() - ENERGY_LIST_DAYS * 86_400_000)) });

  return new Elysia({ prefix: "/api/v1" })
    .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .onError(({ code, status }) => code === "PARSE" ? status(400, INVALID) : undefined)
    .get("/energy", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      return list(userId);
    })
    .put("/energy", async ({ request, body, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = energyInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      const at = now();
      let subject: EnergySubject;
      if ("taskId" in input.data) {
        const task = await store.task(userId, input.data.taskId);
        if (!task) return status(404, NOT_FOUND);
        const occurrence = taskOccurrence(task);
        if (!canRate(occurrence, at, task.status === "done")) return status(409, NOT_STARTED);
        subject = { taskId: input.data.taskId, occurrence: occurrence! };
      } else {
        const event = await store.event(userId, input.data.eventId);
        if (!event) return status(404, NOT_FOUND);
        if (!canRate(event.start, at)) return status(409, NOT_STARTED);
        subject = { eventId: input.data.eventId, occurrence: event.start };
      }
      await store.save(userId, subject, input.data.rating, at);
      return list(userId);
    });
}
