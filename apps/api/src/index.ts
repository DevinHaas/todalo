import "./instrument"; // first: Sentry must load before the modules it instruments
import { createApi } from "./app";
import { productionDependencies } from "./production";
import { auth, sendMail } from "@todalo/auth";
import { getCompletedTasks, getOwnedTask, getProjectTaskList, getTaskTitles, getTasksForUser, getTodayCollection } from "@todalo/server/today";
import * as projects from "@todalo/server/projects";
import * as organization from "@todalo/server/organization";
import { TaskOrganizationError } from "@todalo/db/task-organization-validation";
import * as bulk from "@todalo/server/bulk";
import { createAuthRoutes } from "./auth-routes";
import { claimTrialReminder, membership, projectAllowed, startTrial, trialOffered, trialsToRemind } from "@todalo/server/members";
import { startTrialReminders } from "./trial-reminders";
import { createTaskRoutes } from "./task-routes";
import { taskOperations } from "./task-operations";
import { createMcpRoutes } from "./mcp-routes";
import * as agentTokens from "@todalo/server/agent-tokens";
import { createBulkRoutes } from "./bulk-routes";
import { createProjectRoutes } from "./project-routes";
import { createGoalRoutes } from "./goal-routes";
import { createSeasonRoutes } from "./season-routes";
import * as seasons from "@todalo/server/seasons";
import { createRitualRoutes } from "./ritual-routes";
import { createCoachRoutes } from "./coach-routes";
import * as coach from "@todalo/server/coach-store";
import { createCoachModel } from "@todalo/server/coach";
import { createDraftRoutes } from "./draft-routes";
import * as drafts from "@todalo/server/drafts-store";
import { createCoachChatRoutes } from "./coach-chat-routes";
import * as coachChat from "@todalo/server/coach-chat-store";
import { createCoachPlanningRoutes } from "./coach-planning-routes";
import { createVoiceRoutes } from "./voice-routes";
import { elevenKeyCheck, elevenSpeech, elevenVoicePreview, elevenVoices, ttsModel } from "./elevenlabs";
import { recordHostedUsage } from "@todalo/server/ai-usage";
import * as voice from "@todalo/server/voice-store";
import { createCoachPatternRoutes } from "./coach-pattern-routes";
import * as coachPatterns from "@todalo/server/coach-patterns-store";
import { createCapacityRoutes } from "./capacity-routes";
import { createEnergyRoutes } from "./energy-routes";
import { createProgressRoutes } from "./progress-routes";
import * as energy from "@todalo/server/energy-store";
import * as progress from "@todalo/server/progress-store";
import { createNudgeRoutes } from "./nudge-routes";
import * as nudges from "@todalo/server/nudges-store";
import { createPushRoutes } from "./push-routes";
import { createNudgeScheduler } from "./nudge-scheduler";
import { apnsSender, pushConfig, webSender } from "@todalo/server/push";
import * as push from "@todalo/server/push-store";
import * as coachSuggestions from "@todalo/server/coach-suggestions-store";
import * as rituals from "@todalo/server/rituals";
import * as goals from "@todalo/server/goals";
import * as milestones from "@todalo/server/milestones";
import { createAttachmentRoutes } from "./attachment-routes";
import { createCommentRoutes } from "./comment-routes";
import * as comments from "@todalo/server/comments";
import { createSettingsRoutes } from "./settings-routes";
import { createBillingRoutes, type BillingStore } from "./billing-routes";
import { createCheckout, createPortal, stripeClient } from "@todalo/server/billing";
import { applyPlanChange, billingAccount } from "@todalo/server/billing-store";
import * as settings from "@todalo/server/settings";
import * as personalization from "@todalo/server/personalization";
import * as keyboard from "@todalo/server/keyboard";
import * as attachments from "@todalo/server/attachments";
import * as metadata from "@todalo/server/metadata";
import { createMetadataRoutes } from "./metadata-routes";
import { createSearchRoutes } from "./search-routes";
import { createCalendarRoutes } from "./calendar-routes";
import * as calendar from "@todalo/server/calendar-connections";
import { handleCalendarWebhook, moveCalendarEvent, startCalendarMaintenance } from "@todalo/server/calendar-sync";
import { getSyncDelta } from "@todalo/server/sync";
import { createSyncRoutes } from "./sync-routes";
import * as live from "@todalo/server/live";
import type { LiveTopic } from "@todalo/server/calendar-input";
import { createImportRoutes } from "./import-routes";
import { todoistClient } from "./todoist";
import * as todoistImport from "@todalo/server/todoist-import-run";
import { db } from "@todalo/db";
import { sql } from "drizzle-orm";
import { resolve } from "node:path";
import { sessionCache } from "./session-cache";
import { clientFile } from "./client-files";

// The browser build of apps/client (app.todalo.app), served next to its API so
// /api stays same-origin and live sync shares this process's bus.
const clientDist = resolve(import.meta.dir, "../../client/dist");
async function serveClient(request: Request) {
  const path = new URL(request.url).pathname;
  // This GET catch-all outranks auth-routes' `.mount(auth.handler)`, so API paths go back to
  // Better Auth as before (Google callback, get-session, native-oauth/authorize; else its 404).
  if (path.startsWith("/api/")) return auth.handler(request);
  // no-store: during a deploy the old container can 404 the new build's files, and Cloudflare
  // would cache that 404 for minutes, breaking the page for everyone on that edge.
  return await clientFile(clientDist, path, request.headers.get("accept-encoding")) ?? new Response("NOT_FOUND", { status: 404, headers: { "cache-control": "no-store" } });
}

// Opening the database link costs seconds; pay it at boot, not on the first Ramble.
db.execute(sql`select 1`).catch(() => {});

// Nudges: the scheduler sends them by push and the live stream; old builds poll
// POST /nudges. Both claim from nudge_log, so each goes out once.
const nudgeSource = {
  settings: rituals.getRitualSettings,
  runStatus: rituals.getRunStatus,
  season: seasons.getCurrentSeason,
  statusInputs: rituals.getStatusInputs,
  dayContext: drafts.getDayContext,
  sent: nudges.sentNudges,
  claim: nudges.claimNudges,
  completedSince: nudges.completedSince,
};
const pushKeys = pushConfig();
const scheduler = createNudgeScheduler({
  store: nudgeSource,
  earliest: nudges.earliestNudge,
  due: nudges.dueNudges,
  entry: nudges.nudgeEntry,
  setZone: nudges.setNudgeZone,
  setNext: nudges.setNextNudge,
  subscriptions: push.subscriptions,
  pushZone: push.latestPushZone,
  removeSubscription: push.removeSubscription,
  web: pushKeys.web && webSender(pushKeys.web),
  apns: pushKeys.apns && apnsSender(pushKeys.apns),
  hasStream: live.hasNudgeStream,
  publishNudge: live.publishNudge,
});
// Every data change (an /api/v1 write, a Ramble save, a calendar edit) publishes
// "sync": the one place a user's nudges are looked at again.
const publish = (userId: string, topic: LiveTopic, written?: Omit<live.LiveChange, "topic">) => { live.publish(userId, { topic, ...written }); if (topic === "sync") scheduler.reschedule(userId); };

const dependencies = productionDependencies();
// Live sync: a Ramble save (socket or HTTP) tells the user's devices to pull the delta.
const commitTodos = dependencies.commit;
dependencies.commit = async (userId, ...rest) => { const count = await commitTodos(userId, ...rest); publish(userId, "sync"); return count; };
const idConflict = (error: unknown) => { if (error instanceof metadata.MetadataIdConflictError) return null; throw error; };
// One session lookup per token per 30 s (session-cache.ts); /api/auth requests drop their token.
const sessions = sessionCache(async (headers) => (await auth.api.getSession({ headers, query: { disableCookieCache: true } }))?.user.id ?? null);
const verify = sessions.verify;
// The account read runs on every focus; a member number only moves when an earlier account is
// deleted. ponytail: per-process, 10 min; a deletion shows in later numbers within that time.
const memberships = new Map<string, { at: number; value: ReturnType<typeof membership> }>();

/** Stripe for web purchases (billing-routes.ts), once both its keys are set; the routes answer 503 before. */
function billingStripe(env = process.env): BillingStore["stripe"] {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) return null;
  const stripe = stripeClient(env.STRIPE_SECRET_KEY);
  const appUrl = env.APP_URL ?? "https://app.todalo.app";
  return {
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    account: billingAccount,
    checkout: (input) => createCheckout(stripe, { ...input, appUrl, foundersCoupon: env.STRIPE_FOUNDERS_COUPON }),
    portal: (customerId) => createPortal(stripe, customerId, `${appUrl}/`),
    subscription: (id) => stripe("GET", `subscriptions/${encodeURIComponent(id)}`),
    apply: async (change) => {
      // Pro bought Lifetime: the subscription stops at its period's end instead of billing again.
      const running = change?.kind === "lifetime" ? (await billingAccount(change.userId))?.subscriptionId : null;
      if (running) await stripe("POST", `subscriptions/${encodeURIComponent(running)}`, { cancel_at_period_end: true });
      return applyPlanChange(change);
    },
  };
}
const cachedMembership = (userId: string) => {
  const hit = memberships.get(userId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
  if (memberships.size > 10_000) memberships.clear();
  const value = membership(userId);
  memberships.set(userId, { at: Date.now(), value });
  value.catch(() => memberships.delete(userId));
  return value;
};
/** A task write answers with the task (or the deleted ID): the live frame carries it (live.ts). */
function taskWritten(method: string, path: string, value: unknown): Omit<live.LiveChange, "topic"> | undefined {
  if (!/^\/api\/v1\/tasks(\/[^/]+(\/complete)?)?$/.test(path)) return undefined;
  // `status(201, body)` answers arrive wrapped.
  const body = value && typeof value === "object" && "response" in value ? (value as { response: unknown }).response : value;
  if (!body || typeof body !== "object") return undefined;
  if ("task" in body && body.task && typeof body.task === "object") return { tasks: [body.task] };
  if (method === "DELETE" && "id" in body && typeof body.id === "string") return { deleted: [body.id] };
  return undefined;
}
const app = createApi(dependencies)
  // Live sync: every successful /api/v1 write tells the user's devices (this one
  // included) to pull the delta. Hooks cover the routes registered after them.
  .onAfterResponse(async ({ request, set, responseValue }) => {
    const path = new URL(request.url).pathname;
    // Not the legacy nudge poll (old builds, every few minutes) nor push registration: no data changed.
    if (request.method === "GET" || !path.startsWith("/api/v1/") || path === "/api/v1/nudges" || path === "/api/v1/push") return;
    const code = responseValue instanceof Response ? responseValue.status : Number(set.status ?? 200);
    if (code >= 400) return;
    const userId = await verify(request.headers).catch(() => null);
    if (userId) publish(userId, "sync", taskWritten(request.method, path, responseValue));
  })
  .use(createSyncRoutes({ verify, delta: getSyncDelta }))
  .use(createAuthRoutes(auth, cachedMembership, sessions)).use(createTaskRoutes({
  verify,
  // The DTO's columns only, long-completed tasks left out (today.ts getTodayCollection).
  today: (userId) => getTodayCollection(userId),
  task: getOwnedTask,
  allowedOrigins: dependencies.allowedOrigins,
  ...taskOperations,
})).use(createBulkRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  complete: async (userId, items, operationId, confirmCriteria, timeZone) => { const result = await bulk.completeTasks(userId, items, operationId, confirmCriteria, timeZone); return result === "missing" ? null : result; },
  remove: bulk.deleteTasks,
  clearDates: bulk.clearTaskDates,
  metadata: bulk.updateTasksMetadata,
  // A missing or foreign task or destination is the route's 404.
  move: (userId, ids, destination) => organization.moveTasks(userId, ids, destination)
    .then(() => true, (error: unknown) => { if (error instanceof TaskOrganizationError) return false; throw error; }),
  reorder: async (userId, id, move, timeZone) => { const result = await bulk.reorderTask(userId, id, move, timeZone); return result === "invalid" || result === "criteria" ? result : result === "reordered"; },
})).use(createProjectRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  list: projects.getProjectSummaries,
  get: projects.getOwnedProject,
  tasks: getProjectTaskList,
  create: projects.createProject,
  allowed: projectAllowed,
  update: projects.updateProject,
  remove: projects.deleteProject,
  sections: organization.getSectionsForUser,
  // A missing or foreign project is a TaskOrganizationError: the route's 404.
  createSection: (userId, projectId, name, after) => organization.createSection(userId, projectId, name, after)
    .catch((error: unknown) => { if (error instanceof TaskOrganizationError) return null; throw error; }),
  renameSection: organization.renameSection,
  removeSection: organization.deleteSection,
  destinations: organization.getOrganizationDestinations,
})).use(createGoalRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  list: goals.getGoalsForUser,
  get: goals.getOwnedGoal,
  create: goals.createGoal,
  update: goals.updateGoal,
  reorder: goals.reorderGoal,
  hidden: goals.getGoalsHidden,
  setHidden: goals.setGoalsHidden,
  work: goals.getGoalWork,
  links: goals.getGoalLinks,
  link: goals.linkGoal,
  unlink: goals.unlinkGoal,
  tasks: (userId) => getTasksForUser(userId),
  dismissed: goals.getDismissedGoals,
  dismiss: goals.dismissGoalSuggestion,
  milestone: milestones.getMilestone,
  setMilestone: milestones.setMilestone,
  clearMilestone: milestones.clearMilestone,
  milestones: milestones.getGoalMilestones,
  coach: {
    provider: coach.getCoachProvider,
    model: (config) => createCoachModel(config),
    cached: coachSuggestions.getCachedGoalSuggestions,
    cache: coachSuggestions.cacheGoalSuggestions,
    patterns: coachPatterns.getPatterns,
  },
})).use(createCapacityRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  provider: coach.getCoachProvider,
  model: (config) => createCoachModel(config),
  season: seasons.getCurrentSeason,
  capacity: coachSuggestions.getCapacity,
  saveAvailable: coachSuggestions.saveAvailableMinutes,
  cache: coachSuggestions.cacheCapacity,
  patterns: coachPatterns.getPatterns,
})).use(createSeasonRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  current: seasons.getCurrentSeason,
  start: seasons.startSeason,
  addGoal: seasons.addSeasonGoal,
  updateGoal: seasons.updateSeasonGoal,
  removeGoal: seasons.removeSeasonGoal,
  past: seasons.listPastSeasons,
  end: seasons.endSeason,
  statusInputs: rituals.getStatusInputs,
})).use(createRitualRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  settings: rituals.getRitualSettings,
  save: rituals.saveRitualSettings,
  runStatus: rituals.getRunStatus,
  record: rituals.recordRun,
  eveningInputs: rituals.getEveningInputs,
  ritualTask: rituals.getRitualTask,
  placeRitualItem: rituals.placeRitualItem,
  weekInputs: rituals.getWeekInputs,
  season: async (userId) => (await seasons.getCurrentSeason(userId))?.season ?? null,
  seasonReviewInputs: rituals.getSeasonReviewInputs,
})).use(createNudgeRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  ...nudgeSource,
})).use(createPushRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  vapidPublicKey: pushKeys.web?.publicKey ?? null,
  apns: pushKeys.apns !== null,
  save: async (userId, subscription) => { await push.saveSubscription(userId, subscription); scheduler.pushSaved(userId, subscription.timeZone); },
  remove: push.deleteSubscription,
})).use(createCoachRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  state: coach.getCoachState,
  setActive: coach.setCoachActive,
  chatgptAuth: coach.chatgptAuth,
  chatgptClient: coach.getChatgptClient,
  saveChatgptClient: coach.saveChatgptClient,
  forgetChatgptClient: coach.forgetChatgptClient,
  chatgpt: coach.getChatgpt,
  saveChatgpt: coach.saveChatgpt,
  setChatgptModel: coach.setChatgptModel,
  removeChatgpt: coach.removeChatgpt,
  save: coach.saveCoachProvider,
  remove: coach.removeCoachProvider,
  model: (config) => createCoachModel(config),
  season: seasons.getCurrentSeason,
  statusInputs: rituals.getStatusInputs,
  cached: coach.getCachedExplanations,
  cache: coach.cacheExplanation,
  recommendations: coach.getCachedRecommendations,
  cacheRecommendation: coach.cacheRecommendation,
  dismissRecommendation: coach.dismissRecommendation,
  moves: coach.getTaskMoves,
  patterns: coachPatterns.getPatterns,
})).use(createCoachPatternRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  provider: coach.getCoachProvider,
  model: (config) => createCoachModel(config),
  season: seasons.getCurrentSeason,
  statusInputs: rituals.getStatusInputs,
  moves: coach.getTaskMoves,
  patterns: coachPatterns.getPatterns,
  add: coachPatterns.addPatterns,
  update: coachPatterns.updatePattern,
  remove: coachPatterns.removePattern,
  energy: energy.coachEnergy,
})).use(createEnergyRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  task: energy.energyTask,
  event: energy.energyEvent,
  save: energy.saveEnergy,
  list: energy.listEnergy,
})).use(createProgressRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  events: progress.listProgressEvents,
  levelSeen: progress.levelSeen,
  markLevelSeen: progress.markLevelSeen,
})).use(createDraftRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  provider: coach.getCoachProvider,
  model: (config) => createCoachModel(config),
  dayContext: drafts.getDayContext,
  drafts: drafts.getOpenDrafts,
  save: drafts.saveDraft,
  extend: drafts.extendDraft,
  revise: drafts.reviseDraft,
  tasks: drafts.getDraftTasks,
  resolve: drafts.resolveDraft,
  settleOverflow: drafts.settleOverflow,
  projectAllowed,
  recommendation: coach.getRecommendation,
  patterns: coachPatterns.getPatterns,
  energy: energy.coachEnergy,
})).use(createCoachChatRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  provider: coach.getCoachProvider,
  model: (config) => createCoachModel(config),
  dayContext: drafts.getDayContext,
  season: seasons.getCurrentSeason,
  statusInputs: rituals.getStatusInputs,
  messages: coachChat.getChatMessages,
  append: coachChat.appendChatMessages,
  clear: coachChat.clearChat,
  saveDraft: drafts.saveDraft,
  extendDraft: drafts.extendDraft,
  drafts: drafts.getOpenDrafts,
  revise: drafts.reviseDraft,
  patterns: coachPatterns.getPatterns,
  energy: energy.coachEnergy,
  documents: coachChat.getChatDocuments,
  addDocuments: coachChat.addChatDocuments,
  deleteDocument: coachChat.deleteChatDocument,
})).use(createCoachPlanningRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  provider: coach.getCoachProvider,
  model: (config) => createCoachModel(config),
  dayContext: drafts.getDayContext,
  goal: goals.getOwnedGoal,
  season: seasons.getCurrentSeason,
  milestones: milestones.getGoalMilestones,
  saveDraft: drafts.saveDraft,
  patterns: coachPatterns.getPatterns,
  energy: energy.coachEnergy,
})).use(createVoiceRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  provider: coach.getCoachProvider,
  model: (config) => createCoachModel(config),
  patterns: coachPatterns.getPatterns,
  settings: voice.getVoiceSettings,
  saveSettings: voice.saveVoiceSettings,
  serverKey: Boolean(process.env.ELEVENLABS_API_KEY),
  speak: elevenSpeech,
  meterSpeech: (userId, characters) => recordHostedUsage(userId, "voice", ttsModel(), { characters }),
  voices: elevenVoices,
  preview: elevenVoicePreview,
  checkKey: elevenKeyCheck,
})).use(createAttachmentRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  createFileTasks: attachments.createFileTasks,
  list: attachments.listTaskAttachments,
  add: attachments.addTaskAttachments,
  remove: attachments.deleteAttachment,
  read: attachments.readAttachment,
})).use(createCommentRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  list: comments.listComments,
  add: comments.addComment,
  remove: comments.deleteComment,
})).use(createSettingsRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  get: settings.getSettings,
  update: settings.updateSettings,
  loadKeyboard: keyboard.loadKeyboardPreferences,
  saveKeyboard: keyboard.saveKeyboardPreferences,
  loadPersonalization: personalization.loadPersonalization,
  savePersonalization: personalization.savePersonalization,
  // The account read caches the membership for 10 minutes: forget it so the new plan shows at once.
  startTrial: async (userId) => { const started = await startTrial(userId); memberships.delete(userId); return started; },
  trialOffered: async (userId) => { await trialOffered(userId); memberships.delete(userId); },
})).use(createBillingRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  stripe: billingStripe(),
  changed: (userId) => memberships.delete(userId),
})).use(createMetadataRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  metadata: metadata.getMetadataForUser,
  label: metadata.getOwnedLabel,
  filter: metadata.getOwnedFilter,
  tasks: (userId) => getTasksForUser(userId),
  // Another user's create ID is the route's 409.
  createLabel: (userId, input) => metadata.createLabel(userId, input).catch(idConflict),
  updateLabel: metadata.updateLabel,
  removeLabel: metadata.deleteLabel,
  createFilter: (userId, input) => metadata.createFilter(userId, input).catch(idConflict),
  updateFilter: metadata.updateFilter,
  removeFilter: metadata.deleteFilter,
  projects: projects.getProjectsForUser,
  sections: (userId) => organization.getSectionsForUser(userId),
  coach: { provider: coach.getCoachProvider, model: (config) => createCoachModel(config) },
})).use(createSearchRoutes({
  verify,
  tasks: (userId) => getTasksForUser(userId),
  titles: getTaskTitles,
  projects: projects.getProjectsForUser,
  sections: (userId) => organization.getSectionsForUser(userId),
  completed: getCompletedTasks,
})).use(createCalendarRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  events: calendar.getCalendarEventsForUser,
  moveEvent: (userId, eventId, input) => moveCalendarEvent(userId, eventId, input),
  accounts: calendar.getCalendarAccounts,
  setShowEvents: calendar.setAccountShowEvents,
  setVisible: calendar.setCalendarVisible,
  resync: calendar.resyncAccount,
  // Better Auth unlinks with the caller's own session (cookie or bearer).
  disconnect: (userId, accountId, session) => calendar.disconnectAccount(userId, accountId, (body) => auth.api.unlinkAccount({ headers: session, body })),
  webhook: handleCalendarWebhook,
  // The webhook and the stream share this process's bus (see live.ts).
  subscribe: live.subscribe,
  publish,
  subscribeNudges: live.subscribeNudges,
  nudgeStream: scheduler.streamOpened,
})).use(createImportRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  todoist: todoistClient({
    clientId: process.env.TODOIST_CLIENT_ID ?? "",
    clientSecret: process.env.TODOIST_CLIENT_SECRET ?? "",
    redirectUri: `${process.env.BETTER_AUTH_URL}/api/v1/imports/todoist/callback`,
  }),
  context: todoistImport.loadImportContext,
  apply: todoistImport.applyImportPlan,
  promptDue: todoistImport.importPromptDue,
  promptSeen: todoistImport.markImportPromptSeen,
})).use(createMcpRoutes({
  verify,
  allowedOrigins: dependencies.allowedOrigins,
  resolveToken: agentTokens.resolveAgentToken,
  listTokens: agentTokens.listAgentTokens,
  createToken: agentTokens.createAgentToken,
  revokeToken: agentTokens.revokeAgentToken,
  tasks: (userId, projectId) => getTasksForUser(userId, projectId),
  task: getOwnedTask,
  destinations: organization.getOrganizationDestinations,
  labels: async (userId) => (await metadata.getMetadataForUser(userId)).labels,
  // /api/mcp is outside /api/v1, so the after-response hook above doesn't see it.
  written: (userId, task) => publish(userId, "sync", { tasks: [task] }),
  endpoint: process.env.MCP_PUBLIC_URL || undefined,
  ...taskOperations,
})).get("/*", ({ request }) => serveClient(request)).listen({
  port: Number(process.env.RAMBLE_PORT ?? 3001),
  hostname: process.env.RAMBLE_HOST ?? "0.0.0.0",
});
console.log(`Ramble API listening on port ${app.server?.port}`);
// Google edits reach tasks by webhook (GOOGLE_WEBHOOK_BASE_URL) or, locally, by syncToken polling.
startCalendarMaintenance((userId) => { publish(userId, "calendar"); publish(userId, "sync"); });
// Arms the nudge timer from nudge_schedule (one API instance; see nudge-scheduler.ts).
void scheduler.start();
// Trial reminder emails, once a day at 09:00 UTC (trial-reminders.ts).
startTrialReminders({ due: trialsToRemind, claim: claimTrialReminder, send: sendMail, appUrl: process.env.APP_URL ?? "https://app.todalo.app" });
