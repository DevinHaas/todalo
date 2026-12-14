import { usePhone } from "./mobile-nav";
import { createContext, memo, useCallback, useContext, useEffect, useId, useMemo, useReducer, useRef, useState, type Dispatch, type FormEvent, type KeyboardEvent, type Ref, type SetStateAction } from "react";
import { AlarmClock, ArrowUp, AudioLines, Calendar1, CalendarIcon, Check, Flag, Goal, Hash, Inbox, Plus, Tag, X } from "lucide-react";
import { Link, useInRouterContext } from "react-router";
import type { QuickAddMatch } from "@todalo/ramble/quick-add";
import {
  canonicalDateText, canonicalRecurrenceText, canonicalTimeText, highlightSegments, quickAddTimeMatchText,
  spliceMatch, syncQuickAddFields,
} from "@todalo/ramble/quick-add-sync";
import type { Recurrence } from "@todalo/ramble/recurrence";
import { dateInputValue, localInstant, operationId, timeInputValue, type NewTask, type Placement, type TaskDetails, type TaskDto } from "./tasks";
import {
  composerFields, dateValue, dueDateLabel, fromDateValue, fromRecurrenceDto, labelMention, parseTitle, quickAddTask, quickDates, rejectPhrase, savedPhrases, scheduleOf, seedState,
  toRecurrenceDto, withoutMention, type RejectedPhrases,
} from "./quick-add";
import { CHARCOAL } from "./metadata";
import { Calendar, Dropdown, Popover, type Option } from "./popover";
import { releaseFocus } from "./software-keyboard";
import { inlineError } from "./toasts";
import { cn } from "./ui";
import { LinesSkeleton } from "./skeletons";
import { DatePicker, DateSheet, type DateFields } from "./date-sheet";
import { DraggableDialog } from "./quick-add-drag";

const PARSE_DEBOUNCE_MS = 150;

/**
 * The account's smart date recognition setting for every composer (legacy
 * SmartDateRecognitionProvider), provided by SmartDatesProvider. Off unless
 * known to be on, so a draft typed while settings load never gains a date the
 * user opted out of.
 */
export const SmartDates = createContext(false);

/**
 * The account's projects and labels for every composer's project picker and
 * Additional actions (ComposerChoicesProvider). Until they load the picker
 * offers Inbox and the composer's own project, and labels show as loading.
 */
export interface Choice { id: string; name: string; color?: string | null }
export const ComposerChoices = createContext<{ projects?: Choice[]; labels?: Choice[] }>({});

/**
 * The one add/edit-task UI; variants differ only in chrome:
 * - `modal`: the quick add card over the page (backdrop, ⌘-draggable, a rising sheet on the phone);
 *   quick add (Q), a calendar slot and the Plan's Add task. Always open; Escape, × or the backdrop cancel.
 * - `inline`: the compact card in a list (sections, Upcoming days, inserts, sub-tasks); closed it is the
 *   "+ Add task" button, and pressing anywhere outside closes it.
 * - `edit`: the inline card editing `editing` in place (⌘E on a row, a Ramble card).
 */
export type ComposerVariant = "modal" | "inline" | "edit";

/**
 * The legacy TaskComposer with smart quick add (tickets 5, 12). Recognized
 * date/time/repeat phrases are highlighted in a backdrop under a transparent
 * input (ADR 0002) and fill the date pill; tapping a highlight rejects it for
 * this draft, and a manual pick in the date pill wins over the phrase (and
 * rewrites it) until the phrase changes — the shared @todalo/ramble rules.
 * Input is kept until the server confirms. The operation ID is reused while
 * the task to create is unchanged, so resubmitting after an unclear failure
 * cannot create a second copy of a task that was in fact saved.
 */
export function Composer({ dueDate, dueDateEnd, destination, onCreate, onCancel, startOpen = false, variant: given, className, smartDates: override, projectId = null, sectionId = null, placement, parentId, editing, onUpdate, label: triggerLabel = "Add task" }: {
  /** The closed composer's button text (the goal page's "Add milestone"); a modal's accessible name. */
  label?: string;
  /** Initial due date (with time for a schedule slot); null starts undated (Inbox). */
  dueDate: () => string | null;
  /** End of a schedule slot (ticket 16). */
  dueDateEnd?: () => string | null;
  /** Date pill text while the seeded date is kept (Upcoming days, schedule slots). */
  destination?: string;
  /** `direction`: where the next draft goes (below the task just added, or above it). */
  onCreate?: (task: NewTask, direction: "above" | "below") => Promise<unknown>;
  onCancel?: () => void;
  startOpen?: boolean;
  /** Defaults to `edit` with `editing`, else `inline`. */
  variant?: ComposerVariant;
  /** Extra classes on an inline or edit card (a list row's edit). */
  className?: string;
  /** Overrides the SmartDates context (tests). */
  smartDates?: boolean;
  /** The project view section it was opened in (legacy TaskComposer projectId/sectionId); null is the Inbox. */
  projectId?: string | null; sectionId?: string | null;
  /**
   * Where the task goes in its project's manual order. Top/bottom composers
   * show a position toggle; after each add the next draft goes below the task
   * just added (or above it, with Save task and add above), as legacy did.
   */
  placement?: Placement;
  /** Adds a sub-task: it joins the parent's project and section (pass them), so no project picker. */
  parentId?: string;
  /**
   * Edits this task instead of adding one (⌘E on a row): the draft starts from it
   * (pass its dueDate, project and section too), and ✓ hands the changes and the
   * picked project to onUpdate, then closes.
   */
  editing?: TaskDto;
  onUpdate?: (details: TaskDetails, projectId: string | null) => Promise<unknown>;
}) {
  const account = useContext(SmartDates);
  const choices = useContext(ComposerChoices);
  const routed = useInRouterContext();
  const smartDates = override ?? account;
  const variant = given ?? (editing ? "edit" : "inline");
  const seed = () => seedState(dueDate(), editing ? editing.dueDateEnd : dueDateEnd?.() ?? null, editing?.recurrence);
  const [open, setOpen] = useState(startOpen || variant === "modal");
  const [title, setTitle] = useState(editing?.title ?? "");
  const [parsedTitle, setParsedTitle] = useState("");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [describing, setDescribing] = useState(Boolean(editing?.description));
  // Editing: date words already in the title keep their meaning as text; only new ones set the date.
  const [rejected, setRejected] = useState<RejectedPhrases>(() => editing ? savedPhrases(editing.title, smartDates) : new Map());
  const [sync, dispatch] = useReducer(syncQuickAddFields, undefined, seed);
  const [seeded] = useState(() => scheduleOf(sync).date);
  // The slot's (or edited task's) time: "for 1h" alone lengthens it.
  const [base] = useState(() => sync.time.value ? { start: sync.time.value, end: sync.endTime.value || null } : undefined);
    const [customRepeat, setCustomRepeat] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [project, setProject] = useState(projectId);
  const [position, setPosition] = useState(placement);
  const [metadata, setMetadata] = useState(() => editing
    ? { priority: editing.priority, deadline: editing.deadline ? dateInputValue(editing.deadline) : "", labelIds: [...editing.labelIds] }
    : { priority: 4, deadline: "", labelIds: [] as string[] });
  const operation = useRef<{ key: string; id: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement | null>(null);
  // Stable: an inline ref callback is a new ref each render, and React 19 runs the old one's
  // cleanup (releaseFocus: blur the focused field) on every keystroke's render.
  const formRef = useCallback((node: HTMLFormElement | null) => { form.current = node; return releaseFocus(node); }, []);
  const closeNow = useRef((_refocus?: boolean) => {});
  const trigger = useRef<HTMLButtonElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  // `@` label autocomplete: the caret, the active suggestion, and a mention dismissed with Escape.
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const menuId = useId();

  useEffect(() => { const timer = setTimeout(() => setParsedTitle(title), PARSE_DEBOUNCE_MS); return () => clearTimeout(timer); }, [title]);
  // Debounced, so field sync does not refire on every keystroke…
  const parsed = useMemo(() => parseTitle(parsedTitle, smartDates, rejected, undefined, base, true), [parsedTitle, smartDates, rejected, base]);
  useEffect(() => dispatch({ type: "parse", parsed }), [parsed]);
  // …while the highlight offsets always follow the title as typed.
  const live = useMemo(() => parseTitle(title, smartDates, rejected, undefined, base, true), [title, smartDates, rejected, base]);
  const mention = labelMention(title, caret);
  const suggestions = mention && mention.start !== dismissed && choices.labels
    ? choices.labels.filter(label => !metadata.labelIds.includes(label.id) && label.name.toLowerCase().includes(mention.query.toLowerCase())) : [];
  const highlighted = Math.min(active, suggestions.length - 1);
  const schedule = useMemo(() => scheduleOf(sync), [sync]);
  // The chips row (ComposerChips, memoised) calls the latest schedule actions through these
  // stable wrappers, so typing a title does not re-render it.
  const latest = useRef<ScheduleActions>({ date: () => {}, start: () => {}, end: () => {}, repeat: () => {} });
  const scheduleActions = useMemo<ScheduleActions>(() => ({
    date: (date) => latest.current.date(date), start: (time) => latest.current.start(time),
    end: (time) => latest.current.end(time), repeat: (recurrence) => latest.current.repeat(recurrence),
  }), []);

  // A new draft remounts the chips, so a date popover or sheet left open never carries over to it.
  const [draft, setDraft] = useState(0);
  const reset = () => {
    setDraft(count => count + 1); setTitle(""); setParsedTitle(""); setDescription(""); setDescribing(false); setRejected(new Map()); dispatch({ type: "seed", date: seeded, time: "" });
    setMetadata({ priority: 4, deadline: "", labelIds: [] }); operation.current = null;
  };
  const close = (refocus = true) => { setOpen(false); reset(); setError(null); setPosition(placement); onCancel?.(); if (refocus) requestAnimationFrame(() => trigger.current?.focus()); };
  closeNow.current = close;
  // Pressing anywhere outside an open add composer (another task, a checkbox…) closes it.
  // ponytail: a modal and an edit keep their own dismissal; the repeat dialog sits outside the form.
  useEffect(() => {
    if (!open || variant !== "inline" || customRepeat) return;
    // A chip's menu may render on the body (popover.tsx, phone row): picking from it is not "elsewhere".
    const outside = (event: PointerEvent) => { if (!(form.current?.closest(".inline-quick-add") ?? form.current)?.contains(event.target as Node) && !(event.target as Element).closest?.(".popover, .phone-sheet-backdrop")) closeNow.current(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, variant, customRepeat]);
  const phone = usePhone();
  // A modal or edit focuses without scrolling: on the phone the modal's sheet is still below the screen
  // at this point (rising with the keyboard), and iOS would pan the page to reveal the field.
  useEffect(() => { if (open && variant !== "inline") input.current?.focus({ preventScroll: true }); }, [open, variant]);
  // Phone: the modal's sheet rises (styles.css .risen) the moment the keyboard starts up, or after a beat
  // when no on-screen keyboard comes (hardware keyboard, desktop). Set on the node: no render in the way.
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (variant !== "modal") return;
    const view = window.visualViewport;
    const rise = () => sheet.current?.classList.add("risen");
    const keyboard = () => { if (document.documentElement.hasAttribute("data-keyboard")) rise(); };
    view?.addEventListener("resize", keyboard);
    const fallback = setTimeout(rise, 600);
    return () => { view?.removeEventListener("resize", keyboard); clearTimeout(fallback); };
  }, [variant]);
  if (!open) return <button ref={trigger} type="button" className="composer" onClick={() => setOpen(true)}><Plus />{triggerLabel}</button>;

  function reject(match: QuickAddMatch) {
    setRejected(previous => rejectPhrase(previous, match.text));
    dispatch({ type: "reject", kind: match.kind });
    // Rejecting the date also drops its time, as clearing the date does.
    if (match.kind === "date") dispatch({ type: "reject", kind: "time" });
  }
  // A manual pick rewrites the phrase it overrides to a canonical form, so the
  // title and the pill never visibly disagree; returns the anchoring text.
  function manualPhrase(kind: QuickAddMatch["kind"], canonical: string | null) {
    const match = live.matches.find(item => item.kind === kind);
    if (canonical && match) { setTitle(current => spliceMatch(current, match, canonical)); return canonical; }
    return match?.text ?? null;
  }
  function changeDate(date: Date | undefined) {
    dispatch({ type: "manualDate", date, matchText: manualPhrase("date", date ? canonicalDateText(date) : null) });
    if (!date) { changeStart(""); changeEnd(""); }
  }
  function changeStart(time: string) { dispatch({ type: "manualTime", time, matchText: manualPhrase("time", time ? canonicalTimeText(time) : null) }); }
  // The end time rides the start's phrase and never rewrites the title.
  function changeEnd(time: string) { dispatch({ type: "manualEndTime", time, matchText: quickAddTimeMatchText(live.matches) }); }
  function changeRepeat(recurrence: Recurrence | undefined) {
    dispatch({ type: "manualRecurrence", recurrence, matchText: manualPhrase("recurrence", recurrence ? canonicalRecurrenceText(recurrence) : null) });
  }
  latest.current = { date: changeDate, start: changeStart, end: changeEnd, repeat: changeRepeat };
  function pickLabel(label: Choice) {
    if (!mention) return;
    const next = withoutMention(title, mention, caret);
    setTitle(next.title); setCaret(next.caret); setActive(0);
    setMetadata(current => ({ ...current, labelIds: [...current.labelIds, label.id] }));
    requestAnimationFrame(() => input.current?.setSelectionRange(next.caret, next.caret));
  }
  function mentionKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (!suggestions.length || !mention) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step) { event.preventDefault(); setActive((highlighted + step + suggestions.length) % suggestions.length); }
    else if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); pickLabel(suggestions[highlighted]!); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDismissed(mention.start); }
  }
  const syncScroll = () => { if (backdrop.current && input.current) backdrop.current.scrollLeft = input.current.scrollLeft; };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Save task and add above (keyboard) submits through the same Add task button.
    const direction = event.currentTarget.dataset.direction === "above" ? "above" : "below";
    delete event.currentTarget.dataset.direction;
    if (!title.trim() || pending) return;
    const fields = quickAddTask(title, sync, parseTitle(title, smartDates, rejected, undefined, base));
    if (editing) {
      setPending(true); setError(null);
      try {
        await onUpdate?.({
          updatedAt: editing.updatedAt ?? "", title: fields.title, description: description.trim(), priority: metadata.priority,
          deadline: metadata.deadline ? localInstant(metadata.deadline) : null, dueDate: fields.dueDate, dueDateEnd: fields.dueDateEnd, recurrence: fields.recurrence,
          ...(choices.labels && { labelIds: metadata.labelIds.filter(id => choices.labels!.some(label => label.id === id)) }),
        }, project);
        close();
      } catch (reason) {
        setError(inlineError(reason));
      } finally { setPending(false); }
      return;
    }
    const task = {
      title: fields.title, ...(description.trim() && { description: description.trim() }), dueDate: fields.dueDate,
      ...(fields.dueDateEnd && { dueDateEnd: fields.dueDateEnd }), ...(fields.recurrence && { recurrence: fields.recurrence }),
      ...composerFields(metadata, project, { projectId, sectionId, placement: position }), ...(parentId && { parentId }),
    };
    const key = JSON.stringify(task);
    if (operation.current?.key !== key) operation.current = { key, id: operationId() };
    // Optimistic: the row shows at once (tasks.ts draftTask) and the write retries on its own,
    // so the composer resets without waiting for the server. A create that still fails is
    // toasted with Retry; its title comes back here if the field is still empty.
    setError(null);
    const created = operation.current.id;
    const typed = title;
    Promise.resolve(onCreate?.({ id: created, ...task }, direction)).catch((reason: unknown) => {
      setTitle(current => current || typed);
      setError(inlineError(reason));
    });
    if (task.placement) setPosition({ edge: direction, anchorId: created });
    reset();
    input.current?.focus();
  }

  const today = schedule.date?.toDateString() === new Date().toDateString();
  const sameAsSeed = schedule.date && seeded && schedule.date.getTime() === seeded.getTime();
  const time = schedule.start && schedule.end ? `${schedule.start}-${schedule.end}` : schedule.start;
  const label = (sameAsSeed && destination) || dueDateLabel(schedule.date);
  const deadline = fromDateValue(metadata.deadline);
  const projects: Option<string>[] = [{ value: "", label: "Inbox", icon: <Inbox /> },
    ...projectOptions(choices.projects, projectId).map(choice => ({ value: choice.id, label: choice.name, icon: <Hash /> }))];
  const priorityName = metadata.priority === 4 ? "Priority" : `Priority ${metadata.priority}`;
  const chips = <ComposerChips key={draft} describing={describing} onDescribe={setDescribing} labels={choices.labels} metadata={metadata} setMetadata={setMetadata}
    schedule={schedule} label={label} time={time} today={today} priorityName={priorityName} position={position} setPosition={setPosition}
    onCustomRepeat={setCustomRepeat} actions={scheduleActions} />;
  // A sub-task's project is its parent's: shown, not picked.
  const projectPicker = parentId ? <span className="chip">{projectId ? <Hash /> : <Inbox />}{projectId ? choices.projects?.find(item => item.id === projectId)?.name ?? "Project" : "Inbox"}</span>
    : <Dropdown label="Project" value={project ?? ""} options={projects} onChange={(value) => setProject(value || null)} className="chip" chevron={false} />;
  // Legacy composer waveform: Ramble with this draft's date as the default (ticket 21).
  const ramble = (className: string) => routed && <Link to={schedule.date ? `/ramble?date=${dateValue(schedule.date)}` : "/ramble"} className={className} aria-label="Open Ramble" onClick={() => close()}><AudioLines /></Link>;
  // Quick add's one action: save an edit, send a title, or (empty) open Ramble.
  const primary = editing ? <button type="submit" className="quick-primary" aria-label="Save task" disabled={pending || !title.trim()}><Check /></button>
    : title.trim() ? <button type="submit" className="quick-primary" aria-label="Add task" disabled={pending}><ArrowUp /></button>
    : ramble("quick-primary") || <button type="submit" className="quick-primary" aria-label="Add task" disabled><AudioLines /></button>;
  // Every composer has the quick add's layout; an inline one (lists, Upcoming days) is the
  // compact Todoist row: title line, then one line of chips with close and send.
  const body = <>
    <form ref={formRef} className="composer-form quick" onSubmit={(event) => { event.stopPropagation(); void submit(event); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } }} data-region="composer">
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="quick-add-title">
        <TitleHighlights ref={backdrop} className="quick-add-backdrop" title={title} matches={live.matches} onReject={reject} />
        <input ref={input} autoFocus={variant === "inline"} aria-label="Task name" placeholder="Task name" enterKeyHint="done" autoComplete="off" value={title}
          role="combobox" aria-autocomplete="list" aria-expanded={suggestions.length > 0} aria-controls={menuId}
          aria-activedescendant={suggestions.length ? `${menuId}-${highlighted}` : undefined} onKeyDown={mentionKeys}
          onChange={(event) => { setTitle(event.target.value); setCaret(event.target.selectionStart ?? event.target.value.length); setActive(0); }}
          onScroll={syncScroll} onSelect={(event) => { syncScroll(); setCaret(event.currentTarget.selectionStart ?? 0); }} />
        {suggestions.length > 0 && <div id={menuId} role="listbox" aria-label="Labels" className="popover mention-menu">
          {suggestions.map((label, index) => <div key={label.id} id={`${menuId}-${index}`} role="option" aria-selected={index === highlighted} className="popover-item"
            onPointerDown={(event) => { event.preventDefault(); pickLabel(label); }} onPointerEnter={() => setActive(index)}>
            <Tag style={{ color: label.color ?? CHARCOAL }} />{label.name}
          </div>)}
        </div>}
      </div>
      {describing && <input autoFocus aria-label="Description" placeholder="Description" value={description} onChange={(event) => setDescription(event.target.value)} />}
      {phone ? <div className="composer-bar">
        {/* Phone, as Todoist: one row of chips (and the project) that scrolls sideways under a pinned Ramble / send button. */}
        <div className="composer-scroll" data-scroll-row="">{chips}{projectPicker}</div>
        {primary}
      </div> : chips}
      {!phone && <div className="composer-footer">
        {projectPicker}
        <div className="composer-actions">
          <button type="button" className="icon-button quick-close" aria-label="Close" onClick={() => close()}><X /></button>
          {primary}
        </div>
      </div>}
    </form>
    {customRepeat && <CustomRepeatDialog recurrence={schedule.recurrence} onClose={() => setCustomRepeat(false)} onConfirm={(recurrence) => { changeRepeat(recurrence); setCustomRepeat(false); }} />}
  </>;
  // 40% from the top by default; ⌘-drag moves it (quick-add-drag.tsx).
  if (variant === "modal") return <div className="dialog-backdrop pt-0" onClick={(event) => { if (event.target === event.currentTarget) close(false); }}>
    <DraggableDialog ref={sheet} role="dialog" aria-modal="true" aria-label={triggerLabel} className="dialog quick-add mt-[40vh]" data-region="quick-add">{body}</DraggableDialog>
  </div>;
  return <div className={cn("dialog quick-add inline-quick-add", className)} aria-label={editing && `Edit ${editing.title}`}>{body}</div>;
}

/**
 * The highlighted phrases behind a title field (ADR 0002): the text is transparent, so only the
 * highlights show, over the field's own text; a click on one rejects it. The composer's input and
 * the task sheet's title share it; `className` gives it the field's exact box and typography.
 */
export function TitleHighlights({ ref, className, title, matches, onReject }: {
  ref?: Ref<HTMLDivElement>; className: string; title: string; matches: QuickAddMatch[]; onReject(match: QuickAddMatch): void;
}) {
  const segments = highlightSegments(title, matches);
  return <div ref={ref} className={className} aria-hidden="true">
    {segments.map((segment, index) => {
      // Phrases only a space apart share one highlight ("today 4pm for 1h"); its ends get the
      // padding, offset by an equal negative margin so the highlight stays on the input's text.
      const lit = (at: number) => Boolean(segments[at]?.match) || (/^\s+$/.test(segments[at]?.text ?? "x") && Boolean(segments[at - 1]?.match && segments[at + 1]?.match));
      if (!lit(index)) return <span key={index}>{segment.text}</span>;
      const ends = cn("py-1", !lit(index - 1) && "-ml-0.5 rounded-l pl-0.5", !lit(index + 1) && "-mr-0.5 rounded-r pr-0.5");
      return segment.match
        ? <span key={index} role="button" tabIndex={-1} className={cn("quick-add-match", ends)} data-kind={segment.match.kind} onClick={() => onReject(segment.match!)}>{segment.text}</span>
        : <span key={index} className={cn("quick-add-match pointer-events-none", ends)}>{segment.text}</span>;
    })}
  </div>;
}

// The composer's own project stays selectable while the list loads (or if it failed).
const projectOptions = (projects: Choice[] | undefined, own: string | null): Choice[] =>
  projects ?? (own ? [{ id: own, name: "This project" }] : []);

/** Priority choices with the legacy flag colors (red, orange, blue, none). */
export const priorityOptions: Option<number>[] = [1, 2, 3, 4].map(priority => ({
  value: priority, label: `Priority ${priority}${priority === 1 ? " — highest" : priority === 4 ? " — normal" : ""}`, icon: <Flag data-priority={priority} />,
}));

/** Quick dates, "none", and a month grid: the Date and Deadline popovers' shared top half. */
export function DatePanel({ value, none, onPick }: { value?: Date; none: string; onPick(date: Date | undefined): void }) {
  return <>
    <div className="panel-list">
      {quickDates().map(({ label, day, date }) => <button key={label} type="button" onClick={() => onPick(date)}>{label}<span>{day}</span></button>)}
      <button type="button" onClick={() => onPick(undefined)}>{none}</button>
    </div>
    <Calendar selected={value} onSelect={onPick} />
  </>;
}

const UNITS: Recurrence["unit"][] = ["day", "week", "month", "year"];

/** The legacy Custom repeat dialog: basis, every N units, and an optional end date. */
export function CustomRepeatDialog({ recurrence, onClose, onConfirm }: { recurrence: Recurrence | undefined; onClose(): void; onConfirm(recurrence: Recurrence): void }) {
  const [basedOn, setBasedOn] = useState<Recurrence["basedOn"]>(recurrence?.basedOn ?? "scheduled");
  const [n, setN] = useState(String(recurrence?.n ?? 1));
  const [unit, setUnit] = useState<Recurrence["unit"]>(recurrence?.unit ?? "day");
  const [ends, setEnds] = useState<"never" | "on">(recurrence?.until ? "on" : "never");
  const [until, setUntil] = useState(dateValue(recurrence?.until ?? undefined));
  const count = parseInt(n, 10);
  const valid = count > 0 && count <= 1000 && (ends === "never" || Boolean(until));
  const confirm = () => { if (valid) onConfirm({ n: count, unit, basedOn, until: ends === "on" ? fromDateValue(until) : null }); };
  return <div className="dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="custom-repeat-title" className="dialog custom-repeat"
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }} data-region="dialog">
      <h2 id="custom-repeat-title" className="dialog-title">Custom repeat</h2>
      <form ref={releaseFocus} onSubmit={(event) => { event.preventDefault(); confirm(); }}>
        <p className="panel-heading">Based on</p>
        <div className="segmented">
          <button type="button" className={basedOn === "scheduled" ? "button small" : "button outline small"} aria-pressed={basedOn === "scheduled"} onClick={() => setBasedOn("scheduled")}>Scheduled date</button>
          <button type="button" className={basedOn === "completed" ? "button small" : "button outline small"} aria-pressed={basedOn === "completed"} onClick={() => setBasedOn("completed")}>Completed date</button>
        </div>
        <div className="every-n">
          <span>Every</span>
          <input autoFocus type="number" min={1} max={1000} inputMode="numeric" aria-label="Repeat every" value={n} onChange={(event) => setN(event.target.value)} />
          <Dropdown<Recurrence["unit"]> label="Repeat unit" value={unit} onChange={setUnit} options={UNITS.map(value => ({ value, label: (count || 1) === 1 ? value : `${value}s` }))} />
        </div>
        <p className="panel-heading">Ends</p>
        <div className="segmented">
          <button type="button" className={ends === "never" ? "button small" : "button outline small"} aria-pressed={ends === "never"} onClick={() => setEnds("never")}>Never</button>
          <button type="button" className={ends === "on" ? "button small" : "button outline small"} aria-pressed={ends === "on"} onClick={() => setEnds("on")}>On date</button>
        </div>
        {ends === "on" && <label>End date<input type="date" value={until} onChange={(event) => setUntil(event.target.value)} /></label>}
        <div className="composer-actions">
          <button type="button" className="button outline" onClick={onClose}>Cancel</button>
          <button type="submit" className="button" disabled={!valid}>Set</button>
        </div>
      </form>
    </div>
  </div>;
}

interface ScheduleActions { date(date: Date | undefined): void; start(time: string): void; end(time: string): void; repeat(recurrence: Recurrence | undefined): void }
type ComposerMetadata = { priority: number; deadline: string; labelIds: string[] };

/** The composer's chips (labels, date, deadline, priority): memoised, so a title keystroke skips them. */
const ComposerChips = memo(function ComposerChips({ describing, onDescribe, labels, metadata, setMetadata, schedule, label, time, today, priorityName, position, setPosition, onCustomRepeat, actions }: {
  describing: boolean; onDescribe(value: boolean): void; labels: Choice[] | undefined;
  metadata: ComposerMetadata; setMetadata: Dispatch<SetStateAction<ComposerMetadata>>;
  schedule: ReturnType<typeof scheduleOf>; label: string; time: string; today: boolean; priorityName: string;
  position: Placement | undefined; setPosition: Dispatch<SetStateAction<Placement | undefined>>; onCustomRepeat(value: boolean): void; actions: ScheduleActions;
}) {
  const deadline = fromDateValue(metadata.deadline);
  const phone = usePhone();
  const [dating, setDating] = useState(false);
  const dateTrigger = <>{today ? <Calendar1 /> : <CalendarIcon />}{label}{time && ` ${time}`}</>;
  const dateFields = { date: dateValue(schedule.date), start: schedule.start ?? "", end: schedule.end ?? "", recurrence: schedule.recurrence ? toRecurrenceDto(schedule.recurrence) : null };
  const changeDate = (change: Partial<DateFields>) => {
    if (change.date !== undefined) actions.date(fromDateValue(change.date));
    if (change.start !== undefined) actions.start(change.start);
    if (change.end !== undefined) actions.end(change.end);
    if (change.recurrence !== undefined) actions.repeat(change.recurrence ? fromRecurrenceDto(change.recurrence) : undefined);
  };
  return <div className="composer-pills">
    {/* The + menu holds what the chips do not: the description and labels. */}
    <Popover label="More options" triggerClassName="chip chip-square" trigger={<Plus />} data={{ "data-composer-more": "" }}>
      {close => <>
        {!describing && <button type="button" className="popover-item add-description" onClick={() => { onDescribe(true); close(false); }}>Add description</button>}
        <p className="panel-heading">Labels</p>
        {!labels ? <LinesSkeleton rows={3} label="Loading labels" /> : labels.length > 0 ? labels.map(choice => <label key={choice.id} className="popover-item label-option">
          <input type="checkbox" checked={metadata.labelIds.includes(choice.id)} onChange={(event) => setMetadata(current => ({ ...current, labelIds: event.target.checked ? [...current.labelIds, choice.id] : current.labelIds.filter(id => id !== choice.id) }))} />{choice.name}
        </label>) : <p className="state">Create labels in Labels.</p>}
      </>}
    </Popover>
    {metadata.labelIds.map(id => labels?.find(label => label.id === id)).filter(label => label !== undefined).map(label =>
      <button key={label.id} type="button" className="chip set" aria-label={`Remove label ${label.name}`}
        onClick={() => setMetadata(current => ({ ...current, labelIds: current.labelIds.filter(id => id !== label.id) }))}>
        <Tag style={{ color: label.color ?? CHARCOAL }} />{label.name}<X />
      </button>)}
    {/* Phone: the task sheet's Date drawer, with Time and Repeat rows beside the calendar. */}
    {phone ? <span className={schedule.date ? "chip-group set" : "chip-group"} data-tone={today ? "today" : "date"}>
      <button type="button" className="chip" aria-label={`Date: ${label}${time ? ` ${time}` : ""}`} onClick={() => setDating(true)}>{dateTrigger}</button>
      {schedule.date && <button type="button" className="icon-button small" aria-label="Clear date" onClick={() => actions.date(undefined)}><X /></button>}
    </span> : <Popover className={schedule.date ? "chip-group set" : "chip-group"} label={`Date: ${label}${time ? ` ${time}` : ""}`} data={{ "data-tone": today ? "today" : "date" }}
      trigger={dateTrigger}
      after={schedule.date && <button type="button" className="icon-button small" aria-label="Clear date" onClick={() => actions.date(undefined)}><X /></button>}>
      {close => <DatePicker popover label={`${label}${time ? ` ${time}` : ""}`} value={dateFields} onChange={changeDate} close={close}
        onCustom={() => { onCustomRepeat(true); close(false); }} />}
    </Popover>}
    {dating && <DateSheet label={label} onClose={() => setDating(false)} value={dateFields} onChange={changeDate} />}
    <Popover className={deadline ? "chip-group set" : "chip-group"} label={`Deadline: ${deadline ? dueDateLabel(deadline) : "none"}`} data={{ "data-metadata-field": "deadline" }}
      trigger={<><Goal />{deadline ? dueDateLabel(deadline) : "Deadline"}</>}
      after={deadline && <button type="button" className="icon-button small" aria-label="Clear deadline" onClick={() => setMetadata(current => ({ ...current, deadline: "" }))}><X /></button>}>
      {close => <DatePanel value={deadline} none="No deadline" onPick={(date) => { setMetadata(current => ({ ...current, deadline: dateValue(date) })); close(); }} />}
    </Popover>
    <Dropdown label="Priority" value={metadata.priority} options={priorityOptions} className={metadata.priority !== 4 ? "chip set" : "chip"} data={{ "data-metadata-field": "priority" }}
      onChange={(priority) => setMetadata(current => ({ ...current, priority }))} triggerContent={<><Flag data-priority={metadata.priority} />{priorityName}</>} />
    {/* ponytail: legacy stub pills, no feature behind them yet. */}
    <button type="button" className="chip chip-icon" disabled aria-label="Reminders" title="Reminders"><AlarmClock /></button>
    {(position?.edge === "top" || position?.edge === "bottom") && <button type="button" className="chip" aria-label={`Position: ${position.edge}`}
      onClick={() => setPosition({ edge: position.edge === "top" ? "bottom" : "top" })}>{position.edge === "top" ? "Add at top" : "Add at bottom"}</button>}
  </div>;
});
