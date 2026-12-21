import { Elysia } from "elysia";
import { CoachModelError, coachErrorDto, coachProviderInfo, keyUnreadable, type CoachConfig, type CoachErrorDto, type CoachModel } from "@todalo/server/coach";
import {
  dayDraftMessages, dayDraftSchema, dayPlan, draftConflicts, draftCurrent, draftDecisionInput, draftItemInput, localParts, overflowDraft, parseDayDraft, parseWeekDraft, planAccept, planDecline, staleItems, toDraftDto,
  weekDraftMessages, weekDraftSchema, weekDraftStart, weekPlan,
  type AcceptedWrite, type DayContext, type DraftConflict, type DraftDayDto, type DraftKind, type DraftRecord, type DraftsDto, type DraftTask, type NewDraft,
} from "@todalo/server/drafts";
import { recommendationDraftMessages, recommendationWeek } from "@todalo/server/coach-recommendations";
import { withPatterns, type PatternRecord } from "@todalo/server/coach-patterns";
import { energyProfile, withEnergy, type EnergyFact } from "@todalo/server/energy";
import type { DraftRevision } from "@todalo/server/coach-chat";
import { writeUser } from "./project-routes";
import { zoneOfRequest, zoneOrUtc } from "./season-routes";

export interface DraftStore {
  verify(headers: Headers): Promise<string | null>;
  allowedOrigins: ReadonlySet<string>;
  provider(userId: string): Promise<CoachConfig | null>;
  model(config: CoachConfig): CoachModel;
  /** The tasks, season goals and links a day or week draft plans from. */
  dayContext(userId: string): Promise<DayContext>;
  /** Open drafts with every item; with `draftId` just that one (if open and the user's). */
  drafts(userId: string, draftId?: string): Promise<DraftRecord[]>;
  /** The Coach's only write: closes the open draft of the same kind and period. */
  save(userId: string, draft: NewDraft): Promise<DraftRecord>;
  /** 2026-12 interactive planning: the user adds a task to a proposal (extend) or edits a proposed one (revise). */
  extend?(userId: string, draft: DraftRecord, add: Pick<NewDraft, "summary" | "items">): Promise<DraftRecord>;
  revise?(userId: string, draft: DraftRecord, revisions: DraftRevision[]): Promise<void>;

  tasks(userId: string, ids: string[]): Promise<DraftTask[]>;
  /** Applies accepted items and records decisions atomically, then pushes the calendar. */
  resolve(userId: string, draft: DraftRecord, decision: { accepted: AcceptedWrite[]; declined: string[] }, timeZone?: string): Promise<Record<string, string> | void>;
  /** Ticket 28: the overflow answered; closes the draft when nothing else is pending. */
  settleOverflow(userId: string, draft: DraftRecord): Promise<void>;
  /** Ticket 21: the goal's Coach recommendation unless dismissed, or null. */
  recommendation(userId: string, goalId: string): Promise<string | null>;
  /** Ticket 24: the user's Patterns, sent with every draft. */
  patterns?(userId: string): Promise<PatternRecord[]>;
  /** Ticket 26: the user's Energy ratings, sent with every draft. */
  energy?(userId: string): Promise<EnergyFact[]>;
  /** The plan's project limit (members.ts projectAllowed), checked before a draft's new project is created. */
  projectAllowed?(userId: string): Promise<boolean>;
  now?: () => Date;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;
const INVALID = { code: "INVALID_INPUT", message: "Check your entry and try again." } as const;
const NO_PROVIDER = { code: "NO_PROVIDER", message: "Connect an AI provider first." } as const;
const NOT_FOUND = { code: "DRAFT_NOT_FOUND", message: "This draft is no longer open." } as const;
const NO_RECOMMENDATION = { code: "NOT_FOUND", message: "This recommendation is no longer there." } as const;
const CHANGED = { code: "TASK_CHANGED", message: "A task in this draft changed since the Coach drafted it. Draft again." } as const;
const PLAN_LIMIT = { code: "PLAN_LIMIT", message: "Free includes 5 projects. Upgrade to Pro for unlimited projects." } as const;

/**
 * Goals ticket 19: the Coach drafts today's plan (after or during the
 * Check-in); the user accepts or declines all of it or single items. Drafting
 * writes only the draft; tasks and the calendar change on accept alone.
 * Ticket 20: the same for a week (`start`: its first day), from the Weekly review.
 */
export function createDraftRoutes(store: DraftStore) {
  const now = store.now ?? (() => new Date());
  const writer = (request: Request) => writeUser(store, request);
  const zoneOf = (request: Request) => zoneOrUtc(new URL(request.url).searchParams.get("timeZone"));
  /**
   * 2026-12: where the open drafts' pending slots clash (draftConflicts), by item ID; the schedule is
   * only read when some pending change has a time slot.
   */
  async function conflictsOf(userId: string, drafts: readonly DraftRecord[], zone: string): Promise<Map<string, DraftConflict>> {
    if (!drafts.some(draft => draft.items.some(item => item.state === "pending" && item.endAt))) return new Map();
    return draftConflicts(drafts, await store.dayContext(userId), zone, now());
  }

  async function decide(request: Request, id: string, body: unknown, accept: boolean, status: (code: number, body: unknown) => unknown) {
    const userId = await writer(request);
    if (userId === "forbidden") return status(403, FORBIDDEN);
    if (!userId) return status(401, UNAUTHENTICATED);
    const input = draftDecisionInput.safeParse(body ?? {});
    if (!input.success) return status(400, INVALID);
    const [draft] = await store.drafts(userId, id);
    if (!draft) return status(404, NOT_FOUND);
    const { itemIds } = input.data;
    if (input.data.overflow) return overflow(request, userId, draft, accept, status);
    let decision: { accepted: AcceptedWrite[]; declined: string[] };
    let message: string | undefined;
    if (accept) {
      // Ticket 29: and the existing tasks sub-tasks and attachments go under.
      const ids = draft.items.flatMap(item => item.state === "pending" ? [item.taskId, item.parentId].filter((id): id is string => Boolean(id)) : []);
      const current = await store.tasks(userId, ids);
      let accepted = planAccept(draft, itemIds, current);
      if (accepted === "missing") return status(404, NOT_FOUND);
      // Ticket 30: a task changed since rejects only its change (declined); with nothing else left, the whole accept is refused.
      const stale = accepted === "changed" ? staleItems(draft, itemIds, current) : [];
      if (accepted === "changed") {
        const rest = (itemIds ?? draft.items.filter(item => item.state === "pending").map(item => item.id)).filter(id => !stale.includes(id));
        accepted = rest.length ? planAccept(draft, rest, current) : "changed";
        if (accepted === "missing") return status(404, NOT_FOUND);
        if (accepted === "changed") return status(412, CHANGED);
        message = `${stale.length === 1 ? "1 change was" : `${stale.length} changes were`} left out: ${stale.length === 1 ? "its task" : "their tasks"} changed since the Coach drafted.`;
      }
      // ponytail: one check for the draft's new projects together; a second one could pass the limit by one, like two quick creates.
      if (accepted.some(write => write.op === "project") && store.projectAllowed && !await store.projectAllowed(userId)) return status(403, PLAN_LIMIT);
      decision = { accepted, declined: stale };
    } else {
      const declined = planDecline(draft, itemIds);
      if (declined === "missing") return status(404, NOT_FOUND);
      decision = { accepted: [], declined };
    }
    // An accepted completion moves a recurring task on in the device's zone, as ticking it does.
    const created = await store.resolve(userId, draft, decision, zoneOfRequest(request));
    if (accept) await declineStale(userId, draft.id, decision.accepted);
    const [after] = await store.drafts(userId, id);
    return { draft: after ? toDraftDto(after, await conflictsOf(userId, await store.drafts(userId), zoneOf(request))) : null, ...(message && { message }), ...(created && Object.keys(created).length > 0 && { projects: created }) } satisfies DraftDayDto;
  }

  /**
   * An accepted change to an existing task makes the other open drafts' pending
   * changes to that task outdated: they are declined, so no view keeps showing them.
   */
  async function declineStale(userId: string, draftId: string, accepted: readonly AcceptedWrite[]) {
    const changed = new Set(accepted.flatMap(write => write.taskId && write.op !== "subtask" && write.op !== "attach" ? [write.taskId] : []));
    if (!changed.size) return;
    for (const other of await store.drafts(userId)) {
      if (other.id === draftId) continue;
      const stale = other.items.filter(item => item.state === "pending" && item.taskId && item.op !== "subtask" && item.op !== "attach" && changed.has(item.taskId)).map(item => item.id);
      const declined = stale.length ? planDecline(other, stale) : [];
      if (declined !== "missing" && declined.length) await store.resolve(userId, other, { accepted: [], declined });
    }
  }

  /**
   * Ticket 28: "Schedule them tomorrow?" Yes drafts the overflow onto the next
   * day with room (a day draft, accepted like any other); No drops it.
   */
  async function overflow(request: Request, userId: string, draft: DraftRecord, accept: boolean, status: (code: number, body: unknown) => unknown) {
    if (!draft.overflow?.length) return status(404, NOT_FOUND);
    let next: DraftRecord | undefined;
    if (accept) {
      const planned = overflowDraft({ draft, context: await store.dayContext(userId), zone: zoneOf(request), now: now() });
      if (planned === "full") return { draft: toDraftDto(draft), message: "No day in the next two weeks has room for these tasks." } satisfies DraftDayDto;
      if (planned) next = await store.save(userId, planned);
    }
    await store.settleOverflow(userId, draft);
    const [after] = await store.drafts(userId, draft.id);
    return { draft: after ? toDraftDto(after) : null, ...(next && { next: toDraftDto(next) }) } satisfies DraftDayDto;
  }

  // A model failure or an invalid draft is a 200 { draft: null, message } so the
  // reason reaches the native client too (as Test connection does).
  // Ticket 21 (`goalId`): Update schedule on a recommendation, a week draft
  // (this week, or the next when it is nearly over) carrying it out.
  async function propose(request: Request, status: (code: number, body: unknown) => unknown, kind: DraftKind, goalId?: string) {
    const userId = await writer(request);
    if (userId === "forbidden") return status(403, FORBIDDEN);
    if (!userId) return status(401, UNAUTHENTICATED);
    const zone = zoneOf(request);
    const at = now();
    const today = localParts(at, zone).day;
    const start = kind !== "week" ? null : goalId ? recommendationWeek(today) : weekDraftStart(new URL(request.url).searchParams.get("start"), today);
    if (kind === "week" && !start) return status(400, INVALID);
    const saved = await store.provider(userId);
    if (!saved) return status(404, NO_PROVIDER);
    const advice = goalId ? await store.recommendation(userId, goalId) : null;
    if (goalId && !advice) return status(404, NO_RECOMMENDATION);
    if (coachProviderInfo[saved.provider].needsKey && !saved.apiKey) return { draft: null, message: "Enter your API key again in Settings › Coach.", error: keyUnreadable(saved.provider) } satisfies DraftDayDto;
    const context = await store.dayContext(userId);
    const ask = (() => {
      if (start === null) {
        const plan = dayPlan({ context, zone, now: at });
        return { period: plan.day, messages: dayDraftMessages(plan), schema: dayDraftSchema, parse: (content: string) => parseDayDraft(content, plan), works: "Your day already works" };
      }
      const plan = weekPlan({ context, zone, now: at, start });
      const messages = goalId ? recommendationDraftMessages(plan, goalId, advice!) : weekDraftMessages(plan);
      return messages && { period: start, messages, schema: weekDraftSchema, parse: (content: string) => parseWeekDraft(content, plan), works: "Your week already works" };
    })();
    if (!ask) return status(404, NO_RECOMMENDATION);
    let drafted: Omit<NewDraft, "kind" | "period">;
    const messages = withEnergy(withPatterns(ask.messages, await store.patterns?.(userId) ?? []), energyProfile(await store.energy?.(userId) ?? [], at, zone));
    try { drafted = ask.parse(await store.model(saved).complete({ messages, schema: ask.schema }, request.signal)); }
    catch (error) {
      if (error instanceof CoachModelError) return { draft: null, message: error.message, error: coachErrorDto(error, saved.provider) } satisfies DraftDayDto;
      if (error instanceof Error && error.name === "AbortError") return { draft: null, message: "The Coach took too long. Try again." } satisfies DraftDayDto;
      throw error;
    }
    if (!drafted.items.length && !drafted.overflow) return { draft: null, message: drafted.summary || `${ask.works}: the Coach has nothing to change.` } satisfies DraftDayDto;
    const made = await store.save(userId, { kind, period: ask.period, ...drafted });
    return { draft: toDraftDto(made, await conflictsOf(userId, (await store.drafts(userId)).filter(row => draftCurrent(row, today)), zone)) } satisfies DraftDayDto;
  }

  return new Elysia({ prefix: "/api/v1" })
    .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .onError(({ code, status }) => code === "PARSE" ? status(400, INVALID) : undefined)
    // Open drafts from today on (a past day's draft, or a past week's, is left behind).
    .get("/coach/drafts", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      const today = localParts(now(), zoneOf(request)).day;
      const drafts = (await store.drafts(userId)).filter(draft => draftCurrent(draft, today));
      const conflicts = await conflictsOf(userId, drafts, zoneOf(request));
      return { drafts: drafts.map(draft => toDraftDto(draft, conflicts)) } satisfies DraftsDto;
    })
    // 2026-12 interactive planning: the user edits a proposed new task, or adds one more to the proposal.
    .post("/coach/drafts/:id/items", async ({ request, params, body, status }) => {
      const userId = await writer(request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = draftItemInput.safeParse(body ?? {});
      if (!input.success || !store.extend || !store.revise) return status(400, INVALID);
      const [draft] = await store.drafts(userId, params.id);
      if (!draft) return status(404, NOT_FOUND);
      const { itemId, title, start, end, projectId } = input.data;
      const context = await store.dayContext(userId);
      const project = projectId ? context.destinations?.projects.find(row => row.id === projectId) : null;
      if (project === undefined) return status(400, INVALID);
      const place = project ? { projectId: project.id, sectionId: null, label: project.name.slice(0, 200) } : null;
      const [startAt, endAt] = [new Date(start), end ? new Date(end) : null];
      if (itemId) {
        const item = draft.items.find(row => row.id === itemId);
        // Only a proposed new task, still pending (an existing task is edited in its own sheet).
        if (!item || item.state !== "pending" || item.op !== "add" || item.taskId) return status(404, NOT_FOUND);
        await store.revise(userId, draft, [{ draftId: draft.id, itemId, title: item.title, rename: title, startAt, endAt, place }]);
      } else {
        await store.extend(userId, draft, { summary: "", items: [{ op: "add", taskId: null, title, startAt, endAt, goalId: null, reason: "", seenUpdatedAt: null, ...(place && { place }) }] });
      }
      const drafts = (await store.drafts(userId)).filter(row => draftCurrent(row, localParts(now(), zoneOf(request)).day));
      const after = drafts.find(row => row.id === draft.id);
      return { draft: after ? toDraftDto(after, await conflictsOf(userId, drafts, zoneOf(request))) : null } satisfies DraftDayDto;
    })
    .post("/coach/drafts/day", ({ request, status }) => propose(request, status, "day"))
    .post("/coach/drafts/week", ({ request, status }) => propose(request, status, "week"))
    .post("/coach/recommendations/:goalId/draft", ({ request, params, status }) => propose(request, status, "week", params.goalId))
    .post("/coach/drafts/:id/accept", ({ request, params, body, status }) => decide(request, params.id, body, true, status))
    .post("/coach/drafts/:id/decline", ({ request, params, body, status }) => decide(request, params.id, body, false, status));
}
