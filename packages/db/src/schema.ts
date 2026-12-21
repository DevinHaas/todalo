import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  pgTable,
  text,
  timestamp,
  boolean,
  index,
  uniqueIndex,
  integer,
  jsonb,
  pgEnum,
  date,
  bigint,
  primaryKey,
  smallint,
} from "drizzle-orm/pg-core";
import type { Recurrence } from "@todalo/ramble/recurrence";

// Better Auth tables (regenerate with `bunx @better-auth/cli generate` after changing lib/auth.ts config)
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("account_userId_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

export const taskStatus = pgEnum("task_status", ["todo", "in_progress", "done"]);

export const projects = pgTable("projects", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color"),
  // Todoist-style projects (0045): description, sidebar favorite, soft archive
  // (archivedAt set: out of the sidebar, data kept) and the Display settings.
  description: text("description"),
  favorite: boolean("favorite").default(false).notNull(),
  archivedAt: timestamp("archived_at"),
  viewSettings: jsonb("view_settings"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Goals (see CONTEXT.md): the top level of the sidebar. Archiving is soft
// (archivedAt set): an archived goal leaves the sidebar but keeps its data.
export const goals = pgTable("goals", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  // A goalColors key (goal-dto.ts); existing goals got distinct ones in 0018.
  color: text("color").default("blue").notNull(),
  // Ticket 14c: a goalIcons name (goal-dto.ts).
  icon: text("icon").default("target").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  archivedAt: timestamp("archived_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
}, table => [index("goals_userId_idx").on(table.userId)]);

export const sections = pgTable("sections", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  /** null: an Inbox section (the Inbox is no project). */
  projectId: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [index("sections_projectId_idx").on(table.projectId)]);

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectId: text("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    parentId: text("parent_id").references((): AnyPgColumn => tasks.id, {
      onDelete: "cascade",
    }),
    sectionId: text("section_id").references(() => sections.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    priority: integer("priority").default(4).notNull(),
    // UNUSED since 2026-12-15 (Goals ticket 31's Now / Next / Later; the date says when). Kept while
    // App Store build 37 still reads and sends it; drop in a migration once that build is retired.
    horizon: text("horizon", { enum: ["now", "next", "later"] }),
    // Goals ticket 32: when the user last kept the task in a Coach tidy-up (not an edit: updatedAt stays).
    reviewedAt: timestamp("reviewed_at"),
    deadline: timestamp("deadline"),
    status: taskStatus("status").default("todo").notNull(),
    dueDate: timestamp("due_date"),
    dueDateEnd: timestamp("due_date_end"),
    recurrence: jsonb("recurrence").$type<Recurrence>(),
    googleCalendarEventId: text("google_calendar_event_id"),
    completedAt: timestamp("completed_at"),
    // Operation ID of the last applied completion, so a retried completion of a
    // recurring task is recognised after the task has moved to its next date.
    lastCompletionId: text("last_completion_id"),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("tasks_userId_idx").on(table.userId),
    index("tasks_parentId_idx").on(table.parentId),
  ],
);

// Bounded attachments live separately so ordinary task reads never load content.
export const taskAttachments = pgTable("task_attachments", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mediaType: text("media_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [index("task_attachments_taskId_idx").on(table.taskId)]);

// Task comments (author is the task's owner; tasks are single-user). Imported
// Todoist notes land here too, with the note's posted time as createdAt.
export const taskComments = pgTable("task_comments", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [index("task_comments_taskId_idx").on(table.taskId)]);

export const projectRelations = relations(projects, ({ many }) => ({
  tasks: many(tasks),
}));

export const labels = pgTable("labels", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  color: text("color"),
  // Todoist-style Filters & Labels: shown under Favorites in the sidebar; order is reserved for reordering.
  favorite: boolean("favorite").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [index("labels_userId_idx").on(table.userId)]);

export const taskLabels = pgTable("task_labels", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  labelId: text("label_id").notNull().references(() => labels.id, { onDelete: "cascade" }),
}, table => [uniqueIndex("task_labels_task_label_idx").on(table.taskId, table.labelId), index("task_labels_userId_idx").on(table.userId)]);

// Goals ticket 02: explicit many-to-many links. Deleting a goal, project or
// task drops only its links; unlinking deletes only the link row.
export const goalProjects = pgTable("goal_projects", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
  projectId: text("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [uniqueIndex("goal_projects_goal_project_idx").on(table.goalId, table.projectId), index("goal_projects_userId_idx").on(table.userId)]);

export const goalTasks = pgTable("goal_tasks", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  // Goals ticket 06: non-null marks the task as a milestone for this goal and
  // holds its ordered done criteria; unlinking drops the milestone with the link.
  milestoneCriteria: jsonb("milestone_criteria").$type<{ text: string; done: boolean }[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [uniqueIndex("goal_tasks_goal_task_idx").on(table.goalId, table.taskId), index("goal_tasks_userId_idx").on(table.userId)]);

// Goals ticket 03: a goal suggestion the user dismissed for one task stays hidden for that task.
export const goalSuggestionDismissals = pgTable("goal_suggestion_dismissals", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [uniqueIndex("goal_suggestion_dismissals_task_goal_idx").on(table.taskId, table.goalId), index("goal_suggestion_dismissals_userId_idx").on(table.userId)]);

// Goals ticket 04: a season is a time box of lengthDays calendar days from
// startDate (a date in the user's zone). It is current until endedAt is set
// (ticket 05); the partial unique index allows one current season per user.
export const seasons = pgTable("seasons", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  startDate: date("start_date", { mode: "string" }).notNull(),
  lengthDays: integer("length_days").notNull(),
  // The season setup's first answer: what the season is about, in the user's words.
  intention: text("intention"),
  endedAt: timestamp("ended_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
}, table => [index("seasons_userId_idx").on(table.userId), uniqueIndex("seasons_one_current_idx").on(table.userId).where(sql`${table.endedAt} is null`)]);

export const seasonGoalTier = pgEnum("season_goal_tier", ["primary", "secondary"]);

// A goal's tier and target text within one season. carriedFromId points at the
// earlier season's row it continued from (ticket 05); ended seasons keep their rows as history.
export const seasonGoals = pgTable("season_goals", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  seasonId: text("season_id").notNull().references(() => seasons.id, { onDelete: "cascade" }),
  goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
  tier: seasonGoalTier("tier").notNull(),
  target: text("target").notNull(),
  // The season setup's starting point: where the goal stands today, in the user's words.
  baseline: text("baseline"),
  carriedFromId: text("carried_from_id").references((): AnyPgColumn => seasonGoals.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
}, table => [uniqueIndex("season_goals_season_goal_idx").on(table.seasonId, table.goalId), index("season_goals_userId_idx").on(table.userId)]);

// Goals ticket 11: which rituals the user does and when (no row = all off).
// The Check-in sits on the schedule as a recurring task (checkInTaskId), so the
// existing task sync puts it on Google Calendar.
export const ritualSettings = pgTable("ritual_settings", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  checkInEnabled: boolean("check_in_enabled").default(false).notNull(),
  checkInTime: text("check_in_time").default("09:00").notNull(),
  checkInTaskId: text("check_in_task_id").references(() => tasks.id, { onDelete: "set null" }),
  weeklyReviewEnabled: boolean("weekly_review_enabled").default(false).notNull(),
  // 0 = Sunday … 6 = Saturday (Date#getDay).
  weeklyReviewDay: integer("weekly_review_day").default(0).notNull(),
  weeklyReviewTime: text("weekly_review_time").default("17:00").notNull(),
  seasonReviewEnabled: boolean("season_review_enabled").default(false).notNull(),
  // Ticket 14b: the Evening review (rate today's progress) sits on the schedule like the Check-in.
  eveningReviewEnabled: boolean("evening_review_enabled").default(false).notNull(),
  eveningReviewTime: text("evening_review_time").default("20:00").notNull(),
  eveningReviewTaskId: text("evening_review_task_id").references(() => tasks.id, { onDelete: "set null" }),
  // Ticket 14b: "Notify me when a ritual is ready".
  notify: boolean("notify").default(true).notNull(),
  // Ticket 27: accountability notifications, each toggleable, and quiet hours (HH:MM, user's clock).
  nudgeStatusDrop: boolean("nudge_status_drop").default(true).notNull(),
  nudgeMissedTask: boolean("nudge_missed_task").default(true).notNull(),
  nudgeMissedCheckIn: boolean("nudge_missed_check_in").default(true).notNull(),
  quietStart: text("quiet_start").default("22:00").notNull(),
  quietEnd: text("quiet_end").default("07:00").notNull(),
  // Daily work reminder: at this time (HH:MM, user's clock), if no task was completed today.
  workReminder: boolean("work_reminder").default(true).notNull(),
  workReminderTime: text("work_reminder_time").default("14:00").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export const ritualKind = pgEnum("ritual_kind", ["check_in", "weekly_review", "season_review", "evening_review"]);
export const ritualRunStatus = pgEnum("ritual_run_status", ["completed", "skipped"]);
export const progressRatingValue = pgEnum("progress_rating", ["massive", "solid", "mixed", "little", "not_relevant"]);

// One finished (or skipped) ritual per kind and period: the day reflected on
// (Check-in: yesterday; Evening review: today), the week's first day, or the season's start date.
export const ritualRuns = pgTable("ritual_runs", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: ritualKind("kind").notNull(),
  period: date("period", { mode: "string" }).notNull(),
  status: ritualRunStatus("status").notNull(),
  /** Ticket 12: the planning question's answer ("clear" or "help"); null when skipped. */
  planning: text("planning", { enum: ["clear", "help"] }),
  /** Evening review redesign (2026-11-30): mood, better, stop, kept and energy (ritual-dto Reflection); null otherwise. */
  reflection: jsonb("reflection"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
}, table => [uniqueIndex("ritual_runs_user_kind_period_idx").on(table.userId, table.kind, table.period)]);

export const progressRatings = pgTable("progress_ratings", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  runId: text("run_id").notNull().references(() => ritualRuns.id, { onDelete: "cascade" }),
  goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
  rating: progressRatingValue("rating").notNull(),
  context: text("context"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [uniqueIndex("progress_ratings_run_goal_idx").on(table.runId, table.goalId), index("progress_ratings_user_goal_idx").on(table.userId, table.goalId)]);

// Goals ticket 27: accountability notifications already sent, one row per
// trigger instance (`key`), so devices never repeat one and the daily cap holds.
// `day` is the user's local day it was sent on.
export const nudgeLog = pgTable("nudge_log", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  kind: text("kind", { enum: ["statusDrop", "missedTask", "missedCheckIn", "idleDay", "ritualReady"] }).notNull(),
  day: date("day", { mode: "string" }).notNull(),
  sentAt: timestamp("sent_at").defaultNow().notNull(),
}, table => [uniqueIndex("nudge_log_user_key_idx").on(table.userId, table.key), index("nudge_log_user_day_idx").on(table.userId, table.day)]);

// Where nudges reach a device while todalo is closed. `endpoint` is the Web
// Push URL (with p256dh and auth) or the APNs device token (with environment).
// `timeZone` is the device's, for quiet hours and "today".
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["web", "apns"] }).notNull(),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh"),
  auth: text("auth"),
  environment: text("environment", { enum: ["production", "development"] }),
  timeZone: text("time_zone").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
}, table => [index("push_subscriptions_user_idx").on(table.userId)]);

// Personal access tokens for AI agents (the /mcp endpoint). Only a SHA-256 of
// the token is stored; `hint` is its last 4 characters, shown in Settings.
export const agentTokens = pgTable("agent_tokens", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  hint: text("hint").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  lastUsedAt: timestamp("last_used_at"),
}, table => [index("agent_tokens_user_idx").on(table.userId)]);

// When the nudge scheduler next looks at a user (nextNudgeAt); null: nothing
// can fire, or no device to reach. `timeZone` is their latest device's.
export const nudgeSchedule = pgTable("nudge_schedule", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  timeZone: text("time_zone").notNull(),
  nextAt: timestamp("next_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
}, table => [index("nudge_schedule_next_at_idx").on(table.nextAt)]);

// Goals ticket 26: whether one occurrence of a task or calendar event was
// Energizing or Draining. Exactly one of taskId and eventId is set; the
// occurrence is the task's due date (its completion for an undated task) or
// the event's start. Rows go with their task or event (a disconnected calendar).
export const energyRatingValue = pgEnum("energy_rating", ["energizing", "draining"]);
export const energyRatings = pgTable("energy_ratings", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  taskId: text("task_id").references(() => tasks.id, { onDelete: "cascade" }),
  eventId: text("event_id").references(() => calendarEvents.id, { onDelete: "cascade" }),
  occurrence: timestamp("occurrence").notNull(),
  rating: energyRatingValue("rating").notNull(),
  ratedAt: timestamp("rated_at").defaultNow().notNull(),
}, table => [
  uniqueIndex("energy_ratings_task_occurrence_idx").on(table.taskId, table.occurrence),
  uniqueIndex("energy_ratings_event_occurrence_idx").on(table.eventId, table.occurrence),
  index("energy_ratings_user_occurrence_idx").on(table.userId, table.occurrence),
]);

// Goals ticket 17: the user's Coach AI provider (one per user). The API key is
// AES-256-GCM encrypted with COACH_SECRET_KEY and never sent back; keyLast4 is
// the "…last4" hint. Ticket 17b adds Anthropic (a text column: no migration).
export const coachProviders = pgTable("coach_providers", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  provider: text("provider", { enum: ["openai", "anthropic", "openrouter", "ollama"] }).notNull(),
  model: text("model").notNull(),
  baseUrl: text("base_url"),
  encryptedKey: text("encrypted_key"),
  keyLast4: text("key_last4"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
});

// Goals ticket 17c: one saved configuration per provider kind, so several are
// set up at once. Same columns and sealing as coach_providers; that older
// one-per-user row is read (never rewritten) as its kind's configuration until
// this table has one for the same kind.
export const coachProviderConfigs = pgTable("coach_provider_configs", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  provider: text("provider", { enum: ["openai", "anthropic", "openrouter", "ollama"] }).notNull(),
  model: text("model").notNull(),
  baseUrl: text("base_url"),
  encryptedKey: text("encrypted_key"),
  keyLast4: text("key_last4"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
}, table => [primaryKey({ columns: [table.userId, table.provider] })]);

// Goals ticket 17c: the provider the user picked for the Coach (a kind, or
// "chatgpt"). Null or not configured: the most recently configured one.
export const coachSettings = pgTable("coach_settings", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  activeProvider: text("active_provider", { enum: ["openai", "anthropic", "openrouter", "ollama", "chatgpt"] }),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
});

// Voice review: the user's own ElevenLabs key (it spends their subscription's
// credits; without one Sprout speaks on todalo's key) and their pick of voice.
// Sealed with COACH_SECRET_KEY like Coach keys, never sent back; keyLast4 is the hint.
export const voiceSettings = pgTable("voice_settings", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  encryptedKey: text("encrypted_key"),
  keyLast4: text("key_last4"),
  voiceId: text("voice_id"),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
});

// Goals ticket 18: the user's ChatGPT sign-in, kept beside coach_providers so
// the saved key stays as the fallback. encryptedTokens seals the access and
// refresh tokens and their oaiapp_* client ID (COACH_SECRET_KEY); null once
// OpenAI refused a refresh (expired). account_id is unused since the T3-style
// sign-in (it was the device-code flow's ChatGPT account header).
export const coachChatgpt = pgTable("coach_chatgpt", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  model: text("model").notNull(),
  encryptedTokens: text("encrypted_tokens"),
  accountId: text("account_id"),
  email: text("email"),
  expiresAt: timestamp("expires_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
});

// Goals ticket 18: OpenAI's registered client (oaiapp_*) for a user's ChatGPT
// sign-in, per redirect without its port (coach-chatgpt.ts redirectKey). Kept
// after sign-out so the next sign-in reuses it instead of registering again.
// sharing: whether the last sign-in allowed sharing the ChatGPT plan.
export const coachChatgptClients = pgTable("coach_chatgpt_clients", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  redirectKey: text("redirect_key").notNull(),
  clientId: text("client_id").notNull(),
  email: text("email"),
  sharing: boolean("sharing").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
}, (table) => [primaryKey({ columns: [table.userId, table.redirectKey] })]);

// Ticket 17: a goal's last Coach status explanation; reused while inputsHash
// (the facts, provider, model and day) is unchanged.
export const coachExplanations = pgTable("coach_explanations", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
  inputsHash: text("inputs_hash").notNull(),
  text: text("text").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.goalId] })]);

// Goals ticket 19: a Coach Draft, staged changes to tasks and their times that
// touch nothing until the user accepts them (ADR 0005, stage-then-commit).
// `period` is the planned day (kind "day"; ticket 20 adds "week"). One open
// draft per kind and period: drafting again closes the previous one.
export const coachDrafts = pgTable("coach_drafts", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["day", "week", "chat", "plan"] }).notNull(),
  period: date("period", { mode: "string" }).notNull(),
  summary: text("summary").notNull(),
  status: text("status", { enum: ["open", "closed"] }).default("open").notNull(),
  // Goals ticket 28: tasks that did not fit the open time, not placed; null once the user scheduled or dropped them.
  overflow: jsonb("overflow").$type<{ taskId: string | null; title: string; minutes: number; goalId: string | null; reason: string; seenUpdatedAt: string | null }[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
}, table => [index("coach_drafts_user_status_idx").on(table.userId, table.status)]);

// One operation of a draft. startAt/endAt are the task's NEW dueDate/dueDateEnd
// ("remove" takes it off the schedule: its day at midnight, no end). taskId is
// null for a new task; seenUpdatedAt is the version drafted from (stale check on accept).
export const coachDraftItems = pgTable("coach_draft_items", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  draftId: text("draft_id").notNull().references(() => coachDrafts.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  // Goals ticket 30: "complete" and "delete" (chat drafts, when the user asks); ticket 31: "horizon"; ticket 32: "keep".
  // Coach actions (2026-12-01): "project", "label" and "edit".
  op: text("op", { enum: ["add", "move", "remove", "subtask", "attach", "complete", "delete", "horizon", "keep", "project", "label", "edit"] }).notNull(),
  taskId: text("task_id").references(() => tasks.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  startAt: timestamp("start_at").notNull(),
  endAt: timestamp("end_at"),
  goalId: text("goal_id").references(() => goals.id, { onDelete: "set null" }),
  reason: text("reason").notNull(),
  seenUpdatedAt: timestamp("seen_updated_at"),
  state: text("state", { enum: ["pending", "accepted", "declined"] }).default("pending").notNull(),
  // Goals ticket 23: a planning session's new milestone (an "add" due on startAt's day); accepting links it to goalId with these criteria.
  criteria: jsonb("criteria").$type<string[]>(),
  // Goals ticket 29: a new sub-task ("subtask") or an attached document ("attach") hangs off an existing task
  // (parentId) or a new task of the same draft (parentItemId); "attach" copies documentId to the task on accept.
  parentId: text("parent_id").references(() => tasks.id, { onDelete: "cascade" }),
  parentItemId: text("parent_item_id"),
  documentId: text("document_id").references(() => coachDocuments.id, { onDelete: "cascade" }),
  // Goals ticket 30: a "move" to another project or section (drafts.ts DraftPlace); checked again when accepted.
  // Coach actions: a new task goes there too; projectItemId: a "project" item of the same draft.
  place: jsonb("place").$type<{ projectId: string | null; sectionId: string | null; label: string; keepsDate?: true; projectItemId?: string }>(),
  // UNUSED since 2026-12-15 (the "horizon" op's value); drop with tasks.horizon.
  horizon: text("horizon", { enum: ["now", "next", "later"] }),
  // Coach actions: an "edit" (and an add, sub-task or move) sets these (drafts.ts DraftChanges).
  changes: jsonb("changes").$type<{ title?: string; status?: "todo" | "in_progress"; priority?: number; addLabels?: string[]; removeLabels?: string[] }>(),
}, table => [index("coach_draft_items_draft_idx").on(table.draftId)]);

// Goals ticket 21: a goal's last Coach recommendation, reused while inputsHash
// (facts, provider, model, day) is unchanged. dismissedAt hides it for the rest
// of that season week; a new text keeps the dismissal.
export const coachRecommendations = pgTable("coach_recommendations", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  goalId: text("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
  inputsHash: text("inputs_hash").notNull(),
  text: text("text").notNull(),
  dismissedAt: timestamp("dismissed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.goalId] })]);

// Ticket 21: one row each time an open task's date or time changed, written by
// the task_moves_log() trigger (drizzle/0034) so every write path counts.
// `fromDate` is where it was; recurring completions are not moves.
export const taskMoves = pgTable("task_moves", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  fromDate: timestamp("from_date").notNull(),
  toDate: timestamp("to_date"),
  movedAt: timestamp("moved_at").defaultNow().notNull(),
}, table => [index("task_moves_user_moved_idx").on(table.userId, table.movedAt)]);

// Goals ticket 22: the Coach chat, kept per user. An assistant turn that
// proposed changes points at its Draft (kind "chat"); the draft holds them.
export const coachChatMessages = pgTable("coach_chat_messages", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["user", "assistant"] }).notNull(),
  content: text("content").notNull(),
  draftId: text("draft_id").references(() => coachDrafts.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [index("coach_chat_messages_user_created_idx").on(table.userId, table.createdAt)]);

// Goals ticket 29: a document attached to the Coach chat (the session): its
// bytes (base64, as task_attachments) and the text extracted on upload (null
// for images). Cleared with the chat; copied to a task only when an "attach"
// draft item is accepted.
export const coachDocuments = pgTable("coach_documents", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mediaType: text("media_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  content: text("content").notNull(),
  text: text("text"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [index("coach_documents_user_idx").on(table.userId)]);

// Goals ticket 24: a Pattern the Coach learned about how the user works, with
// the facts behind it (`evidence`) and what it was learned from (`source`).
// The user edits (editedAt) or deletes any; Coach prompts read only these rows.
export const coachPatterns = pgTable("coach_patterns", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  statement: text("statement").notNull(),
  evidence: text("evidence").notNull(),
  source: text("source").notNull(),
  learnedAt: timestamp("learned_at").defaultNow().notNull(),
  editedAt: timestamp("edited_at"),
}, table => [index("coach_patterns_user_idx").on(table.userId)]);

// Goals ticket 25: the Coach's goal suggestions for one task by meaning, reused
// while inputsHash (the task's text, the candidate goals, provider, model) is unchanged.
export const coachGoalSuggestions = pgTable("coach_goal_suggestions", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  inputsHash: text("inputs_hash").notNull(),
  goalIds: jsonb("goal_ids").$type<string[]>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.taskId] })]);

// Ticket 25: the time a week the user has for primary goals, and the Coach's
// last estimate of what they need (reused while inputsHash is unchanged).
export const coachCapacity = pgTable("coach_capacity", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  availableMinutes: integer("available_minutes"),
  inputsHash: text("inputs_hash"),
  estimate: jsonb("estimate").$type<{ goalId: string; minutesPerWeek: number; reason: string }[]>(),
  updatedAt: timestamp("updated_at").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export const savedFilters = pgTable("saved_filters", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  // Ticket 14's structured definition. Rows saved since carry a Todoist-style
  // `query` instead (packages/server/src/filter-query.ts) and a null definition.
  definition: jsonb("definition"),
  query: text("query"),
  description: text("description"),
  color: text("color"),
  favorite: boolean("favorite").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [index("saved_filters_userId_idx").on(table.userId)]);

export const taskRelations = relations(tasks, ({ one }) => ({
  project: one(projects, {
    fields: [tasks.projectId],
    references: [projects.id],
  }),
}));

// One row per connected Google account. Backs the account-level "Show
// events in Today/Upcoming" master toggle — gates rendering only, not sync,
// so flipping it back on is instant.
export const calendarAccountSettings = pgTable("calendar_account_settings", {
  accountId: text("account_id")
    .primaryKey()
    .references(() => account.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  showEvents: boolean("show_events").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const syncedCalendars = pgTable(
  "synced_calendars",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => account.id, { onDelete: "cascade" }),
    googleCalendarId: text("google_calendar_id").notNull(),
    summary: text("summary").notNull(),
    color: text("color").notNull(),
    // Per-calendar visibility (the eye icon) — gates sync + rendering.
    // Turning this off stops the watch channel and clears the cache.
    enabled: boolean("enabled").default(true).notNull(),
    syncToken: text("sync_token"),
    syncedAt: timestamp("synced_at"),
    channelId: text("channel_id"),
    resourceId: text("resource_id"),
    channelExpiresAt: timestamp("channel_expires_at"),
    // Two-way task sync: this row only feeds Google edits back into the tasks
    // pushed to this calendar (calendar.ts); its events are not cached or shown.
    tasksOnly: boolean("tasks_only").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("synced_calendars_userId_idx").on(table.userId),
    uniqueIndex("synced_calendars_account_calendar_idx").on(table.accountId, table.googleCalendarId),
  ],
);

export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    calendarId: text("calendar_id")
      .notNull()
      .references(() => syncedCalendars.id, { onDelete: "cascade" }),
    // Denormalized for the Today/Upcoming read path — avoids a join through
    // syncedCalendars just to filter by user.
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    googleEventId: text("google_event_id").notNull(),
    title: text("title").notNull(),
    start: timestamp("start").notNull(),
    end: timestamp("end").notNull(),
    allDay: boolean("all_day").default(false).notNull(),
    eventType: text("event_type"),
    htmlLink: text("html_link"),
    // Why Todalo can't move it (calendar-inbound.ts eventReadOnly): "calendar" | "organizer" | "type"; null = movable.
    readOnly: text("read_only"),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("calendar_events_calendar_google_idx").on(table.calendarId, table.googleEventId),
    index("calendar_events_userId_start_idx").on(table.userId, table.start),
  ],
);

// One row per user, holding global app preferences. Extend with more
// fields (time format, date format, week start) as they're built — not
// done yet, see .scratch/smart-quick-add/spec.md.
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  smartDateRecognitionEnabled: boolean("smart_date_recognition_enabled").default(true).notNull(),
  // Set once the post-sign-up "Import from Todoist?" prompt was answered.
  importPromptSeenAt: timestamp("import_prompt_seen_at"),
  // free | pro | lifetime (packages/server/src/plans.ts). Stripe's webhook sets it (billing-store.ts); by hand otherwise.
  plan: text("plan").$type<"free" | "pro" | "lifetime">().default("free").notNull(),
  // Stripe: the account's customer (reused by every checkout and the billing portal) and the
  // subscription that made it Pro; only that subscription's end takes Pro away.
  stripeCustomerId: text("stripe_customer_id").unique(),
  stripeSubscriptionId: text("stripe_subscription_id"),
  // Founding member: bought Lifetime at the founders' price (the first 100 buyers, the founders' coupon).
  founder: boolean("founder").notNull().default(false),
  // The free trial: Pro until this moment (set once, never cleared, so a trial runs once per account).
  trialEndsAt: timestamp("trial_ends_at"),
  // When the trial offer last showed, on any device (the weekly offer waits 7 days from it).
  trialOfferAt: timestamp("trial_offer_at"),
  // Trial reminder emails sent: 1 after "a week left", 2 after "ends in a day or two" (trial-reminders.ts).
  trialReminders: smallint("trial_reminders").notNull().default(0),
  // Onboarding's survey (how they found todalo, what they used, their goals); null when skipped or never asked.
  onboardingAnswers: jsonb("onboarding_answers").$type<{ source: string | null; previous: string | null; goals: string[] }>(),
  // Goals ticket 01: hides the sidebar's Goals section; goals keep their data.
  goalsHidden: boolean("goals_hidden").default(false).notNull(),
  // Goals ticket 28: Settings › Coach "Share event titles with the AI"; off sends only busy times.
  coachShareEventTitles: boolean("coach_share_event_titles").default(false).notNull(),
  // The highest level whose level-up screen showed, on any device; only goes up. Null until the
  // first progress read sets it to the level then (no backlog celebration). progress-store.ts.
  levelSeen: integer("level_seen"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

// Which external item (e.g. a Todoist task) became which local row, so a
// re-run import skips what it already brought in. localId is polymorphic by
// `kind` (no FK); an import treats a mapping whose local row is gone as unmapped.
export const importMappings = pgTable("import_mappings", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  kind: text("kind").$type<"project" | "section" | "task" | "label">().notNull(),
  externalId: text("external_id").notNull(),
  localId: text("local_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, table => [uniqueIndex("import_mappings_external_idx").on(table.userId, table.provider, table.kind, table.externalId)]);

export const userKeyboardPreferences = pgTable("user_keyboard_preferences", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  preferences: jsonb("preferences").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Settings › Appearance and Sidebar: the account's design and sidebar layout, one
// versioned document (packages/server/src/personalization-dto.ts validates it).
export const userPersonalization = pgTable("user_personalization", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  document: jsonb("document").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const userSettingsRelations = relations(userSettings, ({ one }) => ({
  user: one(user, {
    fields: [userSettings.userId],
    references: [user.id],
  }),
}));

export const calendarAccountSettingsRelations = relations(calendarAccountSettings, ({ one }) => ({
  account: one(account, {
    fields: [calendarAccountSettings.accountId],
    references: [account.id],
  }),
}));

export const syncedCalendarsRelations = relations(syncedCalendars, ({ one, many }) => ({
  account: one(account, {
    fields: [syncedCalendars.accountId],
    references: [account.id],
  }),
  events: many(calendarEvents),
}));

export const calendarEventRelations = relations(calendarEvents, ({ one }) => ({
  calendar: one(syncedCalendars, {
    fields: [calendarEvents.calendarId],
    references: [syncedCalendars.id],
  }),
}));

// Live sync (packages/server/src/sync.ts): one row per changed entity, kept
// current by the sync_touch() triggers in drizzle/0024_sync_changes.sql on
// every table the client caches. `xid` is the last writing transaction; the
// delta cursor is a snapshot xmin, so a late commit can never be skipped. No
// FK to user: rows are written while a user's data cascades away.
export const syncChanges = pgTable("sync_changes", {
  userId: text("user_id").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id").notNull(),
  xid: bigint("xid", { mode: "number" }).notNull(),
}, table => [primaryKey({ columns: [table.entity, table.entityId] }), index("sync_changes_user_xid_idx").on(table.userId, table.xid)]);

// Progress (packages/server/src/progress.ts): one row per finished thing (a task
// occurrence, a goal milestone, a ritual run). XP, levels, streaks and badges are
// derived on read; `ref` makes a replay or a complete-reopen-complete count once
// (a task's ID, `<id>@<due date>` for a recurring occurrence, a ritual run's ID).
// `detail` is the ritual kind. Starts empty: history before it is not counted.
export const progressEventKind = pgEnum("progress_event_kind", ["task", "milestone", "ritual"]);
export const progressEvents = pgTable("progress_events", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  kind: progressEventKind("kind").notNull(),
  ref: text("ref").notNull(),
  detail: text("detail"),
  at: timestamp("at").defaultNow().notNull(),
}, table => [uniqueIndex("progress_events_user_kind_ref_idx").on(table.userId, table.kind, table.ref)]);
