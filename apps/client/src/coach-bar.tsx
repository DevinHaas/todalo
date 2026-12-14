// Goals ticket 29: the Coach bar, floating at the bottom of every main view.
// All talking to the Coach happens here: type a question or a change, attach
// documents (paperclip, drop, paste), read the short reply, and keep or drop
// the changes it drafts ("4 added, 1 moved, 1 removed", × declines, ✓ accepts;
// Review lists them one by one). The changes show dashed in place meanwhile
// (pending-changes.tsx, the calendar); nothing is written until accepted. The
// review groups them by kind (Added, Moved…); a group opens to its changes, and
// ✓/× decide a group or a single change. The
// right sidebar (coach-chat-screens.tsx) is the read-only record.
// Ticket 30: accepting a change that deletes tasks asks once more ("Delete 3
// tasks? This can't be undone."); a change whose task changed since is left out.
// Ticket 32: a "Tidy up" chip (shown while stale tasks wait) sends TIDY_PROMPT;
// the Weekly review sends the same through askCoach.
// The liquid Coach button (liquid-coach.tsx): closed, the bar rests as a living drop
// in the corner; opening (the button, o a, focusCoachBar, askCoach) flows it out into
// the bar, and the button becomes its ×. A pending draft's pill stays beside the
// closed button, so changes waiting for a decision are never hidden.
import { AddButton, usePhone } from "./mobile-nav";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ClipboardEvent, type DragEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
import { ArrowRight, ArrowUp, CalendarDays, Check, ChevronDown, ChevronRight, FileText, Hash, Image, Inbox, Mic, Paperclip, Plus, Sparkles, Square, X } from "lucide-react";
import { DatePicker, DateSheet, type DateFields } from "./date-sheet";
import { Dropdown, Popover } from "./popover";
import { PendingConflict } from "./pending-changes";
import { dateInputValue, isDueToday, isOverdue, localInstant, shortDateLabel } from "./tasks";
import { freeLabel, planOffer } from "./plan-offer";
import { coach, coachReads, goalReads, projectReads, reads } from "./runtime";
import { coachKeys, draftCounts, draftMutations, type CoachChatDto, type CoachDocumentDto, type DraftDto, type DraftItemDto } from "./coach";
import { toasts } from "./toasts";
import type { LiquidParams } from "./liquid";
import { draftOps, type DraftOp } from "../../../packages/server/src/drafts";
import { documentProblem } from "../../../packages/server/src/coach-documents";
import { replyBlocks } from "../../../packages/server/src/coach-chat";
import { TIDY_PROMPT, staleTasks } from "../../../packages/server/src/task-dto";
import { draftTime, opIcons, opLabels, overflowQuestion, useParentTitle } from "./draft-views";
import { dayKey, parseDayKey } from "./schedule";
import { showCalendarDay, useDisplay } from "./schedule-views";
import { proLocked } from "./paywall";
import { draftPlaces, pendingProjectPath, type DraftPlaceLink } from "./draft-places";
import { goalColorValue } from "./goals";
import { localZone } from "./seasons";
import { modalOpen } from "./keyboard";
import { reportCoachError } from "./coach-errors";
import { playCue } from "./sounds";
import { CoachSproutSlot, LiquidCoach } from "./liquid-coach";
import type { SproutMood } from "./sprout-face";
import { markStep } from "./onboarding";
import { speak, stopSpeaking, useDictation } from "./voice";
import { LiquidPanel, useLiquidPanelToggle, useLiquidParams } from "./liquid-panel";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  Button, Hint, Input, List, Spinner, Textarea, cn,
} from "./ui";

/** Accepted in the picker (the server checks again, by kind). */
const ACCEPT = ".pdf,.docx,.txt,.md,.markdown,.csv,.png,.jpg,.jpeg,.gif,.webp,application/pdf,text/*,image/png,image/jpeg,image/gif,image/webp";

let state = { focus: 0, prompt: null as string | null, send: false, open: false, hidden: 0 };
const watchers = new Set<() => void>();
const barState = { get: () => state, subscribe: (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; } };
const update = (next: Partial<typeof state>) => {
  // The phone opens the Coach with a slide and its haptics, so it stays silent there.
  if (next.open && !state.open) {
    markStep("coach");
    if (!window.matchMedia("(max-width: 767px)").matches) playCue("coach");
  }
  state = { ...state, ...next }; watchers.forEach(watcher => watcher());
};
/** Opens the bar and focuses its field; `prompt` pre-fills it (a recommendation's "Chat with coach") for the user to edit and send. */
export const focusCoachBar = (prompt?: string) => update({ focus: state.focus + 1, prompt: prompt ?? null, send: false, open: true });
/** Ticket 32: opens the bar and sends `prompt` as if typed (the Weekly review's "Tidy up"). */
export const askCoach = (prompt: string) => update({ focus: state.focus + 1, prompt, send: true, open: true });
/** While a screen that calls this is shown (the season setup), the bar and its button are gone. */
export function useHiddenCoachBar() {
  useEffect(() => { update({ hidden: state.hidden + 1, open: false }); return () => update({ hidden: state.hidden - 1 }); }, []);
}
/** Renders nothing; the Coach bar is hidden while it is mounted. */
export function HideCoachBar() { useHiddenCoachBar(); return null; }
/**
 * Whether the Coach bar is open (chatting or planning). The Coach's pending suggestions show in lists,
 * the sheet and the calendar only then: left alone they go stale, so closing the bar puts them away.
 */
export const useCoachBarOpen = () => useSyncExternalStore(barState.subscribe, () => barState.get().open);
/** Back to the button in the corner. */
const closeCoachBar = () => update({ open: false });

/**
 * 2026-12: deciding one pending item where it shows (a row, a card, a calendar block), stable across renders.
 * A delete is decided in the Coach bar only (it asks to confirm); what the server leaves out (a clash) toasts why.
 */
export function usePendingDecide(userId: string, drafts: readonly DraftDto[] | undefined) {
  const cache = useQueryClient();
  const writes = useMemo(() => draftMutations(coach, cache, userId), [cache, userId]);
  const latest = useRef(drafts);
  latest.current = drafts;
  return useMemo(() => (item: Pick<DraftItemDto, "id">, accept: boolean) => {
    const draft = latest.current?.find(row => row.items.some(entry => entry.id === item.id));
    if (!draft) return;
    void writes.decide({ draftId: draft.id, accept, itemIds: [item.id] }).then(result => {
      if (result.message) toasts.add({ title: result.message });
    }, () => toasts.add({ title: accept ? "The change could not be accepted. Try again." : "The change could not be dropped. Try again." }));
  }, [writes]);
}

/** Only with a Coach provider connected: without one there is no bar. */
export function CoachBar({ userId }: { userId: string }) {
  const connected = Boolean(useQuery(coachReads.provider(userId)).data?.provider);
  // Dev builds: ?liquid or Alt+Shift+L shows the liquid's parameter panel.
  const [params, setParams] = useLiquidParams();
  const [panel, setPanel] = useLiquidPanelToggle();
  const { hidden } = useSyncExternalStore(barState.subscribe, barState.get);
  // The phone always has its + button: without a Coach it only adds tasks.
  const phone = usePhone();
  if (!connected || hidden) return phone ? <AddButton /> : null;
  return <>
    <Bar userId={userId} params={params} />
    {import.meta.env.DEV && panel && <LiquidPanel params={params} onChange={setParams} onClose={() => setPanel(false)} />}
  </>;
}

function Bar({ userId, params }: { userId: string; params: LiquidParams }) {
  const phone = usePhone();
  const cache = useQueryClient();
  const { focus, prompt, send: sending, open } = useSyncExternalStore(barState.subscribe, barState.get);
  // 2026-12 Plan mode: what the shown Plan sidebar can have planned (plan-offer.ts).
  const offer = useSyncExternalStore(planOffer.subscribe, planOffer.get);
  const chat = useQuery(coachReads.chat(userId));
  const drafts = useQuery(coachReads.drafts(userId));
  const goals = useQuery(goalReads.list(userId));
  const writes = useMemo(() => draftMutations(coach, cache, userId), [cache, userId]);
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [replyOpen, setReplyOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Where the latest reply's changes show when that is more than one place (one opens by itself).
  const [places, setPlaces] = useState<DraftPlaceLink[]>([]);
  // The phone: a reply with changes shows its lead sentence only, so the page has the room.
  const [brief, setBrief] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const display = useDisplay();
  /** Where the changes are, being opened: a time slot opens the calendar on its day once the page is there. */
  const [showing, setShowing] = useState<DraftPlaceLink | null>(null);
  const show = (place: DraftPlaceLink) => { setShowing(place); if (pathname !== place.path) navigate(place.path); };
  useEffect(() => {
    if (!showing || pathname !== showing.path) return;
    if (showing.day) {
      // The calendar is Pro: on Free the page keeps its layout (its list shows the changes too) and no paywall opens.
      if (!proLocked()) {
        if (display.layout !== "calendar") display.set({ layout: "calendar" });
        if (showing.path === "/upcoming" && display.calendarRange !== "week") display.set({ calendarRange: "week" });
      }
      showCalendarDay(parseDayKey(showing.day));
    }
    setShowing(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per place opened, after the route has changed
  }, [showing, pathname]);
  /** A moment the face shows for a while: talking as a reply lands, at work as its changes appear, pleased when they're accepted. */
  const [beat, setBeat] = useState<SproutMood | null>(null);
  useEffect(() => {
    if (!beat) return;
    const timer = setTimeout(() => setBeat(null), beat === "act" ? 2400 : 1800);
    return () => clearTimeout(timer);
  }, [beat]);
  /** Ticket 30: an accept that deletes tasks, waiting for the second confirm. */
  const [deleting, setDeleting] = useState<{ itemIds?: string[]; count: number } | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focus) return;
    if (prompt) setText(prompt);
    // preventScroll: the bar is already in view (sticky). Without it iOS pans the page to the field, the
    // keyboard inset reads 0 (software-keyboard.ts), and the fixed liquid canvas drifts off the bar.
    field.current?.focus({ preventScroll: true });
  }, [focus, prompt]);
  /** A message that didn't go through comes back into the field, unless something new was typed meanwhile. */
  const restore = (body: string) => setText(current => current.trim() ? current : body);
  const setChat = (next: Partial<CoachChatDto>) => cache.setQueryData<CoachChatDto>(coachKeys.chat(userId), current => ({ messages: [], ...current, ...next }));

  // Talking to the Coach: what you say is sent when you stop, and that reply is read aloud.
  const spoken = useRef(false);
  const send = useMutation({
    mutationFn: (body: string) => coach.sendChat(localZone(), body),
    // The field empties as the message goes, so the next one can be written while the Coach thinks.
    onMutate: (body) => { setMessage(null); setReplyOpen(true); setPlaces([]); setBrief(false); setText(current => current.trim() === body ? "" : current); },
    onSuccess: (result, body) => {
      // Ticket 17d: a failed model call toasts (Retry sends the same text); the field gets it back.
      if (reportCoachError(result.error, { retry: () => send.mutate(body) })) { setReplyOpen(false); restore(body); return; }
      if (result.message) { setMessage(result.message); setReplyOpen(false); restore(body); return; }
      setChat({ messages: result.messages, ...(result.documents && { documents: result.documents }) });
      const answer = result.messages.filter(item => item.role === "assistant").at(-1)?.content;
      if (spoken.current && answer) void speak(answer.replace(/[*_#`>]|^\s*[-•]\s*/gm, "")).then(failed => { if (failed) setMessage(failed); });
      spoken.current = false;
      // A reply may also have revised another draft's pending changes: the views show them at once.
      void cache.invalidateQueries({ queryKey: coachKeys.drafts(userId) });
      if (result.draft) setReviewing(false);
      setBeat(result.draft ? "act" : "speak");
      if (result.draft) {
        // Changes in one place open it; in several they get links under the reply. The bar stays open either way.
        const found = draftPlaces(result.draft, dayKey(new Date()));
        if (found.length === 1) show(found[0]!); else setPlaces(found);
        // The phone: the keyboard goes and the reply shrinks to its lead, so the changes have the screen.
        if (phone) { field.current?.blur(); setBrief(true); }
      }
    },
    onError: (_error, body) => { setReplyOpen(false); restore(body); },
    meta: { action: () => "send your message to the Coach" },
  });
  const dictation = useDictation(said => { const body = [text.trim(), said].filter(Boolean).join(" "); spoken.current = true; setText(""); send.mutate(body); });
  // Ticket 32: askCoach sends at once, like a typed message.
  useEffect(() => {
    if (focus && sending && prompt && !send.isPending) send.mutate(prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new askCoach sends
  }, [focus, sending, prompt]);
  // Ticket 32: the open tasks nobody touched for 30+ days, for the "Tidy up" chip.
  const tasks = useQuery(reads.today(userId)).data?.tasks;
  const stale = useMemo(() => tasks ? staleTasks(tasks, new Date()).length : 0, [tasks]);
  const upload = useMutation({
    mutationFn: (files: File[]) => coach.uploadDocuments(files),
    onSuccess: (result) => setChat({ documents: result.documents }),
    meta: { action: () => "attach your documents" },
  });
  const remove = useMutation({
    mutationFn: (id: string) => coach.removeDocument(id),
    onSuccess: (result) => setChat({ documents: result.documents }),
    meta: { action: () => "remove the document" },
  });
  const decide = useMutation({ mutationFn: writes.decide, onSuccess: (result, { accept }) => {
    setMessage(result.message ?? null);
    if (accept) setBeat("done");
    // A new project is real now: its pending page (and link) becomes the project's own.
    const real = (path: string) => { const id = Object.entries(result.projects ?? {}).find(([item]) => path === pendingProjectPath(item))?.[1]; return id ? `/projects/${encodeURIComponent(id)}` : null; };
    const here = real(pathname);
    if (here) navigate(here, { replace: true });
    setPlaces(current => current.map(place => ({ ...place, path: real(place.path) ?? place.path })));
  }, meta: { action: ({ accept }: { accept: boolean }) => accept ? "accept the changes" : "decline the changes" } });
  const overflow = useMutation({ mutationFn: writes.overflow, onSuccess: (result) => setMessage(result.message ?? result.next?.summary ?? null), meta: { action: ({ schedule }: { schedule: boolean }) => schedule ? "schedule the tasks that didn't fit" : "drop the tasks that didn't fit" } });

  const documents = chat.data?.documents ?? [];
  const attach = (files: File[]) => {
    if (!files.length || upload.isPending) return;
    // The limits and kinds first, so the user reads the specific rule.
    const problem = documentProblem(files, documents.length);
    if (problem) { setMessage(problem); return; }
    setMessage(null);
    upload.mutate(files);
  };
  const reply = chat.data?.messages.filter(item => item.role === "assistant").at(-1)?.content ?? null;
  // The latest chat draft still to decide (a new message replaces it).
  const chatDraft = drafts.data?.drafts.filter(item => item.kind === "chat" && (item.items.some(row => row.state === "pending") || item.overflow)).at(-1) ?? null;
  // 2026-12 Plan mode: else the Plan sidebar's day/week draft, decided here like a chat draft (pill, review).
  const planDraft = offer?.draftId ? drafts.data?.drafts.find(item => item.id === offer.draftId && (item.items.some(row => row.state === "pending") || item.overflow)) ?? null : null;
  // 2026-12: the chat adds to the draft being planned (the newest open one), so that one is decided here.
  const draft = [chatDraft, planDraft].filter((row): row is DraftDto => row !== null).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1) ?? null;
  useEffect(() => { if (planDraft) setBeat("act"); }, [planDraft?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- a new plan only
  // A: offered beside the closed Sprout (dismissable per plan kind); B: a chip in the open bar.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const offering = offer && !draft && offer.count > 0 ? offer : null;
  const planWord = offer?.scope === "week" ? "Plan the week" : "Plan my day";
  const planning = offer?.scope === "week" ? "Planning your week…" : "Planning your day…";
  const startPlan = () => { offer?.plan(); update({ open: true }); };
  const pending = draft?.items.filter(item => item.state === "pending") ?? [];
  const colors = [...new Set(pending.flatMap(item => {
    const goal = goals.data?.hidden ? undefined : goals.data?.goals.find(entry => entry.id === item.goalId);
    return goal ? [goalColorValue(goal.color)] : [];
  }))].slice(0, 3);
  useEffect(() => { if (!draft) setReviewing(false); }, [draft]);
  // Accepting (all, or some) asks again first when it deletes tasks; declining never does.
  const onDecide = (accept: boolean, itemIds?: string[]) => {
    if (!draft) return;
    const count = accept ? pending.filter(item => item.op === "delete" && (!itemIds || itemIds.includes(item.id))).length : 0;
    if (count) setDeleting({ itemIds, count });
    else decide.mutate({ draftId: draft.id, accept, itemIds });
  };
  // Escape closes the reply (and the review) while no dialog owns the keyboard.
  useEffect(() => {
    if (!replyOpen && !reviewing) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || modalOpen()) return;
      setReplyOpen(false); setReviewing(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [replyOpen, reviewing]);
  // The Coach's face: thinking while it answers, else the latest moment, else listening while you write.
  const mood: SproutMood = send.isPending ? "think" : beat ?? (dictation.listening || (open && text.trim()) ? "listen" : "idle");
  const submit = () => { const body = text.trim(); if (body && !send.isPending) send.mutate(body); };
  // The pending changes: above the field while open, beside the button while closed (never hidden).
  const pill = draft && <div role="group" aria-label="Coach changes" data-coach-draft={draft.id}
        className="flex items-center gap-2 rounded-full border border-border bg-background py-1 pr-1 pl-3 shadow-popover">
        <span aria-hidden="true" className="flex -space-x-1">{(colors.length ? colors : [null]).map((color, index) =>
          <span key={index} className={cn("size-2.5 rounded-full border border-background", !color && "bg-muted-foreground")} style={color ? { backgroundColor: color } : undefined} />)}</span>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-1 text-left text-sm" aria-expanded={reviewing} data-coach-bar-action="review"
          onClick={() => { setReviewing(current => !current); if (!open) update({ open: true }); }}>
          <span className="truncate" data-draft-counts="">{draftCounts(draft.items) || "Tasks that don't fit"}</span>
          <ChevronDown aria-hidden="true" className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", reviewing && "rotate-180")} />
          <span className="sr-only">{reviewing ? "Hide" : "Review"} each change</span>
        </button>
        {pending.length > 0 && <>
          <Button type="button" variant="ghost" size="icon" aria-label="Decline all changes" title="Decline all" disabled={decide.isPending}
            onClick={() => onDecide(false)} data-draft-action="decline-all"><X /></Button>
          <Button type="button" size="icon" className="rounded-full" aria-label="Accept all changes" title="Accept all" disabled={decide.isPending}
            onClick={() => onDecide(true)} data-draft-action="accept-all">{decide.isPending ? <Spinner /> : <Check />}</Button>
        </>}
      </div>;
  const files = (list: FileList | null | undefined) => [...list ?? []];

  const offerPill = offering && dismissed !== offering.scope && <div role="group" aria-label="Plan with the Coach" data-plan-offer={offering.scope}
    className="flex items-center gap-1 rounded-full border border-border bg-background py-1 pr-1 pl-3 shadow-popover">
    <button type="button" className="flex items-center gap-2 py-1 text-sm disabled:cursor-default" onClick={startPlan} disabled={offering.drafting} data-plan-offer-action="plan">
      {offering.drafting ? <Spinner /> : <Sparkles aria-hidden="true" className="size-3.5 text-brand" />}
      <span className="font-medium">{offering.drafting ? planning : planWord}</span>
      {!offering.drafting && <span className="text-xs text-muted-foreground">{offering.count} task{offering.count === 1 ? "" : "s"} · {freeLabel(offering.freeMinutes)}</span>}
    </button>
    {!offering.drafting && <Button type="button" variant="ghost" size="icon-xs" aria-label="Not now" title="Not now" onClick={() => setDismissed(offering.scope)} data-plan-offer-action="dismiss"><X /></Button>}
  </div>;
  // Centred over the main column: a right sidebar inside the page (Plan, rituals; gap-4 beside it) is left out.
  return <LiquidCoach open={open} params={params} mood={mood} docked={!open ? (pill || offerPill || undefined) : undefined}
    // The phone's slide opens the bar at the end of the track; the field (and the keyboard) waits for the finger to let go.
    onOpenChange={(next, slid) => { if (!next) closeCoachBar(); else if (slid) update({ open: true }); else focusCoachBar(); }}
    onSlideRelease={() => update({ focus: state.focus + 1, prompt: null, send: false })}>
      {/* The reply, review and pill float above the composer, so they never take height from the page (the calendar). */}
      <div className="absolute inset-x-0 bottom-full flex flex-col gap-2 pb-2 empty:hidden">
      {replyOpen && (send.isPending || reply) && <section aria-label="Coach reply" aria-live="polite" data-coach-reply=""
        className="flex items-start gap-2.5 rounded-xl border border-border bg-background p-3 shadow-popover">
        {send.isPending ? <span className="flex flex-1 items-center gap-1.5 text-sm text-muted-foreground" role="status"><Spinner />The Coach is thinking…</span>
          : <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Reply text={reply ?? ""} brief={brief} />
            {brief && <button type="button" className="self-start text-xs text-muted-foreground underline underline-offset-2" onClick={() => setBrief(false)} data-coach-reply-more="">Show all</button>}
            {places.length > 1 && <nav aria-label="Where the changes are" className="flex flex-wrap gap-1" data-coach-places="">{places.map(place =>
              <Button key={place.path} type="button" variant="outline" size="xs" className="rounded-full" onClick={() => show(place)} aria-current={pathname === place.path ? "page" : undefined}>{place.label}<ArrowRight /></Button>)}</nav>}
          </div>}
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Close reply" title="Close (Esc)" onClick={() => setReplyOpen(false)}><X /></Button>
      </section>}
      {open && offer?.drafting && <section aria-live="polite" data-plan-drafting="" className="flex items-center gap-1.5 rounded-xl border border-border bg-background p-3 text-sm text-muted-foreground shadow-popover"><Spinner />{planning}</section>}
      {open && draft && draft === planDraft && planDraft.summary && !reviewing && <section aria-label="The Coach's plan" data-plan-summary="" className="rounded-xl border border-border bg-background p-3 text-sm shadow-popover">{planDraft.summary}</section>}
      {/* 2026-12: the new tasks proposed, editable in place before accepting (the review lists every change). */}
      {open && draft && !reviewing && <ProposedTasks userId={userId} draft={draft} deciding={decide.isPending} onDecide={onDecide} />}
      {draft && reviewing && <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-border bg-background p-1 shadow-popover" data-coach-review="">
        <ChangeGroups draft={draft} deciding={decide.isPending || overflow.isPending}
          onDecide={onDecide} onOverflow={(schedule) => overflow.mutate({ draftId: draft.id, schedule })} />
      </div>}
      {open && pill}
      </div>
      {/* The liquid draws the composer's surface (and clips it to its outline) while it is active. */}
      <form aria-label="Talk to the Coach" data-coach-bar-composer="" data-liquid-target="" data-dragging={dragging || undefined}
        className={cn("flex flex-col gap-1.5 rounded-xl border border-border bg-background p-1.5 shadow-popover in-data-[liquid=on]:border-transparent in-data-[liquid=on]:bg-transparent in-data-[liquid=on]:shadow-none",
          dragging && "border-dashed border-brand in-data-[liquid=on]:border-brand")}
        onSubmit={(event) => { event.preventDefault(); submit(); }}
        onDragOver={(event: DragEvent) => { if (!event.dataTransfer.types.includes("Files")) return; event.preventDefault(); setDragging(true); }}
        onDragLeave={(event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
        onDrop={(event: DragEvent) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); setDragging(false); attach(files(event.dataTransfer.files)); }}>
        {(documents.length > 0 || upload.isPending) && <ul aria-label="Attached documents" className="flex flex-wrap gap-1 px-1 pt-0.5">
          {documents.map(document => <DocumentChip key={document.id} document={document} disabled={remove.isPending} onRemove={() => remove.mutate(document.id)} />)}
          {upload.isPending && <li className="flex items-center gap-1 text-xs text-muted-foreground" role="status"><Spinner />Reading…</li>}
        </ul>}
        {dictation.hint && <Hint className="px-1 text-xs" role="status" aria-live="polite" data-coach-dictation="">{dictation.hint}</Hint>}
        {message && <Hint className="px-1 text-xs text-destructive" role="alert">{message}</Hint>}
        {!message && offer?.message && <Hint className="px-1 text-xs" role="status" data-plan-message="">{offer.message}</Hint>}
        {/* B: planning first when the Plan sidebar is shown, then the backlog tidy-up (Sprout stays on the Coach button). */}
        {!text && !draft && !send.isPending && (stale > 0 || offering) && <div className="flex flex-wrap gap-1 px-1 pt-0.5" data-coach-chips="">
          {offering && <Button type="button" size="xs" className="rounded-full" disabled={offering.drafting} onClick={() => offering.plan()} data-coach-bar-action="plan">
            {offering.drafting ? <Spinner /> : <Sparkles />}{offering.drafting ? planning : planWord}</Button>}
          {offering && offering.scope === "day" && offering.overdue > 0 && !offering.drafting && <Button type="button" variant="outline" size="xs" className="rounded-full"
            onClick={() => send.mutate(`Fit my ${offering.overdue} overdue task${offering.overdue === 1 ? "" : "s"} into today.`)} data-coach-bar-action="fit-overdue">Fit the {offering.overdue} overdue</Button>}
          {stale > 0 && <Button type="button" variant="outline" size="xs" className="rounded-full" onClick={() => send.mutate(TIDY_PROMPT)} data-coach-bar-action="tidy"
            title={`${stale} open task${stale === 1 ? "" : "s"} untouched for 30+ days`}>Tidy up</Button>}
        </div>}
        <div className="flex items-end gap-1">
          <CoachSproutSlot mood={mood} />
          <Button type="button" variant="ghost" size="icon" className="size-control!" aria-label="Attach a document" title="Attach a document (PDF, Word, text, image)"
            disabled={upload.isPending} onClick={() => picker.current?.click()} data-coach-bar-action="attach"><Paperclip /></Button>
          <input ref={picker} type="file" multiple accept={ACCEPT} hidden aria-hidden="true" tabIndex={-1}
            onChange={(event) => { attach(files(event.target.files)); event.target.value = ""; }} />
          <Textarea ref={field} rows={1} maxLength={4_000} aria-label="Message the Coach" placeholder={phone ? "Ask the Coach…" : "Ask the Coach or ask for a change…"} value={text}
            className="max-h-40 min-h-control flex-1 resize-none border-0 py-1.5 text-sm leading-5 shadow-none focus-visible:ring-0" data-coach-bar-input=""
            onChange={(event) => setText(event.target.value)}
            onPaste={(event: ClipboardEvent) => { const pasted = files(event.clipboardData.files); if (pasted.length) { event.preventDefault(); attach(pasted); } }}
            onKeyDown={(event) => {
              // Enter sends, Shift+Enter is a new line; Escape closes the reply first, then the bar.
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); }
              // With nothing above it open, Escape goes on to the liquid, which closes the bar.
              if (event.key === "Escape" && (replyOpen || reviewing)) { event.preventDefault(); setReplyOpen(false); setReviewing(false); }
            }} />
          <Button type="button" variant={dictation.listening ? "default" : "ghost"} size="icon" className="size-control!" aria-pressed={dictation.listening}
            aria-label={dictation.listening ? "Stop and send" : "Talk to the Coach"} title={dictation.listening ? "Stop and send" : "Talk to the Coach"}
            disabled={send.isPending} onClick={() => { stopSpeaking(); dictation.toggle(); }} data-coach-bar-action="talk">
            {dictation.listening ? <Square /> : <Mic />}</Button>
          <Button type="submit" size="icon" className="size-control!" aria-label="Send" title="Send (Enter)" disabled={!text.trim() || send.isPending} data-coach-bar-action="send">
            {send.isPending ? <Spinner /> : <ArrowUp />}
          </Button>
        </div>
      </form>
    {deleting && draft && <AlertDialog open onOpenChange={(open) => { if (!open) setDeleting(null); }}>
      <AlertDialogContent data-coach-delete-confirm="">
        <AlertDialogHeader><AlertDialogTitle>{deleting.count === 1 ? "Delete 1 task?" : `Delete ${deleting.count} tasks?`}</AlertDialogTitle>
          <AlertDialogDescription>This can't be undone. Sub-tasks are deleted with their task.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => setDeleting(null)}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive-outline" autoFocus data-draft-action="confirm-delete"
            onClick={() => { decide.mutate({ draftId: draft.id, accept: true, itemIds: deleting.itemIds }); setDeleting(null); }}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>}
  </LiquidCoach>;
}

/** One group per kind of change, in the draft's order ("Added 4", "Moved 1"…). */
const groupLabels: Record<DraftOp, string> = { add: "Added", move: "Moved", remove: "Removed", subtask: "Sub-tasks", attach: "Attached", complete: "Completed", delete: "Deleted", horizon: "Re-sorted", keep: "Kept", project: "New projects", label: "New labels", edit: "Edited" };

/**
 * The review under the pill: the pending changes grouped by kind. A group opens to its changes;
 * ✓ and × decide a whole group or one change. Tasks that didn't fit ask Yes or No below.
 */
function ChangeGroups({ draft, deciding, onDecide, onOverflow }: { draft: DraftDto; deciding: boolean; onDecide(accept: boolean, itemIds?: string[]): void; onOverflow(schedule: boolean): void }) {
  const [open, setOpen] = useState<Set<DraftOp>>(new Set());
  const parentTitle = useParentTitle(draft);
  const pending = draft.items.filter(item => item.state === "pending");
  const groups = draftOps.flatMap(op => { const items = pending.filter(item => item.op === op); return items.length ? [{ op, items }] : []; });
  const toggle = (op: DraftOp) => setOpen(current => { const next = new Set(current); if (!next.delete(op)) next.add(op); return next; });
  return <div className="flex flex-col" data-coach-changes="">
    {draft.summary && <Hint className="px-2 pt-1.5 pb-1 text-xs">{draft.summary}</Hint>}
    {groups.map(({ op, items }) => {
      const Icon = opIcons[op];
      const expanded = open.has(op);
      const ids = items.map(item => item.id);
      return <section key={op} aria-label={groupLabels[op]} data-change-group={op} className="border-b border-border-subtle last:border-0">
        <div className="flex items-center gap-1 py-0.5 pr-1">
          <button type="button" aria-expanded={expanded} onClick={() => toggle(op)} data-change-group-toggle=""
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted">
            <ChevronRight aria-hidden="true" className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-90")} />
            <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", op === "delete" ? "text-destructive" : "text-muted-foreground")} />
            <span className="font-medium">{groupLabels[op]}</span>
            <span className="text-muted-foreground">{items.length}</span>
          </button>
          <Button type="button" variant="ghost" size="icon-xs" disabled={deciding} aria-label={`Decline all ${groupLabels[op].toLowerCase()}`} title="Decline these"
            onClick={() => onDecide(false, ids)} data-draft-action="decline-group"><X /></Button>
          <Button type="button" variant="ghost" size="icon-xs" disabled={deciding} aria-label={`Accept all ${groupLabels[op].toLowerCase()}`} title="Accept these"
            onClick={() => onDecide(true, ids)} data-draft-action="accept-group"><Check /></Button>
        </div>
        {expanded && <List aria-label={`${groupLabels[op]} changes`} className="pb-1 pl-7">{items.map(item =>
          <li key={item.id} data-draft-item={item.id} data-draft-op={item.op} className="flex items-start gap-2 py-1 pr-1">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className={cn("truncate text-sm", item.op === "delete" && "text-destructive line-through", (item.op === "remove" || item.op === "complete") && "line-through")}>
                <span className="sr-only">{opLabels[item.op]}: </span>{item.title}</span>
              <span className="text-xs text-muted-foreground">{draftTime(item, dayKey(new Date(item.start)) !== dayKey(new Date()), parentTitle(item))}</span>
              <PendingConflict change={item} />
              {item.reason && <span className="text-xs text-muted-foreground">{item.reason}</span>}
            </div>
            <Button type="button" variant="ghost" size="icon-xs" disabled={deciding} aria-label={`Decline: ${opLabels[item.op].toLowerCase()} ${item.title}`} title="Decline"
              onClick={() => onDecide(false, [item.id])} data-draft-action="decline"><X /></Button>
            <Button type="button" variant="ghost" size="icon-xs" disabled={deciding} aria-label={`Accept: ${opLabels[item.op].toLowerCase()} ${item.title}`} title={item.conflict ? `Accept anyway: ${item.conflict.reason}` : "Accept"}
              onClick={() => onDecide(true, [item.id])} data-draft-action="accept"><Check /></Button>
          </li>)}</List>}
      </section>;
    })}
    {draft.overflow && <div data-draft-overflow="" className="flex items-center gap-2 border-t border-border-subtle px-2 py-1.5">
      <span className="flex-1 text-sm" aria-live="polite">{overflowQuestion(draft)} <span className="text-muted-foreground">{draft.overflow.map(item => item.title).join(", ")}</span></span>
      <Button type="button" variant="outline" size="sm" disabled={deciding} onClick={() => onOverflow(false)} data-draft-action="overflow-drop">No</Button>
      <Button type="button" size="sm" disabled={deciding} onClick={() => onOverflow(true)} data-draft-action="overflow-schedule">Yes</Button>
    </div>}
  </div>;
}

/** A proposed new task: a time slot, or only a day; `start`/`end` as the server takes them. */
function slotOf(fields: Pick<DateFields, "date" | "start" | "end">) {
  if (!fields.start) return { start: localInstant(fields.date), end: null };
  const start = localInstant(fields.date, fields.start);
  const end = fields.end ? localInstant(fields.date, fields.end) : "";
  return { start, end: end > start ? end : new Date(Date.parse(start) + 30 * 60_000).toISOString() };
}
const clock = (iso: string) => { const date = new Date(iso); return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`; };

/**
 * 2026-12 interactive planning: the new tasks the Coach proposes, compact, each editable in place before it is
 * accepted: its title, its day and from–to (the app's date picker), its project. "Add a task" puts one more in
 * the proposal; ✓ and × decide one; "Accept these" all of them (a clash only warns).
 */
function ProposedTasks({ userId, draft, deciding, onDecide }: { userId: string; draft: DraftDto; deciding: boolean; onDecide(accept: boolean, itemIds?: string[]): void }) {
  const cache = useQueryClient();
  const writes = useMemo(() => draftMutations(coach, cache, userId), [cache, userId]);
  const projects = useQuery(projectReads.list(userId)).data ?? [];
  const edit = useMutation({ mutationFn: writes.editItem, meta: { action: () => "change the proposed task" } });
  const [adding, setAdding] = useState("");
  const proposed = draft.items.filter(item => item.state === "pending" && item.op === "add" && !item.taskId && !item.parentItemId);
  if (!proposed.length) return null;
  const save = (item: DraftItemDto | null, next: { title?: string; fields?: Pick<DateFields, "date" | "start" | "end">; projectId?: string | null }) => {
    const fields = next.fields ?? (item ? { date: dateInputValue(item.start), start: item.end ? clock(item.start) : "", end: item.end ? clock(item.end) : "" } : { date: dayKey(new Date()), start: "", end: "" });
    edit.mutate({ draftId: draft.id, itemId: item?.id ?? null, title: next.title ?? item?.title ?? "", ...slotOf(fields),
      projectId: next.projectId !== undefined ? next.projectId : item?.place?.projectId ?? null });
  };
  const ids = proposed.map(item => item.id);
  const clashing = proposed.filter(item => item.conflict).length;
  return <section aria-label="Proposed tasks" data-proposed-tasks="" className="flex max-h-[40vh] flex-col overflow-y-auto rounded-xl border border-border bg-background p-1 shadow-popover">
    {/* The app's task rows (views.tsx TaskRowBody): circle, title, then the date and the project on the meta line; content-visibility off so the date picker isn't clipped. */}
    <ul aria-label="Tasks the Coach proposes">{proposed.map(item => <ProposedRow key={item.id} item={item} projects={projects} disabled={deciding || edit.isPending}
      onSave={(next) => save(item, next)} onDecide={(accept) => onDecide(accept, [item.id])} />)}</ul>
    <form className="flex items-center gap-3 px-2 pt-1" onSubmit={(event) => { event.preventDefault(); const title = adding.trim(); if (title) { save(null, { title }); setAdding(""); } }}>
      <span className="flex w-5 shrink-0 justify-center text-muted-foreground"><Plus aria-hidden="true" className="size-4" /></span>
      <Input aria-label="Add a task to the proposal" placeholder="Add a task" value={adding} maxLength={200} onChange={(event) => setAdding(event.target.value)}
        className="h-7 border-0 px-0 text-sm shadow-none focus-visible:ring-0" data-proposed-add="" />
      <Button type="button" size="xs" className="shrink-0 rounded-full" disabled={deciding} title={clashing ? `${clashing} of these clash: accepted as they are` : undefined}
        onClick={() => onDecide(true, ids)} data-draft-action="accept-proposed"><Check />Accept these</Button>
    </form>
  </section>;
}

function ProposedRow({ item, projects, disabled, onSave, onDecide }: {
  item: DraftItemDto; projects: { id: string; name: string }[]; disabled: boolean;
  onSave(next: { title?: string; fields?: Pick<DateFields, "date" | "start" | "end">; projectId?: string | null }): void; onDecide(accept: boolean): void;
}) {
  const phone = usePhone();
  const [title, setTitle] = useState(item.title);
  const [dating, setDating] = useState(false);
  useEffect(() => setTitle(item.title), [item.title]);
  const fields: DateFields = { date: dateInputValue(item.start), start: item.end ? clock(item.start) : "", end: item.end ? clock(item.end) : "", recurrence: null };
  const change = (next: Partial<DateFields>) => { if (next.date === "") return; onSave({ fields: { date: next.date ?? fields.date, start: next.start ?? fields.start, end: next.end ?? fields.end } }); };
  const commit = () => { const next = title.trim(); if (next && next !== item.title) onSave({ title: next }); else setTitle(item.title); };
  // As a task row's date chip: "Today 17:00-17:30", in the date's colour.
  const due = { dueDate: item.start, dueDateEnd: item.end };
  const when = shortDateLabel(due);
  const dateClass = isOverdue(due) ? "pill due overdue" : isDueToday(due) ? "pill due today" : "pill due";
  const project = item.place?.projectId ?? "";
  const projectName = projects.find(row => row.id === project)?.name;
  const action = "icon-button shrink-0 text-muted-foreground hover:text-foreground disabled:opacity-40";
  return <li className="task-row mx-0 [content-visibility:visible] last:border-b-0" data-proposed-task={item.id} data-conflict={item.conflict ? item.conflict.hard ? "hard" : "soft" : undefined}>
    <span className="checkbox" aria-hidden="true" />
    <div className="row-body">
      <Input aria-label="Task title" value={title} maxLength={200} disabled={disabled} onChange={(event) => setTitle(event.target.value)} onBlur={commit}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } if (event.key === "Escape") setTitle(item.title); }}
        className="task-title h-6 rounded-none border-0 p-0 text-base shadow-none focus-visible:ring-0" />
      <div className="row-meta">
        {phone ? <button type="button" className={dateClass} aria-label={`Date: ${when}`} disabled={disabled} onClick={() => setDating(true)}><CalendarDays />{when}</button>
          : <Popover label={`Date: ${when}`} triggerClassName={dateClass} trigger={<><CalendarDays />{when}</>}>
            {close => <DatePicker popover label={when} value={fields} onChange={change} close={close} />}
          </Popover>}
        {dating && <DateSheet label={when} value={fields} onChange={change} onClose={() => setDating(false)} />}
        <PendingConflict change={item} />
        <span className="ml-auto">
          <Dropdown label="Project" value={project} className="pill project" options={[{ value: "", label: "Inbox" }, ...projects.map(row => ({ value: row.id, label: row.name }))]}
            onChange={(value) => onSave({ projectId: value || null })} triggerContent={<>{projectName ?? "Inbox"}{projectName ? <Hash /> : <Inbox />}</>} />
        </span>
      </div>
    </div>
    <button type="button" className={action} disabled={disabled} aria-label={`Drop: ${item.title}`} title="Drop" onClick={() => onDecide(false)} data-draft-action="decline"><X /></button>
    <button type="button" className={action} disabled={disabled} aria-label={`Accept: ${item.title}`} title={item.conflict ? `Accept anyway: ${item.conflict.reason}` : "Accept"}
      onClick={() => onDecide(true)} data-draft-action="accept"><Check /></button>
  </li>;
}

/** The Coach's reply: its key point first, the rest as a short list, the words that matter in bold; `brief`: the key point only. */
function Reply({ text, brief = false }: { text: string; brief?: boolean }) {
  const line = (parts: string[]) => parts.map((part, index) => index % 2 ? <strong key={index} className="font-semibold">{part}</strong> : part);
  const blocks = replyBlocks(text);
  return <div className="flex min-w-0 flex-col gap-1.5 text-sm">{(brief ? blocks.slice(0, 1).map(block => ({ list: false, lines: block.lines.slice(0, 1) })) : blocks).map((block, index) => block.list
    ? <ul key={index} className="flex list-disc flex-col gap-0.5 pl-4 marker:text-muted-foreground">{block.lines.map((parts, item) => <li key={item}>{line(parts)}</li>)}</ul>
    : block.lines.map((parts, item) => <p key={`${index}-${item}`}>{line(parts)}</p>))}</div>;
}

function DocumentChip({ document, disabled, onRemove }: { document: CoachDocumentDto; disabled: boolean; onRemove(): void }) {
  const Icon = document.kind === "image" ? Image : FileText;
  return <li className="flex max-w-56 items-center gap-1 rounded-md border border-border bg-muted py-0.5 pr-0.5 pl-1.5 text-xs" data-coach-document={document.id}>
    <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
    <span className="truncate" title={document.name}>{document.name}</span>
    <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${document.name}`} disabled={disabled} onClick={onRemove}><X /></Button>
  </li>;
}
