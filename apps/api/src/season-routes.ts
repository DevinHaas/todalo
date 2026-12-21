import { Elysia } from "elysia";
import { seasonProgress, todayIn } from "@todalo/server/season-days";
import {
  addSeasonGoalInput, endSeasonInput, startSeasonInput, toSeasonDto, toSeasonGoalDto, updateSeasonGoalInput,
  type AddSeasonGoalInput, type CurrentSeasonDto, type EndSeasonDto, type EndSeasonInput, type PastSeasonsDto, type SeasonGoalRecord, type SeasonRecord,
  type StartSeasonInput, type UpdateSeasonGoalInput,
} from "@todalo/server/season-dto";
import { seasonStatuses, type StatusInputs } from "@todalo/server/goal-status";
import { writeUser } from "./project-routes";

export interface SeasonStore {
  verify(headers: Headers): Promise<string | null>;
  allowedOrigins: ReadonlySet<string>;
  /** The one current (unended) season with its goals; null before the first. */
  current(userId: string): Promise<{ season: SeasonRecord; goals: SeasonGoalRecord[] } | null>;
  /** null while another season is current. */
  start(userId: string, input: StartSeasonInput): Promise<SeasonRecord | null>;
  /** null when the season is missing, foreign or ended, or the goal missing, foreign or archived; "exists" when already added. */
  addGoal(userId: string, seasonId: string, input: AddSeasonGoalInput): Promise<SeasonGoalRecord | "exists" | null>;
  /** null when the season is missing, foreign or ended, or the goal is not in it. */
  updateGoal(userId: string, seasonId: string, goalId: string, patch: UpdateSeasonGoalInput): Promise<SeasonGoalRecord | null>;
  /** Removes only the season-goal row; false when the season is missing, foreign or ended, or the goal is not in it. */
  removeGoal(userId: string, seasonId: string, goalId: string): Promise<boolean>;
  /** Ended seasons newest first with their goals as history. */
  past(userId: string): Promise<{ season: SeasonRecord; goals: SeasonGoalRecord[] }[]>;
  /** Atomic end and optional next start; null when the season is missing, foreign or ended, or a carried goal is not in it or archived. */
  end(userId: string, seasonId: string, input: EndSeasonInput): Promise<{
    ended: { season: SeasonRecord; goals: SeasonGoalRecord[] }; next: { season: SeasonRecord; goals: SeasonGoalRecord[] } | null;
  } | null>;
  /** Ticket 15: the Goal status inputs (links, tasks, ratings, milestones) for a season's dates. */
  statusInputs(userId: string, season: { startDate: string; lengthDays: number }): Promise<StatusInputs>;
  /** The clock for the day count (tests pin it). */
  now?: () => Date;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const NOT_FOUND = { code: "NOT_FOUND", message: "This season or goal does not exist or you do not have access to it." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;
const INVALID = { code: "INVALID_INPUT", message: "Check your entry and try again." } as const;
const SEASON_EXISTS = { code: "SEASON_EXISTS", message: "A season is already running. End it before starting another." } as const;
const GOAL_IN_SEASON = { code: "GOAL_IN_SEASON", message: "This goal is already in the season." } as const;

export const zoneOrUtc = (zone: string | null) => {
  if (!zone) return "UTC";
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return zone; } catch { return "UTC"; }
};

/** ?timeZone= of a completion; undefined (older builds, not a zone) leaves the server's own zone. */
export const zoneOfRequest = (request: Request) => {
  const zone = new URL(request.url).searchParams.get("timeZone");
  return zone && zoneOrUtc(zone) === zone ? zone : undefined;
};

// Same envelope and ownership rules as goal-routes.ts; the day count is in the
// timezone the client sends (?timeZone=), like the import preview.
export function createSeasonRoutes(store: SeasonStore) {
  const writer = (request: Request) => writeUser(store, request);
  const now = store.now ?? (() => new Date());

  return new Elysia({ prefix: "/api/v1" })
    .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .onError(({ code, status }) => code === "PARSE" ? status(400, INVALID) : undefined)
    .get("/seasons/current", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      const current = await store.current(userId);
      if (!current) return { season: null } satisfies CurrentSeasonDto;
      const zone = zoneOrUtc(new URL(request.url).searchParams.get("timeZone"));
      const clock = now(), today = todayIn(zone, clock);
      const { season, goals } = current;
      // One round trip for the season page, the goal page and the sidebar: every active goal's status comes along.
      const statuses = seasonStatuses({
        ...season, today, now: clock, zone, goalIds: goals.filter(goal => !goal.archivedAt).map(goal => goal.goalId), inputs: await store.statusInputs(userId, season),
      });
      return { season: { ...toSeasonDto(season, goals), progress: seasonProgress(season.startDate, season.lengthDays, today), statuses } } satisfies CurrentSeasonDto;
    })
    .get("/seasons/past", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      return { seasons: (await store.past(userId)).map(({ season, goals }) => toSeasonDto(season, goals)) } satisfies PastSeasonsDto;
    })
    .post("/seasons", async ({ request, body, status }) => {
      const userId = await writer(request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = startSeasonInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      const season = await store.start(userId, input.data);
      return season ? status(201, { season: toSeasonDto(season, []) }) : status(409, SEASON_EXISTS);
    })
    .post("/seasons/:id/goals", async ({ request, params, body, status }) => {
      const userId = await writer(request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = addSeasonGoalInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      const row = await store.addGoal(userId, params.id, input.data);
      if (row === "exists") return status(409, GOAL_IN_SEASON);
      return row ? status(201, { goal: toSeasonGoalDto(row) }) : status(404, NOT_FOUND);
    })
    // Tier changes and moved targets; the target text is replaced, not versioned.
    .patch("/seasons/:id/goals/:goalId", async ({ request, params, body, status }) => {
      const userId = await writer(request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = updateSeasonGoalInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      const row = await store.updateGoal(userId, params.id, params.goalId, input.data);
      return row ? { goal: toSeasonGoalDto(row) } : status(404, NOT_FOUND);
    })
    .delete("/seasons/:id/goals/:goalId", async ({ request, params, status }) => {
      const userId = await writer(request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      return await store.removeGoal(userId, params.id, params.goalId) ? { goalId: params.goalId } : status(404, NOT_FOUND);
    })
    // Ends the season (its goals stay as history) and starts the next with the carried goals, all or nothing.
    .post("/seasons/:id/end", async ({ request, params, body, status }) => {
      const userId = await writer(request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = endSeasonInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      const result = await store.end(userId, params.id, input.data);
      if (!result) return status(404, NOT_FOUND);
      const { ended, next } = result;
      return { ended: toSeasonDto(ended.season, ended.goals), next: next && toSeasonDto(next.season, next.goals) } satisfies EndSeasonDto;
    });
}
