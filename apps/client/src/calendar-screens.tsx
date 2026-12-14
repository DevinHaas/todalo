// Connected calendars (ticket 20): the events read for Today/Upcoming, the live
// stream for the signed-in user, and the Calendars section of the Account screen.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { calendar, calendarReads, live, session, syncFor } from "./runtime";
import { calendarMutations, startLiveUpdates, type CalendarEventDto, type CalendarEventMoveInput } from "./calendar";
import { CalendarSettings, EventMoveProvider } from "./calendar-views";
import { GoogleButton } from "./google";
import { streamNudge } from "./push";
import { inlineError } from "./toasts";
import { Button } from "./ui";
import { RefreshCw } from "lucide-react";
import { syncedAgo, type Sync } from "./sync";

const none: CalendarEventDto[] = [];
/** The user's visible provider events; a failed read just shows no events (tasks still render). */
export function useCalendarEvents(userId: string) {
  return useQuery(calendarReads.events(userId)).data ?? none;
}

/** Lets every event below move (drag or date picker): at once on screen, then in Google; a failure puts it back with a toast. */
export function EventMoves({ userId, children }: { userId: string; children: ReactNode }) {
  const cache = useQueryClient();
  const { mutate } = useMutation(useMemo(() => calendarMutations(calendar, cache, userId).moveEvent, [cache, userId]));
  const move = useCallback((event: CalendarEventDto, input: CalendarEventMoveInput) => mutate({ event, input }), [mutate]);
  return <EventMoveProvider value={move}>{children}</EventMoveProvider>;
}

/** One live stream while signed in; unmounting (sign-out) closes it. Its `sync` changes pull the delta; its nudges show (push.ts). */
export function LiveUpdates({ userId }: { userId: string }) {
  const cache = useQueryClient();
  useEffect(() => startLiveUpdates({ transport: live, cache, userId, sync: syncFor(userId), onNudge: streamNudge, onUnauthenticated: () => void session.refresh() }), [cache, userId]);
  return null;
}

/** The toolbar's quiet Synced / Syncing… label; pressing it (or ⌘R / Ctrl+R) refetches everything behind a full-screen splash. */
/** ⌘R-style reload with its splash (the toolbar's Synced button and the account menu's Sync row). */
export function useSyncReload(userId: string) {
  const sync = syncFor(userId);
  const [reloading, setReloading] = useState(false);
  const reload = () => {
    setReloading(true);
    // ponytail: 400 ms floor so a fast reload reads as a reload, not a flicker.
    void Promise.all([sync.reload().catch(() => {}), new Promise(resolve => setTimeout(resolve, 400))]).finally(() => setReloading(false));
  };
  // Portaled to <body>: it renders from inside the toolbar, whose styles would otherwise trap `fixed` and shrink the splash.
  const splash = reloading && createPortal(<div role="status" aria-label="Reloading" className="ui fixed inset-0 z-[1000] flex flex-col items-center justify-center gap-6 bg-background">
    <img src="/bonsai-loader.svg" alt="" className="w-24 dark:invert" />
  </div>, document.body);
  return { sync, reload, splash };
}

/** The Sync row (the account menu; Settings on the phone): time since the last sync, ticking while shown. */
export function SyncRow({ sync, onSync, inMenu = true }: { sync: Sync; onSync: () => void; inMenu?: boolean }) {
  const state = useSyncExternalStore(sync.subscribe, () => sync.state);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const at = sync.lastSyncedAt;
  return <button type="button" role={inMenu ? "menuitem" : undefined} className={inMenu ? "popover-item" : "settings-nav-item"} onClick={onSync}>
    <RefreshCw /><span>Sync</span><span className="ml-auto pl-3 text-xs text-muted-foreground" aria-live="polite">{state === "syncing" ? "Syncing…" : at === null ? "Not yet" : syncedAgo(at, now)}</span>
  </button>;
}

export function SyncStatus({ userId }: { userId: string }) {
  const { sync, reload, splash } = useSyncReload(userId);
  const state = useSyncExternalStore(sync.subscribe, () => sync.state);
  return <>
    <Button variant="ghost" size="xs" className="text-muted-foreground" data-sync-now data-sync-state={state} aria-live="polite"
      title="Sync now" onClick={reload}>
      {state === "syncing" ? "Syncing…" : "Synced"}
    </Button>
    {splash}
  </>;
}

export function CalendarSettingsScreen({ userId }: { userId: string }) {
  const cache = useQueryClient();
  const query = useQuery(calendarReads.accounts(userId));
  const writes = useMemo(() => calendarMutations(calendar, cache, userId), [cache, userId]);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const show = useMutation(writes.showEvents);
  const visible = useMutation(writes.setVisible);
  const resync = useMutation(writes.resync);
  const disconnect = useMutation(writes.disconnect);
  // Legacy disabled the card while a write ran; failures keep the card and say so.
  const begin = (accountId: string) => { setError(null); setPending(current => new Set(current).add(accountId)); };
  const settle = (accountId: string) => ({
    // Toasted failures (toasts.ts) are not repeated on the card.
    onError: (failure: Error) => { const text = inlineError(failure); setError(text && `${text} Your calendars were not changed.`); },
    onSettled: () => setPending(current => { const next = new Set(current); next.delete(accountId); return next; }),
  });

  // A finished Google link (system browser) may have added an account or granted calendar access.
  const linking = useSyncExternalStore(session.subscribe, session.getGooglePending);
  const wasLinking = useRef(linking);
  useEffect(() => {
    if (wasLinking.current && !linking) void cache.invalidateQueries({ queryKey: ["user", userId, "calendar"] });
    wasLinking.current = linking;
  }, [cache, linking, userId]);

  return <CalendarSettings state={query} onRetry={() => void query.refetch()} pending={pending} error={error}
    link={<GoogleButton intent="link" />}
    actions={{
      showEvents: (accountId, showEvents) => { begin(accountId); show.mutate({ accountId, showEvents }, settle(accountId)); },
      setVisible: (accountId, cal) => { begin(accountId); visible.mutate({ accountId, calendar: cal }, settle(accountId)); },
      resync: (accountId) => { begin(accountId); resync.mutate(accountId, settle(accountId)); },
      disconnect: (accountId) => { begin(accountId); disconnect.mutate(accountId, settle(accountId)); },
    }} />;
}
