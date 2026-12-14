import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { settingsBackground } from "./settings-nav";
import { Mic, Square } from "lucide-react";
import { coachReads, reads, ritualReads, rituals, seasonReads, seasons } from "./runtime";
import { askCoach } from "./coach-bar";
import { STALE_DAYS, TIDY_PROMPT, staleTasks } from "../../../packages/server/src/task-dto";
import { seasonMutations, type NextSeason } from "./seasons";
import { EndSeasonStep, seasonRange } from "./season-views";
import { addDays, dueRituals, readyBodies, readyOnToday, readyRituals, readyTitles, ritualMutations, type PlanningAnswer, type RatingDto, type RitualKind, type RitualRun, type RitualSettingsEdit, type RitualsDto } from "./rituals";
import { eveningReviewCopy, RatingHistory, RitualPanel, RitualSettingsForm, ReadyRituals, DueRitualsNav, seasonReviewCopy, WeekSummary, weeklyReviewCopy } from "./ritual-views";
import { createRambleRecorder, type RambleView } from "./ramble";
import { platform } from "./ramble-screen";
import { showCalendarDay, useDisplay } from "./schedule-views";
import { parseDayKey } from "./schedule";
import { askNotificationPermission, canNotify, dismissedFor, dismissFor, firstTimeFor, notifiedFor, notifyReady } from "./ritual-notify";
import type { NudgeDto } from "../../../packages/server/src/nudges";
import { isPushed, NUDGE, registerPush } from "./push";
import { reopenLive } from "./calendar";
import { localZone } from "./seasons";
import { openPlan } from "./schedule-screens";
import { planRitual } from "./plan-views";
import { LoadFailure } from "./goal-views";
import { Button, Hint } from "./ui";
import { openPlanning } from "./planning-screens";
import { proLocked } from "./paywall";
import { patternMutations } from "./patterns";
import { reportCoachError } from "./coach-errors";
import { CardsSkeleton } from "./skeletons";
import { EveningReview } from "./evening-review";
import { markStep } from "./onboarding";

// Goals ticket 11: ritual settings, the sidebar entry and the step runner in the right sidebar.

const OPEN = "todalo:ritual";
/** Opens a ritual's panel from anywhere (sidebar, schedule item, keyboard). */
export const openRitual = (kind: RitualKind = "checkIn") => window.dispatchEvent(new CustomEvent(OPEN, { detail: kind }));
const SHOW_PLAN = "todalo:show-plan";
/** Ticket 21: the week of `day` on Upcoming as a calendar with the Plan open (where a week draft shows), from any page. */
export const showWeekPlan = (day: string) => window.dispatchEvent(new CustomEvent(SHOW_PLAN, { detail: day }));
/** A tapped push on the Mac (src-tauri/src/push.rs), with its in-app url. */
const NOTIFICATION_OPEN = "todalo:notification-open";

const ritualNames: Record<RitualKind, string> = { checkIn: "Check-in", eveningReview: "Evening review", weeklyReview: "Weekly review", seasonReview: "Season review" };
const nudgeKinds = ["statusDrop", "missedTask", "missedCheckIn"] as const;

function useRitualWrites(userId: string) {
  const cache = useQueryClient();
  const writes = useMemo(() => ritualMutations(rituals, cache, userId), [cache, userId]);
  const seasonWrites = useMemo(() => seasonMutations(seasons, cache, userId), [cache, userId]);
  return {
    save: useMutation({ mutationFn: writes.save, meta: { action: () => "save your ritual settings" } }),
    record: useMutation({ mutationFn: writes.record, onSuccess: (_, run) => { if (run.kind === "checkIn" && run.status === "completed") markStep("checkIn"); }, meta: { action: (run: RitualRun) => `${run.status === "skipped" ? "skip" : "save"} the ${ritualNames[run.kind]}` } }),
    // Ticket 14: the existing End season write (carrying goals into the next season), then the review's own ratings.
    review: useMutation({
      mutationFn: async ({ seasonId, period, ratings, next }: { seasonId: string; period: string; ratings: RatingDto[]; next: NextSeason | null }) => {
        await seasonWrites.end(seasonId, next);
        await writes.record({ kind: "seasonReview", period, status: "completed", ratings, planning: null });
      },
      meta: { action: () => "finish the Season review" },
    }),
  };
}

/** The daily ritual items' task IDs: opening one starts its ritual (Check-in, Evening review) instead of the task sheet. */
export function useRitualTaskIds(userId: string): ReadonlyMap<string, RitualKind> {
  const data = useQuery(ritualReads.state(userId)).data;
  return useMemo(() => new Map((["checkIn", "eveningReview"] as const).flatMap(kind =>
    data?.settings[kind].enabled && data[kind].taskId ? [[data[kind].taskId!, kind] as const] : [])), [data]);
}

/**
 * Saves ritual settings, first asking for notification permission when a notifying ritual
 * (or notifications) is turned on (Settings › Rituals and onboarding).
 */
export function useSaveRitualSettings(userId: string) {
  const { save } = useRitualWrites(userId);
  return (before: RitualSettingsEdit, settings: RitualSettingsEdit) => {
    // Ticket 14b: ask for notification permission when a notifying ritual (or notifications) is first turned on.
    const turnedOn = (["checkIn", "eveningReview", "weeklyReview"] as const).some(kind => settings[kind].enabled && !before[kind].enabled) || (settings.notify && !before.notify);
    // Ticket 27: likewise when an accountability notification is turned on. Once allowed, the live stream
    // reopens asking for nudges (with the time zone) and the server can push them while todalo is closed.
    if ((settings.notify && turnedOn) || nudgeKinds.some(kind => settings.nudges[kind] && !before.nudges[kind]) || (settings.workReminder?.enabled && !before.workReminder?.enabled)) {
      void askNotificationPermission().then(async () => { if (await canNotify()) { reopenLive(); await registerPush(localZone()); } });
    }
    save.mutate(settings);
  };
}

export function RitualSettingsScreen({ userId }: { userId: string }) {
  const query = useQuery(ritualReads.state(userId));
  const saveSettings = useSaveRitualSettings(userId);
  const navigate = useNavigate();
  const location = useLocation();
  if (query.status === "pending") return <CardsSkeleton rows={3} label="Loading rituals" />;
  if (!query.data) return <LoadFailure error={query.error} onRetry={() => void query.refetch()} />;
  const before = { ...query.data.settings, workReminder: query.data.workReminder };
  return <RitualSettingsForm settings={before} onChange={settings => saveSettings(before, settings)}
    // Opening one closes Settings: the ritual panel sits beside the page.
    rituals={query.data} onOpen={(kind) => { navigate(settingsBackground(location) ?? "/today"); openRitual(kind); }} />;
}

/** The sidebar's cue for due rituals; re-checked each minute so one appears when its time comes. */
export function RitualsSidebar({ userId }: { userId: string }) {
  const query = useQuery(ritualReads.state(userId));
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(timer); }, []);
  return query.data ? <DueRitualsNav due={dueRituals(query.data, now)} onStart={openRitual} /> : null;
}

/**
 * The phone's Today card: only rituals ready now (hidden from md up); re-checked each minute.
 * × hides one on this device until its next period; it stays in the sidebar and its notification.
 */
export function TodayRituals({ userId }: { userId: string }) {
  const query = useQuery(ritualReads.state(userId));
  const [now, setNow] = useState(() => new Date());
  // This session's dismissals too, so × works where storage is unavailable.
  const [hidden, setHidden] = useState<readonly string[]>([]);
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(timer); }, []);
  const rituals = query.data;
  if (!rituals) return null;
  const dismissed = (kind: RitualKind, period: string) => hidden.includes(`${kind}:${period}`) || dismissedFor(userId, kind, period);
  return <ReadyRituals due={readyOnToday(rituals, now, dismissed)} onStart={openRitual} onDismiss={kind => {
    const period = rituals[kind].period ?? "";
    dismissFor(userId, kind, period);
    setHidden(list => [...list, `${kind}:${period}`]);
  }} />;
}

/**
 * Spoken context through Ramble's capture: each phrase Ramble segments is
 * appended as text when the user stops. Nothing is saved as a task.
 */
export function VoiceContext({ onText }: { onText: (text: string) => void }) {
  const [view, setView] = useState<RambleView | null>(null);
  const recorder = useRef<ReturnType<typeof createRambleRecorder> | null>(null);
  const said = (current: RambleView | null) => (current?.state?.todos ?? []).map(todo => todo.title).join(". ");
  const stop = () => {
    const text = said(recorder.current?.view() ?? null);
    recorder.current?.dispose();
    recorder.current = null;
    setView(null);
    if (text) onText(text);
  };
  useEffect(() => () => recorder.current?.dispose(), []);
  const listening = view !== null && view.status !== "error";
  return <div className="flex flex-wrap items-center gap-2">
    <Button type="button" variant="outline" size="sm" data-ritual-action="voice" aria-pressed={listening}
      onClick={() => {
        if (recorder.current) { stop(); return; }
        recorder.current = createRambleRecorder(platform({ defaultDueDate: null, smartRecognition: false }), setView);
        recorder.current.open();
      }}>
      {recorder.current ? <><Square />Stop</> : <><Mic />Speak</>}
    </Button>
    {view && <Hint aria-live="polite" className="min-w-0 flex-1 truncate">{view.error ?? (said(view) || (view.status === "listening" ? "Listening…" : "Starting microphone…"))}</Hint>}
  </div>;
}

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Ticket 14b: while the app runs, checks every 30 seconds whether a ritual's
 * time has come (readyRituals) and notifies once per ritual and period.
 * A device the server pushes to gets none here: the server pushes rituals too (nudges.ts ritualReady).
 */
function useRitualNotifications(userId: string, data: RitualsDto | undefined, refetch: () => Promise<{ data?: RitualsDto }>) {
  const latest = useRef({ data, refetch });
  latest.current = { data, refetch };
  useEffect(() => {
    const due = (state: RitualsDto | undefined) => {
      const now = new Date();
      return state ? readyRituals(state, `${pad(now.getHours())}:${pad(now.getMinutes())}`, now.getDay()) : [];
    };
    let fetchedAt = 0;
    const tick = async () => {
      const ready = due(latest.current.data);
      if (!ready.length || isPushed()) return;
      // Already notified for every due ritual: a fresh read matters only if the cached state is old
      // (a new period), so every 5 minutes instead of every 30 seconds for the rest of the day.
      if (ready.every(({ kind, period }) => notifiedFor(userId, kind, period)) && Date.now() - fetchedAt < 5 * 60_000) return;
      fetchedAt = Date.now();
      // The cached state may be hours old: confirm against a fresh read before notifying.
      for (const { kind, period } of due((await latest.current.refetch()).data)) {
        if (firstTimeFor(userId, kind, period)) void notifyReady(readyTitles[kind], readyBodies[kind], () => openRitual(kind));
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 30_000);
    return () => clearInterval(timer);
  }, [userId]);
}

/**
 * Ticket 27: shows the accountability notifications the live stream brings
 * (the server applies the toggles, quiet hours and the cap of two a day).
 * A device the server pushes to gets none here: its push shows them (push.ts).
 * Each key shows once per account and session; its tag merges open tabs' copies.
 */
function useNudges(userId: string) {
  const navigate = useNavigate();
  const latest = useRef(navigate);
  latest.current = navigate;
  useEffect(() => {
    const shown = new Set<string>();
    const open = (nudge: NudgeDto) => {
      if (nudge.kind === "missedCheckIn") openRitual("checkIn");
      else if (nudge.kind === "ritualReady") openRitual(nudge.ritual);
      else if (nudge.kind === "idleDay") latest.current("/today");
      else if (nudge.taskId) latest.current(`/tasks/${encodeURIComponent(nudge.taskId)}`);
      else if (nudge.goalId) latest.current(`/goals/${encodeURIComponent(nudge.goalId)}`);
    };
    const show = (event: Event) => {
      const nudge = (event as CustomEvent<NudgeDto>).detail;
      if (shown.has(nudge.key)) return;
      shown.add(nudge.key);
      void notifyReady(nudge.title, nudge.body, () => open(nudge), nudge.key);
    };
    window.addEventListener(NUDGE, show);
    return () => window.removeEventListener(NUDGE, show);
  }, [userId]);
}

/**
 * Ticket 14c: the Check-in plans today in the Plan sidebar beside Today's
 * calendar (no separate cards; rules in planGroups). This only opens Today and
 * hands the sidebar its header, Skip and Done while it runs.
 */
function CheckInRitual({ userId, state, onShowToday, onClose }: { userId: string; state: RitualsDto; onShowToday: () => void; onClose: () => void }) {
  const { record } = useRitualWrites(userId);
  const { period, status } = state.checkIn;
  const done = (run: Omit<RitualRun, "kind" | "period">) => { record.mutate({ kind: "checkIn", period, ...run }); onClose(); };
  useEffect(() => { onShowToday(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    planRitual.set({ status, pending: record.isPending, onDone: () => done({ status: "completed", ratings: [] }), onSkip: () => done({ status: "skipped", ratings: [] }), onClose });
  });
  useEffect(() => () => planRitual.set(null), []);
  return null;
}

/** The right-sidebar ritual panel, beside every screen; never blocks the rest of the app. */
export function RitualHost({ userId }: { userId: string }) {
  const [open, setOpen] = useState<RitualKind | null>(null);
  const query = useQuery(ritualReads.state(userId));
  const season = useQuery({ ...seasonReads.current(userId), enabled: open !== null });
  const weekly = useQuery({ ...ritualReads.weekly(userId), enabled: open === "weeklyReview" });
  const looking = useQuery({ ...ritualReads.seasonReview(userId), enabled: open === "seasonReview" });
  // Goals ticket 32: the Weekly review's nudge counts the stale tasks.
  const tasks = useQuery({ ...reads.today(userId), enabled: open === "weeklyReview" });
  const { record, review } = useRitualWrites(userId);
  const connected = Boolean(useQuery(coachReads.provider(userId)).data?.provider);
  const cache = useQueryClient();
  useRitualNotifications(userId, query.data, query.refetch);
  useNudges(userId);
  // Ticket 27: once per start and account, lets the server push nudges while todalo is closed.
  // Even with every toggle off: the upsert moves a shared device off the previous account's nudges.
  useEffect(() => { void canNotify().then(allowed => allowed && registerPush(localZone())); }, [userId]);
  // Ending refetches the season before the review closes: keep showing the season under review meanwhile.
  const reviewed = useRef<typeof season.data>(undefined);
  if (!review.isPending) reviewed.current = season.data;
  const shown = review.isPending ? reviewed.current : season.data;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const display = useDisplay();
  // "help" plans by hand: Today (ticket 12) or next week on Upcoming (ticket 13) as a
  // calendar with the Plan sidebar open. ponytail: no AI involved; tickets 19
  // and 20 add the Coach's drafts on these same schedules.
  const [plan, setPlan] = useState<{ path: "/today" | "/upcoming"; day?: string } | null>(null);
  useEffect(() => {
    if (!plan || pathname !== plan.path) return;
    // The calendar is Pro: on Free, Today's list plans in place (TodayPlan) instead of opening the paywall.
    if (display.layout !== "calendar" && !(plan.path === "/today" && proLocked())) display.set({ layout: "calendar" });
    if (plan.day) { if (display.calendarRange !== "week") display.set({ calendarRange: "week" }); showCalendarDay(parseDayKey(plan.day)); }
    openPlan();
    setPlan(null);
  }, [plan, pathname, display]);
  useEffect(() => {
    const start = (event: Event) => setOpen((event as CustomEvent<RitualKind>).detail);
    const show = (event: Event) => { navigate("/upcoming"); setPlan({ path: "/upcoming", day: (event as CustomEvent<string>).detail }); };
    // e.g. /today?ritual=checkIn, which the effect below opens.
    const tapped = (event: Event) => navigate((event as CustomEvent<string>).detail);
    window.addEventListener(OPEN, start);
    window.addEventListener(SHOW_PLAN, show);
    window.addEventListener(NOTIFICATION_OPEN, tapped);
    return () => { window.removeEventListener(OPEN, start); window.removeEventListener(SHOW_PLAN, show); window.removeEventListener(NOTIFICATION_OPEN, tapped); };
  }, [navigate]);
  // Ticket 27: a pushed Check-in nudge opens /today?ritual=checkIn (public/sw.js); after the listener above.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const kind = params.get("ritual");
    if (!kind) return;
    setParams(next => { next.delete("ritual"); return next; }, { replace: true });
    if (Object.hasOwn(ritualNames, kind)) openRitual(kind as RitualKind);
  }, [params, setParams]);
  if (!open || !query.data || season.status === "pending") return null;
  const goals = (shown?.season?.goals ?? []).filter(goal => !goal.archived).map(({ goalId, title, color, icon }) => ({ goalId, title, color, icon }));
  const voice = (append: (text: string) => void) => <VoiceContext onText={append} />;
  const close = () => setOpen(null);
  // Ticket 14c: the Check-in runs in Today's Plan sidebar, beside the calendar.
  if (open === "checkIn") return <CheckInRitual userId={userId} state={query.data} onShowToday={() => { navigate("/today"); setPlan({ path: "/today" }); }} onClose={close} />;
  // The Evening review redesign (2026-11-30): a full-window wind-down with Sprout (evening-review.tsx).
  if (open === "eveningReview") {
    const { period, status } = query.data.eveningReview;
    return <EveningReview key={period} userId={userId} period={period} status={status} goals={goals} pending={record.isPending}
      onFinish={(ratings, reflection) => record.mutate({ kind: "eveningReview", period, status: "completed", ratings, reflection })}
      onSkip={() => { record.mutate({ kind: "eveningReview", period, status: "skipped", ratings: [] }); close(); }} onClose={close} />;
  }
  if (open === "seasonReview") {
    const current = shown?.season;
    if (!current || looking.status === "pending") return null;
    const period = current.startDate;
    const status = query.data.seasonReview.period === period ? query.data.seasonReview.status : null;
    return <RitualPanel key={period} copy={seasonReviewCopy(seasonRange(current))} goals={goals} status={status} pending={record.isPending || review.isPending}
      initial={looking.data?.ratings} voice={voice}
      summary={goalId => {
        if (!looking.data) return <LoadFailure error={looking.error} onRetry={() => void looking.refetch()} />;
        return <RatingHistory goalId={goalId} history={looking.data.goals.find(item => item.goalId === goalId)?.history ?? []} />;
      }}
      final={(ratings, back) => <EndSeasonStep season={current} back={back} write={{ pending: review.isPending, error: review.error?.message ?? null }}
        onEnd={async next => { await review.mutateAsync({ seasonId: current.id, period, ratings, next }); close(); navigate("/season"); }} />}
      onFinish={() => undefined} onSkip={() => { record.mutate({ kind: "seasonReview", period, status: "skipped", ratings: [] }); close(); }} onClose={close} />;
  }
  if (weekly.status === "pending") return null;
  // The week summary failing to load never blocks rating the week.
  const { period, status } = query.data.weeklyReview;
  const nextWeek = weekly.data?.nextWeek ?? addDays(period, 7);
  const done = (run: Omit<RitualRun, "kind" | "period">) => {
    const recorded = record.mutateAsync({ kind: "weeklyReview", period, ...run });
    close();
    // Goals ticket 24: a finished Weekly review is when the Coach learns patterns (one model call; Settings › Coach shows them).
    if (connected && run.status === "completed") void recorded.then(() => patternMutations(cache, userId).learn()).then(result => { reportCoachError(result.error, { background: true }); }).catch(() => undefined);
  };
  // Ticket 32: "12 tasks untouched for 30+ days. Tidy up with the Coach?" (with a provider, and only when there are some).
  const stale = connected && tasks.data ? staleTasks(tasks.data.tasks, new Date()).length : 0;
  const notice = stale > 0 && <div className="flex items-center gap-2 rounded-md border border-border p-2 text-sm" data-weekly-tidy="">
    <span className="flex-1">{stale === 1 ? "1 task" : `${stale} tasks`} untouched for {STALE_DAYS}+ days. Tidy up with the Coach?</span>
    <Button type="button" variant="outline" size="sm" onClick={() => askCoach(TIDY_PROMPT)} data-ritual-action="tidy-up">Tidy up</Button>
  </div>;
  return <RitualPanel key={period} copy={weeklyReviewCopy(period)} goals={goals} status={status} pending={record.isPending} initial={weekly.data?.ratings} voice={voice} notice={notice}
    summary={goalId => {
      if (!weekly.data) return <LoadFailure error={weekly.error} onRetry={() => void weekly.refetch()} />;
      const week = weekly.data.goals.find(item => item.goalId === goalId);
      return week && <WeekSummary week={week} />;
    }}
    onFinish={(ratings: RatingDto[], planning: PlanningAnswer) => {
      done({ status: "completed", ratings, planning });
      if (planning === "help") { navigate("/upcoming"); setPlan({ path: "/upcoming", day: nextWeek }); }
    }}
    // Ticket 23: finish the review, then plan a goal with the Coach (only with a provider).
    onCoachPlan={connected ? (ratings) => { done({ status: "completed", ratings, planning: "help" }); openPlanning({ source: "review" }); } : undefined}
    onSkip={() => done({ status: "skipped", ratings: [] })} onClose={close} />;
}
