import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { queryOptions, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type { CalendarAccountDto, CalendarEventDto, CalendarVisibilityInput } from "../../../packages/server/src/calendar-input";
import type { NudgeDto } from "../../../packages/server/src/nudges";
import type { TaskDto } from "./tasks";
import { localZone } from "./seasons";
import { browserNotifies, canNotify } from "./ritual-notify";
import { AccountTransportError, nativeAccountError, type AccountErrorCode } from "./errors";
import { dayKey } from "./schedule";
import { change, optimistic } from "./optimistic";

export type { CalendarAccountDto, CalendarEventDto, CalendarVisibilityInput };

/** Connected Google calendars (ticket 20). Provider tokens stay on the server. */
export interface CalendarTransport {
  events(): Promise<CalendarEventDto[]>;
  accounts(): Promise<CalendarAccountDto[]>;
  showEvents(accountId: string, showEvents: boolean): Promise<void>;
  setVisible(accountId: string, calendar: CalendarVisibilityInput): Promise<void>;
  resync(accountId: string): Promise<void>;
  disconnect(accountId: string): Promise<void>;
}

const statusCodes: Record<number, AccountErrorCode> = { 400: "INVALID_INPUT", 401: "UNAUTHENTICATED", 403: "SAVE_FAILED", 404: "CALENDAR_NOT_FOUND" };

export function browserCalendarTransport(fetcher: typeof fetch = fetch): CalendarTransport {
  async function request(method: string, path: string, body?: unknown) {
    let response: Response;
    try {
      response = await fetcher(`/api/v1/calendar${path}`, {
        method, credentials: "same-origin", cache: "no-store",
        ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
    } catch { throw new AccountTransportError("CONNECTION_FAILED"); }
    if (!response.ok) throw new AccountTransportError(statusCodes[response.status] ?? (method === "GET" ? "CALENDAR_UNAVAILABLE" : "SAVE_FAILED"));
    return response.json().catch(() => null);
  }
  const account = (id: string) => `/accounts/${encodeURIComponent(id)}`;
  return {
    events: async () => parseEvents(await request("GET", "/events")),
    accounts: async () => parseAccounts(await request("GET", "/accounts")),
    showEvents: async (id, showEvents) => { await request("PATCH", account(id), { showEvents }); },
    setVisible: async (id, calendar) => { await request("PATCH", `${account(id)}/calendars`, calendar); },
    resync: async (id) => { await request("POST", `${account(id)}/resync`); },
    disconnect: async (id) => { await request("DELETE", account(id)); },
  };
}

export function calendarTransport(): CalendarTransport {
  if (!isTauri()) return browserCalendarTransport();
  const command = async (name: string, args?: Record<string, unknown>) => {
    try { return await invoke(name, args); }
    catch (error) { throw error instanceof AccountTransportError ? error : nativeAccountError(error); }
  };
  // Fixed native commands; Rust validates the account ID and attaches the Keychain bearer.
  return {
    events: async () => parseEvents(await command("calendar_events")),
    accounts: async () => parseAccounts(await command("calendar_accounts")),
    showEvents: async (accountId, showEvents) => { await command("show_calendar_account_events", { accountId, showEvents }); },
    setVisible: async (accountId, calendar) => { await command("set_calendar_visibility", { accountId, calendar }); },
    resync: async (accountId) => { await command("resync_calendar_account", { accountId }); },
    disconnect: async (accountId) => { await command("disconnect_calendar_account", { accountId }); },
  };
}

// Only allow-listed fields reach the cache. Colours become inline styles and
// links become hrefs, so both are checked here rather than trusted.
const hex = (value: unknown) => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#4285f4";
const httpsLink = (value: unknown) => { try { return typeof value === "string" && new URL(value).protocol === "https:" ? value : null; } catch { return null; } };
const text = (value: unknown) => { if (typeof value !== "string") throw new AccountTransportError("INVALID_RESPONSE"); return value; };
const instant = (value: unknown) => { const iso = text(value); if (Number.isNaN(Date.parse(iso))) throw new AccountTransportError("INVALID_RESPONSE"); return iso; };
const list = (body: unknown, key: string) => {
  const items = (body as Record<string, unknown> | null)?.[key];
  if (!Array.isArray(items)) throw new AccountTransportError("INVALID_RESPONSE");
  return items as Record<string, unknown>[];
};

export const parseEvents = (body: unknown): CalendarEventDto[] => list(body, "events").map(event => ({
  id: text(event.id), title: text(event.title), start: instant(event.start), end: instant(event.end),
  allDay: event.allDay === true, htmlLink: httpsLink(event.htmlLink), color: hex(event.color),
}));

export const parseAccounts = (body: unknown): CalendarAccountDto[] => list(body, "accounts").map(account => ({
  id: text(account.id), email: text(account.email), needsConsent: account.needsConsent === true,
  hasSyncError: account.hasSyncError === true, showEvents: account.showEvents !== false,
  calendars: list(account, "calendars").map(cal => ({ id: text(cal.id), summary: text(cal.summary), color: hex(cal.color), enabled: cal.enabled === true })),
}));

/**
 * The local day an event belongs to. Timed events: the viewer's local day of the
 * start instant. All-day events: the calendar date Google gave (stored as UTC
 * midnight), so they never slide to the previous day west of UTC.
 */
export const eventDayKey = (event: CalendarEventDto) => event.allDay ? event.start.slice(0, 10) : dayKey(new Date(event.start));

/** Events by day key, in start order (the server sorts by start). */
export function eventsByDay(events: CalendarEventDto[]) {
  const days = new Map<string, CalendarEventDto[]>();
  for (const event of events) days.set(eventDayKey(event), [...(days.get(eventDayKey(event)) ?? []), event]);
  return days;
}

export const calendarKeys = {
  all: (userId: string) => ["user", userId, "calendar"] as const,
  events: (userId: string) => ["user", userId, "calendar", "events"] as const,
  accounts: (userId: string) => ["user", userId, "calendar", "accounts"] as const,
};

export const calendarQueries = (transport: CalendarTransport) => ({
  events: (userId: string) => queryOptions({ queryKey: calendarKeys.events(userId), queryFn: () => transport.events() }),
  accounts: (userId: string) => queryOptions({ queryKey: calendarKeys.accounts(userId), queryFn: () => transport.accounts() }),
});

type Accounts = CalendarAccountDto[];
/**
 * Toggles flip and a disconnected account goes at once (optimistic.ts); a failure takes back only that change.
 * Every write refetches accounts and events; the live stream also tells the
 * user's other devices.
 */
export function calendarMutations(transport: CalendarTransport, cache: QueryClient, userId: string) {
  const key = calendarKeys.accounts(userId);
  const refresh = () => [{ queryKey: calendarKeys.all(userId) }];
  const accounts = <T,>(edit: (accounts: Accounts, input: T) => Accounts) => optimistic<T>(cache, { apply: (input) => [change<Accounts | undefined>(key, data => data && edit(data, input))], refresh });
  return {
    showEvents: {
      mutationFn: ({ accountId, showEvents }: { accountId: string; showEvents: boolean }) => transport.showEvents(accountId, showEvents),
      ...accounts<{ accountId: string; showEvents: boolean }>((list, input) => list.map(account => account.id === input.accountId ? { ...account, showEvents: input.showEvents } : account)),
      meta: { action: ({ showEvents }: { showEvents: boolean }) => showEvents ? "show this calendar account's events" : "hide this calendar account's events" },
    },
    setVisible: {
      mutationFn: ({ accountId, calendar }: { accountId: string; calendar: CalendarVisibilityInput }) => transport.setVisible(accountId, calendar),
      ...accounts<{ accountId: string; calendar: CalendarVisibilityInput }>((list, { accountId, calendar }) => list.map(account => account.id !== accountId ? account
        : { ...account, calendars: account.calendars.map(cal => cal.id === calendar.googleCalendarId ? { ...cal, enabled: calendar.visible } : cal) })),
      meta: { action: ({ calendar }: { calendar: CalendarVisibilityInput }) => calendar.visible ? "show the calendar" : "hide the calendar" },
    },
    // Nothing to show before the server has synced; only the toast on failure.
    resync: { mutationFn: (accountId: string) => transport.resync(accountId), ...accounts<string>(list => list), meta: { action: () => "resync the calendar" } },
    disconnect: { mutationFn: (accountId: string) => transport.disconnect(accountId), ...accounts<string>((list, accountId) => list.filter(account => account.id !== accountId)), meta: { action: () => "disconnect the calendar account" } },
  };
}

/**
 * Event links open Google Calendar. The browser follows the link (new tab); a
 * native WebView would navigate itself away, so Rust opens the system browser.
 */
export function openEvent(event: CalendarEventDto, click: { preventDefault(): void; stopPropagation(): void }) {
  click.stopPropagation();
  if (!isTauri() || !event.htmlLink) return;
  click.preventDefault();
  void invoke("open_calendar_event", { url: event.htmlLink }).catch(() => {});
}

/* Live updates: client side of GET /api/v1/stream (contract in packages/server/src/calendar-input.ts). */

/** What a task write's `sync` frame carries (calendar-input.ts contract): applied before the pull. */
export interface LiveWritten { tasks?: TaskDto[]; deleted?: string[] }
/** The frame's tasks and deleted IDs, kept only when well formed. */
export function liveWritten(frame: { tasks?: unknown; deleted?: unknown }): LiveWritten | undefined {
  const tasks = Array.isArray(frame.tasks) ? frame.tasks.filter((task): task is TaskDto => Boolean(task) && typeof task === "object" && typeof (task as TaskDto).id === "string") : [];
  const deleted = Array.isArray(frame.deleted) ? frame.deleted.filter((id): id is string => typeof id === "string") : [];
  return tasks.length || deleted.length ? { tasks, deleted } : undefined;
}

export interface LiveListener {
  ready(): void; change(topic: string, written?: LiveWritten): void; closed(error?: AccountTransportError): void;
  /**
   * Goals ticket 27: an accountability notification due now. Only a device that
   * can show it asks (sends its time zone): the server then counts it as delivered.
   */
  nudge?(nudge: NudgeDto): void;
}
/** Opens one stream; the returned function closes it. `closed` fires when it ends by itself. */
export interface LiveTransport { open(listener: LiveListener): () => void }

/** A nudge frame's NudgeDto, or null when malformed. */
function parseNudge(value: unknown): NudgeDto | null {
  const nudge = value as Partial<NudgeDto> | null;
  const text = (field: unknown) => typeof field === "string";
  const id = (field: unknown) => field == null || text(field);
  return nudge && text(nudge.key) && text(nudge.kind) && text(nudge.title) && text(nudge.body) && id(nudge.goalId) && id(nudge.taskId) ? nudge as NudgeDto : null;
}

/** Browser: same-origin EventSource with the cookie session. It reconnects by itself while it can. */
export function browserLiveTransport(create = (url: string) => new EventSource(url, { withCredentials: true })): LiveTransport {
  return {
    open(listener) {
      const source = create(browserNotifies() ? `/api/v1/stream?timeZone=${encodeURIComponent(localZone())}` : "/api/v1/stream");
      source.addEventListener("ready", () => listener.ready());
      source.addEventListener("change", (event) => {
        let frame: { topic?: unknown; tasks?: unknown; deleted?: unknown };
        try { frame = JSON.parse((event as MessageEvent).data); } catch { return; /* malformed frames are ignored */ }
        listener.change(String(frame.topic), liveWritten(frame));
      });
      source.addEventListener("nudge", (event) => {
        let nudge: NudgeDto | null = null;
        try { nudge = parseNudge(JSON.parse((event as MessageEvent).data)); } catch { /* malformed frames are ignored */ }
        if (nudge) listener.nudge?.(nudge);
      });
      source.onerror = () => { if (source.readyState === EventSource.CLOSED) listener.closed(); };
      return () => source.close();
    },
  };
}

type NativeLiveMessage = { type: "ready" } | { type: "change"; topic: string; tasks?: unknown; deleted?: unknown } | { type: "nudge"; nudge: NudgeDto } | { type: "closed"; error: string | null };
/** Native: Rust holds the bearer and forwards parsed frames over a channel. */
export function nativeLiveTransport(): LiveTransport {
  let current = 0;
  return {
    open(listener) {
      // Rust keeps one stream: opening replaces it, so only the newest may stop it.
      const id = ++current;
      let open = true;
      const channel = new Channel<NativeLiveMessage>();
      channel.onmessage = (message) => {
        if (!open) return;
        if (message.type === "ready") listener.ready();
        else if (message.type === "change") listener.change(message.topic, liveWritten(message));
        else if (message.type === "nudge") { const nudge = parseNudge(message.nudge); if (nudge) listener.nudge?.(nudge); }
        else { open = false; listener.closed(message.error ? nativeAccountError(message.error) : undefined); }
      };
      canNotify().then(allowed => open ? invoke("live_stream", { onEvent: channel, ...(allowed && { timeZone: localZone() }) }) : undefined)
        .catch((error) => { if (open) { open = false; listener.closed(nativeAccountError(error)); } });
      return () => { open = false; if (id === current) void invoke("stop_live_stream").catch(() => {}); };
    },
  };
}

export const liveTransport = (): LiveTransport => isTauri() ? nativeLiveTransport() : browserLiveTransport();

/**
 * Query keys each live topic invalidates. The `sync` topic is not here: it pulls
 * the delta instead (sync.ts); a topic neither knows is ignored, so the server
 * may add topics first.
 */
export const liveTopicKeys: Record<string, (userId: string) => QueryKey[]> = {
  calendar: (userId) => [calendarKeys.all(userId)],
};

const reopens = new Set<() => void>();
/** Ticket 27: reconnects the live stream once notifications are allowed, so it now asks for nudges. */
export const reopenLive = () => { for (const reopen of reopens) reopen(); };

/**
 * Keeps one live stream open for the signed-in user: refetches every live topic
 * when a connection opens (it may have missed changes) and when the app returns
 * to the foreground (iOS suspends streams), and the changed topic's queries on
 * each change. Reconnects with backoff; an expired session asks the account.
 */
export function startLiveUpdates({ transport, cache, userId, onUnauthenticated, sync, onNudge, delays = [1_000, 2_000, 5_000, 15_000, 30_000], page = document }: {
  transport: LiveTransport; cache: QueryClient; userId: string; onUnauthenticated(): void;
  /** Pulls the delta (sync.ts): on each `sync` change, and to catch up on connect and resume. */
  sync?: { pull(): Promise<void>; apply?(written: LiveWritten): Promise<void> };
  onNudge?(nudge: NudgeDto): void;
  delays?: number[]; page?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
}) {
  let close: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let stopped = false;
  const pull = () => void sync?.pull().catch(() => {});
  const refresh = (topics: string[]) => {
    if (topics.includes("sync")) pull();
    for (const topic of topics) for (const queryKey of liveTopicKeys[topic]?.(userId) ?? []) void cache.invalidateQueries({ queryKey });
  };
  function connect() {
    clearTimeout(timer);
    close = transport.open({
      ready() { failures = 0; refresh([...Object.keys(liveTopicKeys), "sync"]); },
      // A task write's frame carries the tasks: shown now, then the pull as for any change.
      change(topic, written) { if (written) void sync?.apply?.(written).catch(() => {}); refresh([topic]); },
      nudge(nudge) { onNudge?.(nudge); },
      closed(error) {
        close = null;
        if (stopped) return;
        if (error?.code === "UNAUTHENTICATED") { onUnauthenticated(); return; }
        timer = setTimeout(connect, delays[Math.min(failures++, delays.length - 1)]);
      },
    });
  }
  const reopen = () => {
    if (stopped) return;
    close?.();
    failures = 0;
    connect();
  };
  // A suspended app's stream may be silently dead, so resuming always reconnects
  // (its ready frame refetches); the direct refresh covers a failed reconnect.
  const resume = () => {
    if (page.visibilityState !== "visible" || stopped) return;
    refresh([...Object.keys(liveTopicKeys), "sync"]);
    reopen();
  };
  page.addEventListener("visibilitychange", resume);
  reopens.add(reopen);
  connect();
  return () => {
    stopped = true;
    reopens.delete(reopen);
    clearTimeout(timer);
    page.removeEventListener("visibilitychange", resume);
    close?.();
  };
}
