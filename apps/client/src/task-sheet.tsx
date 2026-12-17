import { Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Link, useInRouterContext } from "react-router";
import {
  ArrowDown, ArrowUp, CalendarDays, Check, CalendarMinus, Link2, SquareArrowOutUpRight, ChevronDown, ChevronRight, ChevronUp, Circle as CircleIcon, CircleCheck, Ellipsis, Flag, GitBranch, Goal, Hash, Inbox, Milestone, Zap, Paperclip, FolderInput, Plus, Repeat, Tag, TextAlignStart, Trash2, X,
} from "lucide-react";
import { MAX_SUBTASK_DEPTH } from "../../../packages/db/src/task-parent-validation";
import type { CommentDto } from "../../../packages/server/src/comment-dto";
import type { AttachmentDto } from "../../../packages/server/src/attachment-limits";
import {
  dateInputValue, deadlineLabel, localInstant, repeatChoice, repeatLabel, repeatPresets, shortDateLabel, timeInputValue,
  type NewTask, type RecurrenceDto, type TaskDetails, type TaskDto,
} from "./tasks";
import { AccountTransportError } from "./errors";
import { toasted } from "./toasts";
import { releaseFocus } from "./software-keyboard";
import { copyText, taskPath } from "./links";
import { Calendar, Dropdown, Popover } from "./popover";
import { DateSheet, dayValue, repeatOptions, type DateFields } from "./date-sheet";
import { Composer, ComposerChoices, DiscardDialog, priorityOptions, SmartDates, TitleHighlights, useLabelMention } from "./composer";
import { parseTitle, rejectPhrase, savedPhrases, titlePhrases } from "./quick-add";
import { ancestorsOf, subtaskRows, subtasksOf, TaskTree } from "./task-tree";
import { CoachMark, PendingAttachments, pendingFrame, usePendingChanges } from "./pending-changes";
import { GoalPicker, GoalSuggestion, MilestoneToggle, type GoalSlots, type MilestoneSlots } from "./goal-views";
import { moveCriterion, type CriterionDto } from "./goals";
import { EnergyToggle, energyChoices, type EnergySlots } from "./energy-screens";
import { Button, Checkbox, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Input, cn } from "./ui";
import { LinesSkeleton } from "./skeletons";
import { usePhone } from "./mobile-nav";
import { useSheetDrag } from "./sheet-drag";
import { MoveSheet, type MoveSlots } from "./move-sheet";

type ReadState<T> = { status: "pending" | "error" | "success"; data?: T; error: Error | null };

type Draft = { title: string; description: string; priority: number; deadline: string; date: string; start: string; end: string; recurrence: RecurrenceDto | null; labelIds: string[] };
const draftOf = (task: TaskDto): Draft => ({
  title: task.title, description: task.description ?? "", priority: task.priority, deadline: dateInputValue(task.deadline),
  date: dateInputValue(task.dueDate), start: timeInputValue(task.dueDate), end: timeInputValue(task.dueDateEnd, false), recurrence: task.recurrence,
  labelIds: task.labelIds,
});

/** The comments section's data and writes (comments.ts through task-sheet-screen). */
export interface CommentSlots {
  state: ReadState<CommentDto[] | null>;
  onRetry(): void;
  /** The signed-in user, for the composer's avatar. */
  author: { name: string; image: string | null };
  add(body: string): Promise<unknown>;
  remove(comment: CommentDto): void;
  error?: string | null;
  /** The task's attachments, shown in the thread as Todoist's file comments (paperclip, paste). */
  files?: FileSlots;
}

export interface FileSlots {
  state: ReadState<AttachmentDto[] | null>;
  attach(files: File[]): Promise<unknown>;
  remove(attachment: AttachmentDto): void;
  /** Bytes for an image preview. */
  bytes(id: string): Promise<ArrayBuffer>;
  /** Browser: a download link. Native: save the file instead. */
  href?(id: string): string;
  save?(attachment: AttachmentDto): void;
}

/**
 * The task sheet (task-detail-redesign 04): breadcrumb header, title and
 * description, sub-tasks and comments, and a property sidebar. Text and
 * properties edit a draft saved with the version it was opened from; a pristine
 * draft follows newer copies of the task, a dirty one is never replaced
 * silently — if another device changed the task, saving fails with
 * TASK_CHANGED and the user loads the current details or keeps the draft
 * (ticket 22). Moves, sub-tasks and comments save at once (they are not draft
 * fields). With `labels` (the user's list) labels are editable; without it they
 * are kept. Keyboard commands press its controls (`.task-editor .sheet-form`,
 * `data-field`, `data-navigate`, `data-insert`, the submit button).
 */
export function TaskEditor({ task, labels, shareUrl, onSave, onClose, onInsert, navigation, onComplete, onRemove, onMove, moveTo, onOpen, onAddSubtask, comments, goals, milestone, energy }: {
  task: TaskDto; labels?: { id: string; name: string }[];
  /** The resolved https task link (ticket 18); "Copy link" shows once known. */
  shareUrl?: string;
  onSave: (details: TaskDetails) => Promise<unknown>; onClose: () => void;
  /** Save and add above/below: called once the save succeeds. */
  onInsert?: (edge: "above" | "below") => void;
  /** Previous/Next: save, then open the adjacent task of the list it was opened from. */
  navigation?: { previous: boolean; next: boolean; go(step: -1 | 1): void };
  /** The completion circles (this task and its sub-tasks). */
  onComplete?: (task: TaskDto) => void;
  onRemove?: () => void;
  /** Project picker: resolves with the moved copy (the draft keeps its text). */
  onMove?: (projectId: string | null, sectionId?: string | null) => Promise<TaskDto>;
  /** The phone's Move To… sheet (sections and the owner's avatar); with onMove, a "Move to" chip ends the chip row. */
  moveTo?: MoveSlots;
  /** Opens a sub-task or parent in the sheet. */
  onOpen?: (id: string) => void;
  onAddSubtask?: (task: NewTask) => Promise<unknown>;
  comments?: CommentSlots;
  /** Goals ticket 02: links save at once (not a draft field); absent while Goals is hidden. */
  goals?: GoalSlots;
  /** Goals ticket 06: saves at once; absent while Goals is hidden. Without a linked goal the switch explains why it is off. */
  milestone?: MilestoneSlots;
  /** Goals ticket 26: rates the task's current occurrence at once; absent until it has started or is done. */
  energy?: EnergySlots;
}) {
  const tree = useContext(TaskTree);
  // Ticket 29: what a Coach draft would add under this task (sub-tasks in Subtasks, attachments below it).
  const pendingUnder = usePendingChanges().under.get(task.id) ?? [];
  const { projects } = useContext(ComposerChoices);
  const routed = useInRouterContext();
  const [base, setBase] = useState(task);
  const [draft, setDraft] = useState(() => draftOf(task));
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [copied, setCopied] = useState(false);
  const [writing, setWriting] = useState(false);
  const [moving, setMoving] = useState(false);
  const [dating, setDating] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [syncing, setSyncing] = useState(0);
  // Smart quick add in the title, as ⌘E's: the task's own phrases stay text, new ones highlight and apply on Save.
  const smartDates = useContext(SmartDates);
  const [rejected, setRejected] = useState(() => savedPhrases(task.title, smartDates));
  const live = useMemo(() => parseTitle(draft.title, smartDates, rejected, undefined, draft.date && draft.start ? { start: draft.start, end: draft.end || null } : undefined, true),
    [draft.title, draft.date, draft.start, draft.end, smartDates, rejected]);
  // Saves run one after another, each from the version the last one returned, so quick picks never conflict.
  const version = useRef(base.updatedAt);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => { version.current = base.updatedAt; }, [base.updatedAt]);
  const load = (copy: TaskDto) => { setBase(copy); setDraft(draftOf(copy)); setRejected(savedPhrases(copy.title, smartDates)); setDirty(false); setError(null); };
  // Not mid-save either: a first pick's saved copy would briefly undo a second, still saving.
  useEffect(() => { if (!dirty && !syncing && task.updatedAt !== base.updatedAt) load(task); }, [task, dirty, syncing, base.updatedAt]);
  const edit = (change: Partial<Draft>) => { setDraft(current => ({ ...current, ...change })); setDirty(true); };
  const changed = error instanceof AccountTransportError && error.code === "TASK_CHANGED";
  // The task's labels show in the title as `@name` tokens, as the composer's; the saved title is without them.
  const mention = useLabelMention({ title: draft.title, labelIds: draft.labelIds, onType: (title, labelIds) => edit({ title, labelIds }),
    onSync: (title) => setDraft(current => ({ ...current, title })) });
  const plainTitle = mention.strip(draft.title).trim();
  const textChanged = plainTitle !== base.title.trim() || draft.description !== (base.description ?? "");

  function write(next: Draft) {
    setSyncing(count => count + 1);
    const run = queue.current.then(async () => {
      const saved = await onSave({
        updatedAt: version.current ?? "", title: mention.strip(next.title).trim(), description: next.description, priority: next.priority,
        deadline: next.deadline ? localInstant(next.deadline) : null,
        dueDate: next.date ? localInstant(next.date, next.start) : null,
        dueDateEnd: next.date && next.end ? localInstant(next.date, next.end) : null,
        recurrence: next.recurrence,
        ...(labels && { labelIds: next.labelIds.filter(id => labels.some(label => label.id === id)) }),
      });
      if (saved && typeof saved === "object" && "updatedAt" in saved) version.current = (saved as TaskDto).updatedAt;
    }).finally(() => setSyncing(count => count - 1));
    queue.current = run.catch(() => undefined);
    return run;
  }
  async function save(after?: "above" | "below" | -1 | 1) {
    if (!plainTitle || pending) return false;
    setPending(true); setError(null);
    try {
      // New phrases in the title set the date, time and repeat and leave the title, as quick add.
      const phrases = titlePhrases(draft.title, smartDates, rejected, {
        dueDate: draft.date ? localInstant(draft.date, draft.start) : null, dueDateEnd: draft.date && draft.end ? localInstant(draft.date, draft.end) : null, recurrence: draft.recurrence,
      });
      const next = phrases ? { ...draft, title: phrases.title, date: dateInputValue(phrases.dueDate), start: timeInputValue(phrases.dueDate),
        end: timeInputValue(phrases.dueDateEnd, false), recurrence: phrases.recurrence } : draft;
      if (phrases) { setDraft(next); setRejected(savedPhrases(next.title, smartDates)); }
      await write(next);
      setDirty(false);
      if (after === "above" || after === "below") onInsert?.(after);
      else if (after) navigation?.go(after);
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error("Your changes could not be saved. Try again."));
      return false;
    } finally { setPending(false); }
  }
  /** Property picks save at once, quietly: the change shows straight away (the write is optimistic), and only a
   *  failure surfaces (its toast, plus the draft kept with Save to retry). Any text draft goes along. */
  const commit = (change: Partial<Draft>) => {
    const next = { ...draft, ...change };
    setDraft(next);
    if (!mention.strip(next.title).trim()) { setDirty(true); return; }
    setError(null);
    write(next).catch((reason: unknown) => {
      setDirty(true);
      setError(reason instanceof Error ? reason : new Error("Your changes could not be saved. Try again."));
    });
  };
  /** Another task in the sheet: a draft is saved first, never dropped. */
  const openOther = onOpen ? async (id: string) => { if (!dirty || await save()) onOpen(id); } : undefined;
  async function move(projectId: string | null, sectionId: string | null = null) {
    if (!onMove || projectId === task.projectId && sectionId === (task.sectionId ?? null)) return;
    setError(null);
    // The move changes the version, not the draft's fields: rebase so a later save is not refused.
    try { const moved = await onMove(projectId, sectionId); setBase(current => ({ ...current, ...moved })); if (!dirty) setDraft(draftOf(moved)); }
    catch (reason) { setError(reason instanceof Error ? reason : new Error("The task could not be moved. Try again.")); }
  }

  const ancestors = ancestorsOf(task, tree);
  const parent = ancestors.at(-1);
  const projectName = task.projectId ? projects?.find(project => project.id === task.projectId)?.name ?? "Project" : "Inbox";
  const collection = task.projectId ? `/projects/${encodeURIComponent(task.projectId)}` : "/inbox";
  const projectIcon = task.projectId ? <Hash /> : <Inbox />;
  // The phone: a bottom sheet (Todoist's) that a pull on its header closes (sheet-drag.ts); the properties
  // move into the title's card, Project and Date as rows and the rest as a row of chips.
  const phone = usePhone();
  const { ref: sheet, close: dismiss, handlers } = useSheetDrag<HTMLDivElement>(onClose, ".task-sheet-grab, .sheet-header");
  const close = () => { if (!pending) dismiss(); };
  // The phone edits the text as Todoist's Edit Task: × discards, ✓ saves, and both put the keyboard away.
  const editing = phone && writing;
  // Blur first: its handler sets `writing` from the text as it was, and this must win.
  const stopWriting = () => { (document.activeElement as HTMLElement | null)?.blur(); setWriting(false); };
  /** The bar's buttons keep the focus in the text, so its blur doesn't end the edit before the tap lands. */
  const keepFocus = (event: { preventDefault(): void }) => event.preventDefault();
  useEffect(() => { const element = sheet.current; if (element && !element.contains(document.activeElement)) element.focus({ preventScroll: true }); }, [sheet]);
  /** An unset property's trigger: a + beside its label (desktop); the phone's chip names it. */
  const empty = (icon: ReactNode, label: string) => phone ? <>{icon}<span>{label}</span></> : <Plus />;
  const emptyClass = phone ? "property-value property-empty" : "icon-button property-add";

  const project = <Property label="Project">
    {onMove
      ? <Dropdown label="Project" value={task.projectId ?? ""} className="property-value" chevron={false} data={{ "data-field": "project" }}
        options={[{ value: "", label: "Inbox", icon: <Inbox /> }, ...(projects ?? []).map(project => ({ value: project.id, label: project.name, icon: <Hash /> }))]}
        onChange={(value) => void move(value || null)} />
      : <span className="property-value">{projectIcon}<span>{projectName}</span></span>}
  </Property>;
  const date = <DateProperty draft={draft} commit={commit} empty={empty} emptyClass={emptyClass} onOpen={phone ? () => setDating(true) : undefined} />;
  const deadline = <Property label="Deadline" add={!draft.deadline}>
    <Popover label={draft.deadline ? `Deadline: ${deadlineLabel(localInstant(draft.deadline))}` : "Add deadline"} triggerClassName={draft.deadline ? "property-value" : emptyClass} data={{ "data-field": "deadline" }}
      trigger={draft.deadline ? <><Goal /><span>{deadlineLabel(localInstant(draft.deadline))}</span></> : empty(<Goal />, "Deadline")}>
      {close => <div className="property-panel">
        <Calendar selected={draft.deadline ? new Date(localInstant(draft.deadline)) : undefined} onSelect={(date) => { commit({ deadline: dayValue(date) }); close(); }} />
        {draft.deadline && <button type="button" className="text-action" onClick={() => { commit({ deadline: "" }); close(); }}>Clear deadline</button>}
      </div>}
    </Popover>
  </Property>;
  const priority = <Property label="Priority">
    <Dropdown label="Priority" value={draft.priority} options={priorityOptions} className="property-value" chevron={false} data={{ "data-field": "priority" }}
      triggerContent={<><Flag data-priority={draft.priority} /><span>{phone && draft.priority === 4 ? "Priority" : `P${draft.priority}`}</span></>} onChange={(priority) => commit({ priority })} />
  </Property>;
  const chosenLabels = labels?.filter(label => draft.labelIds.includes(label.id)) ?? [];
  const labelPicker = labels && <Property label="Labels" add={!chosenLabels.length}>
    <Popover label={chosenLabels.length ? `Labels: ${chosenLabels.map(label => label.name).join(", ")}` : "Add labels"}
      triggerClassName={chosenLabels.length ? "property-value" : emptyClass} data={{ "data-field": "labels" }}
      trigger={chosenLabels.length ? <span className="label-chips">{chosenLabels.map(label => <span key={label.id} className="label-chip"><Tag />{label.name}</span>)}</span> : empty(<Tag />, "Labels")}>
      {() => <fieldset className="label-choices property-panel"><legend>Labels</legend>
        {labels.length > 0 && <div className="label-options">{labels.map(label => <label key={label.id} className="label-option">
          <input type="checkbox" checked={draft.labelIds.includes(label.id)} onChange={(event) => commit({ labelIds: event.target.checked ? [...draft.labelIds, label.id] : draft.labelIds.filter(id => id !== label.id) })} />{label.name}
        </label>)}</div>}
        {!labels.length && <p className="state">Create labels in <Link to="/labels" onClick={onClose}>Labels</Link>.</p>}
      </fieldset>}
    </Popover>
  </Property>;
  const goalPicker = goals && <Property label="Goals" add={!goals.linked.some(id => goals.goals.some(goal => goal.id === id))}>
    <GoalPicker slots={goals} variant={phone ? "chip" : "property"} data={{ "data-field": "goals" }} />
    {!phone && <GoalSuggestion slots={goals} />}
  </Property>;
  const milestoneToggle = milestone && <Property label="Milestone"><MilestoneToggle slots={milestone} /></Property>;
  const energyToggle = energy && <Property label="Energy"><EnergyToggle slots={energy} /></Property>;
  const moveChip = onMove && moveTo && <button type="button" className="property-value property-empty" data-field="move" onClick={() => setMoving(true)}><FolderInput /><span>Move to</span></button>;
  // The phone: both are chips in the row with the rest; a tap opens the same switch and toggle.
  const energyChoice = energy?.value ? energyChoices.find(choice => choice.value === energy.value) : undefined;
  const milestoneChip = milestone && <Property label="Milestone">
    <Popover label={milestone.milestone ? "Milestone" : "Make a milestone"} triggerClassName={milestone.milestone ? "property-value" : emptyClass} data={{ "data-field": "milestone-chip" }}
      trigger={milestone.milestone ? <><Milestone /><span>Milestone</span></> : empty(<Milestone />, "Milestone")}>
      {() => <div className="property-panel"><MilestoneToggle slots={milestone} /></div>}
    </Popover>
  </Property>;
  // A menu like Priority's; picking the current rating again clears it (energy-screens.tsx).
  const energyChip = energy && <Property label="Energy">
    <Dropdown label="Energy" value={energy.value ?? ""} className={energyChoice ? "property-value" : emptyClass} chevron={false} data={{ "data-field": "energy-chip" }}
      options={energyChoices.map(({ value, label, Icon }) => ({ value, label, icon: <Icon data-energy={value} /> }))}
      triggerContent={energyChoice ? <><energyChoice.Icon data-energy={energyChoice.value} /><span>{energyChoice.label}</span></> : empty(<Zap />, "Energy")}
      onChange={(value) => { if (value) energy.rate(value); }} />
  </Property>;

  return <div className="dialog-backdrop task-sheet-backdrop" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="task-editor-title" className="dialog task-editor task-sheet" tabIndex={-1} ref={sheet} {...handlers} data-writing={editing || undefined}
      // On the dialog, so Escape closes it with focus anywhere in it (popovers and the quick add stop their own).
      // Unsaved edits ask first (the confirm is portaled, so its own Escape is not the sheet's).
      onKeyDown={(event) => { if (event.key === "Escape" && event.currentTarget.contains(event.target as Node)) { if (dirty) setDiscarding(true); else close(); } }} data-region="task-sheet">
      <DiscardDialog open={discarding} onKeep={() => setDiscarding(false)} onDiscard={() => { setDiscarding(false); load(task); close(); }} />
      <div className="task-sheet-grab" aria-hidden="true" />
      {/* Not a <form>: the sub-task quick add is one, and a nested form's submit never reaches React (WebKit). */}
      <div ref={releaseFocus} className="sheet-form">
        <header className="sheet-header">
          {editing && <div className="sheet-edit-bar">
            <button type="button" className="sheet-round" aria-label="Discard changes" onMouseDown={keepFocus} onClick={() => { load(task); stopWriting(); }}><X /></button>
            <span className="sheet-edit-title">Edit Task</span>
            <button type="button" className="sheet-round sheet-confirm" aria-label="Save" data-ready={textChanged || undefined} disabled={!plainTitle} onMouseDown={keepFocus}
              onClick={() => void save().then(saved => { if (saved) stopWriting(); })}><Check /></button>
          </div>}
          <nav className="sheet-crumbs" aria-label="Task location">
            {routed ? <Link to={collection} onClick={onClose}>{projectIcon}<span>{projectName}</span></Link> : <span>{projectIcon}<span>{projectName}</span></span>}
            {ancestors.map(parent => <Fragment key={parent.id}><span aria-hidden="true">/</span>
              {openOther ? <button type="button" onClick={() => void openOther(parent.id)}>{parent.title}</button> : <span>{parent.title}</span>}
            </Fragment>)}
          </nav>
          <h2 id="task-editor-title" className="sr-only">{base.title}</h2>
          <div className="sheet-tools">
            {navigation && <>
              <button type="button" className="icon-button" data-navigate="-1" aria-label="Previous task" title="Previous task" disabled={pending || !navigation.previous || !plainTitle} onClick={() => void save(-1)}><ChevronUp /></button>
              <button type="button" className="icon-button" data-navigate="1" aria-label="Next task" title="Next task" disabled={pending || !navigation.next || !plainTitle} onClick={() => void save(1)}><ChevronDown /></button>
            </>}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label="More actions" title="More actions" data-sheet-action="more" />}><Ellipsis /></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="ui min-w-52">
                {routed && <DropdownMenuItem render={<Link to={taskPath(base.id)} onClick={onClose} />}><SquareArrowOutUpRight />Open task page</DropdownMenuItem>}
                {shareUrl && <DropdownMenuItem onClick={() => copyText(shareUrl).then(() => setCopied(true), (reason: Error) => setError(reason))}><Link2 />Copy link</DropdownMenuItem>}
                {/* Unschedule saves through the draft (same version check); the task keeps its day. */}
                {draft.date && draft.start && <DropdownMenuItem disabled={!plainTitle} onClick={() => commit({ start: "", end: "" })}><CalendarMinus />Unschedule</DropdownMenuItem>}
                {onInsert && <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={!plainTitle} onClick={() => void save("above")}><ArrowUp />Save and add task above</DropdownMenuItem>
                  <DropdownMenuItem disabled={!plainTitle} onClick={() => void save("below")}><ArrowDown />Save and add task below</DropdownMenuItem>
                </>}
                {onRemove && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onClick={onRemove}><Trash2 />Delete task</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
            <button type="button" className="icon-button sheet-close" aria-label="Close" title="Close" disabled={pending} onClick={close}><X /></button>
          </div>
        </header>
        {/* Keyboard targets (Save and add) without a visible duplicate; the … menu offers them to pointers. */}
        {onInsert && <div hidden>
          <button type="button" data-insert="above" disabled={pending || !plainTitle} onClick={() => void save("above")}>Save and add above</button>
          <button type="button" data-insert="below" disabled={pending || !plainTitle} onClick={() => void save("below")}>Save and add below</button>
        </div>}
        {/* A toasted failure (toasts.ts) is not repeated here; a conflict still offers the draft choice. */}
        {((error && (changed || !toasted(error))) || copied) && <div className="sheet-notice">
          {error && (changed || !toasted(error)) && <p role={toasted(error) ? "status" : "alert"} className="form-error">{toasted(error) ? "Your draft is kept." : error.message}{changed && (task.updatedAt === base.updatedAt ? " Loading current details…" : <>
            {" "}<button type="button" className="text-action" onClick={() => load(task)}>Load current details</button>
            {" "}<button type="button" className="text-action" onClick={() => { setBase(task); setError(null); }}>Keep my changes</button>
          </>)}</p>}
          {copied && <p role="status">Task link copied.</p>}
        </div>}
        <fieldset className="sheet-body" disabled={pending}>
          <div className="sheet-main">
            {parent && <ParentChip parent={parent} tree={tree} onOpen={openOther} />}
            <div className="sheet-card">
            <div className="sheet-title-row">
              <Circle task={task} onComplete={onComplete} />
              {/* Title and description edit in one bordered box (focused or changed), like ⌘E's quick add. */}
              <div className="sheet-text" data-editing={writing || undefined} onFocus={() => setWriting(true)}
                onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setWriting(textChanged); }}>
                <div className="sheet-title-field">
                  <TitleHighlights className="sheet-title sheet-title-backdrop" title={draft.title} matches={live.matches} labels={mention.tokens}
                    onReject={(match) => setRejected(current => rejectPhrase(current, match.text))} />
                  <AutoGrow className="sheet-title" aria-label="Task name" value={draft.title} enterKeyHint="done" {...mention.props}
                    onSelect={(event) => mention.track(event.currentTarget)}
                    onEnter={() => void save()} onChange={(title) => mention.type(title.replace(/\n/g, " "))} />
                  {mention.menu}
                </div>
                <label className="sheet-description"><TextAlignStart aria-hidden="true" />
                  <AutoGrow aria-label="Description" placeholder="Description" value={draft.description} onChange={(description) => edit({ description })} />
                </label>
              </div>
            </div>
            <div className="sheet-actions" hidden={!dirty && !writing}>
              <button type="button" className={phone ? "button outline" : "button outline small"} onClick={() => { load(task); setWriting(false); }}>Cancel</button>
              <button type="button" className={phone ? "button" : "button small"} data-save disabled={!plainTitle} onClick={() => void save()}>Save</button>
            </div>
            {phone && <>
              <div className="sheet-rows">{project}{date}</div>
              <div className="sheet-chips" data-scroll-row>{priority}{deadline}{labelPicker}{goalPicker}{milestoneChip}{energyChip}{moveChip}</div>
            </>}
            </div>
            {phone && goals && <GoalSuggestion slots={goals} />}
            <Subtasks task={task} tree={tree} onComplete={onComplete} onOpen={openOther} onAdd={ancestors.length < MAX_SUBTASK_DEPTH ? onAddSubtask : undefined} />
            <PendingAttachments items={pendingUnder} className="py-1" />
            {milestone?.milestone && <DoneCriteria slots={milestone} />}
            {comments && <Comments task={task} slots={comments} />}
          </div>
          {!phone && <aside className="sheet-side" aria-label="Task properties" data-dimmed={writing || undefined}>
            {project}{date}{deadline}{priority}{labelPicker}{goalPicker}{milestoneToggle}{energyToggle}
          </aside>}
        </fieldset>
      </div>
    </div>
    {dating && <DateSheet value={draft} label={dateLabel(draft)} onChange={commit} onClose={() => setDating(false)} />}
    {moving && moveTo && <MoveSheet at={{ projectId: task.projectId, sectionId: task.sectionId ?? null }} projects={projects ?? []} slots={moveTo}
      onPick={(projectId, sectionId) => void move(projectId, sectionId)} onClose={() => setMoving(false)} />}
  </div>;
}

/** A textarea that grows with its text; Enter calls `onEnter` when given (the title). */
function AutoGrow({ value, onChange, onEnter, onKeyDown, className, ...rest }: { value: string; onChange(value: string): void; onEnter?: () => void; "aria-label": string } & Omit<ComponentProps<"textarea">, "value" | "onChange">) {
  const grow = useCallback((element: HTMLTextAreaElement | null) => { if (element) { element.style.height = "auto"; element.style.height = `${element.scrollHeight}px`; } }, []);
  return <textarea ref={grow} rows={1} className={className} value={value} {...rest}
    onInput={(event) => grow(event.currentTarget)} onChange={(event) => onChange(event.target.value)}
    onKeyDown={(event) => {
      onKeyDown?.(event);
      if (onEnter && !event.defaultPrevented && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); onEnter(); }
    }} />;
}

/** A sub-task's parent above its title: status, title and the parent's sub-task count; opens the parent. */
function ParentChip({ parent, tree, onOpen }: { parent: TaskDto; tree: readonly TaskDto[] | null; onOpen?: (id: string) => void }) {
  const total = subtasksOf(parent.id, tree).total;
  return <button type="button" className="sheet-parent" disabled={!onOpen} aria-label={`Parent task: ${parent.title}, ${total} sub-tasks`} onClick={() => onOpen?.(parent.id)}>
    {parent.status === "done" ? <CircleCheck /> : <CircleIcon />}<span className="sheet-parent-title">{parent.title}</span>
    <span className="sheet-parent-count"><GitBranch />{total}<ChevronRight /></span>
  </button>;
}

function Circle({ task, onComplete }: { task: TaskDto; onComplete?: (task: TaskDto) => void }) {
  return onComplete
    ? <button type="button" role="checkbox" aria-checked={task.status === "done"} aria-label={`Complete ${task.title}`} className="checkbox" data-priority={task.priority} onClick={() => onComplete(task)} />
    : <span className="checkbox" data-priority={task.priority} aria-checked={task.status === "done"} aria-hidden="true" />;
}

function Property({ label, add, children }: { label: string; add?: boolean; children: ReactNode }) {
  return <div className={add ? "property empty" : "property"}><span className="property-label">{label}</span>{children}</div>;
}

const dateLabel = (draft: DateFields) => draft.date ? shortDateLabel({ dueDate: localInstant(draft.date, draft.start), dueDateEnd: draft.end ? localInstant(draft.date, draft.end) : null }) : "";

/** Picks save at once (`commit`); typed times save when the field is left. The phone opens the Date drawer (`onOpen`). */
function DateProperty({ draft, commit, empty, emptyClass, onOpen }: {
  draft: Draft; commit(change: Partial<Draft>): void; empty(icon: ReactNode, label: string): ReactNode; emptyClass: string; onOpen?: () => void;
}) {
  const choice = repeatChoice(draft.recurrence);
  const label = dateLabel(draft);
  const trigger = draft.date ? <><CalendarDays /><span>{label}</span>{draft.recurrence && <Repeat aria-label={repeatLabel(draft.recurrence)} />}</> : empty(<CalendarDays />, "Date");
  if (onOpen) return <Property label="Date" add={!draft.date}>
    <button type="button" aria-label={draft.date ? `Date: ${label}` : "Add date"} className={draft.date ? "property-value date" : emptyClass} data-field="date" onClick={onOpen}>{trigger}</button>
  </Property>;
  return <Property label="Date" add={!draft.date}>
    <Popover label={draft.date ? `Date: ${label}` : "Add date"} triggerClassName={draft.date ? "property-value date" : emptyClass} data={{ "data-field": "date" }}
      trigger={trigger}>
      {close => <div className="property-panel">
        <Calendar selected={draft.date ? new Date(localInstant(draft.date)) : undefined} onSelect={(date) => commit({ date: dayValue(date) })} />
        {/* Shown once a date is set; leaving both empty keeps the task all-day. */}
        {draft.date && <div className="time-range">
          <input type="time" aria-label="Start time" key={`start-${draft.start}`} defaultValue={draft.start} onBlur={(event) => { if (event.target.value !== draft.start) commit({ start: event.target.value }); }} />
          <span>to</span>
          <input type="time" aria-label="End time" key={`end-${draft.end}`} defaultValue={draft.end} onBlur={(event) => { if (event.target.value !== draft.end) commit({ end: event.target.value }); }} />
        </div>}
        <div className="field">Repeat<Dropdown label="Repeat" value={choice} options={choice === "custom" && draft.recurrence ? [...repeatOptions, { value: "custom", label: repeatLabel(draft.recurrence) }] : repeatOptions} data={{ "data-field": "repeat" }}
          onChange={(value) => { if (value !== "custom") commit({ recurrence: value === "none" ? null : repeatPresets[value] }); }} /></div>
        {draft.date && <button type="button" className="text-action" onClick={() => { commit({ date: "", start: "", end: "" }); close(); }}>Clear date</button>}
      </div>}
    </Popover>
  </Property>;
}

/** A pie of done/total in a ring (the Sub-tasks header). */
function Progress({ done, total }: { done: number; total: number }) {
  const share = total ? done / total : 0;
  return <svg className="progress-ring" viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.25" />
    <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="6" pathLength="100" strokeDasharray={`${share * 100} 100`} transform="rotate(-90 8 8)" />
  </svg>;
}

/** The sheet's collapsible section header (Sub-tasks, Done criteria, Comments): chevron left, bold title, then extras. */
function SectionHeader({ title, open, onToggle, children }: { title: ReactNode; open: boolean; onToggle(): void; children?: ReactNode }) {
  return <div className="sheet-section-header">
    <button type="button" className="section-toggle" aria-expanded={open} onClick={onToggle}>
      <ChevronDown className={open ? "" : "closed"} />{title}
    </button>
    {children}
  </div>;
}

function Subtasks({ task, tree, onComplete, onOpen, onAdd }: {
  task: TaskDto; tree: readonly TaskDto[] | null; onComplete?: (task: TaskDto) => void; onOpen?: (id: string) => void; onAdd?: (task: NewTask) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(true);
  const [hideDone, setHideDone] = useState(false);
  const [adding, setAdding] = useState(false);
  const direct = subtasksOf(task.id, tree);
  const drafted = (usePendingChanges().under.get(task.id) ?? []).filter(item => item.op === "subtask");
  if (!direct.total && !onAdd && !drafted.length) return null;
  const rows = subtaskRows(task.id, tree, hideDone);
  // Completed direct sub-tasks (with their own children) go below "Add sub-task".
  const split = rows.findIndex(row => row.depth === 0 && row.task.status === "done");
  const before = split < 0 ? rows : rows.slice(0, split), after = split < 0 ? [] : rows.slice(split);
  const row = ({ task: child, depth }: { task: TaskDto; depth: number }) => {
    const nested = subtasksOf(child.id, tree);
    return <div key={child.id} className="sheet-subtask" data-done={child.status === "done" || undefined} style={depth ? { "--depth": depth } as CSSProperties : undefined}>
      <Circle task={child} onComplete={onComplete} />
      {onOpen ? <button type="button" className="sheet-subtask-title" onClick={() => onOpen(child.id)}>{child.title}</button> : <span className="sheet-subtask-title">{child.title}</span>}
      {child.dueDate && <span className="pill due">{shortDateLabel(child)}</span>}
      {nested.total > 0 && <span className="pill" aria-label={`${nested.done.length} of ${nested.total} sub-tasks done`}><GitBranch />{nested.done.length}/{nested.total}</span>}
    </div>;
  };
  return <section className="sheet-section" aria-label="Sub-tasks">
    <SectionHeader title="Sub-tasks" open={open} onToggle={() => setOpen(value => !value)}>
      {direct.total > 0 && <span className="subtask-progress" aria-label={`${direct.done.length} of ${direct.total} done`}><Progress done={direct.done.length} total={direct.total} />{direct.done.length}/{direct.total}</span>}
      {direct.done.length > 0 && <button type="button" className="hide-completed" aria-pressed={hideDone} onClick={() => setHideDone(value => !value)}>{hideDone ? "Show completed" : "Hide completed"}</button>}
    </SectionHeader>
    {open && <div className="sheet-subtasks">
      {before.map(row)}
      {drafted.map(item => <div key={item.id} className={`sheet-subtask ${pendingFrame}`} data-pending-task={item.id}>
        <CoachMark />
        <span className="sheet-subtask-title text-muted-foreground"><span className="sr-only">Coach draft, new sub-task: </span>{item.title}</span>
      </div>)}
      {onAdd && (adding ? <Composer startOpen parentId={task.id} projectId={task.projectId} sectionId={task.sectionId} dueDate={() => null} onCancel={() => setAdding(false)} onCreate={onAdd} />
        : <button type="button" className="sheet-add" onClick={() => setAdding(true)}><Plus />Add sub-task</button>)}
      {after.map(row)}
    </div>}
  </section>;
}

/** One done criterion, like a sub-task row: tick it, edit its text in place (saved on Enter or leaving it), move it, remove it. */
function CriterionRow({ item, index, count, onChange, onMove, onRemove }: {
  item: CriterionDto; index: number; count: number; onChange(item: CriterionDto): void; onMove(by: -1 | 1): void; onRemove(): void;
}) {
  const [text, setText] = useState(item.text);
  const commit = () => { const trimmed = text.trim(); if (!trimmed) setText(item.text); else if (trimmed !== item.text) onChange({ ...item, text: trimmed }); };
  return <div data-slot="criterion" data-done={item.done || undefined} className="group/row flex min-h-row items-center gap-2 border-b border-border-subtle">
    <Checkbox aria-label={`Done: ${item.text}`} checked={item.done} onCheckedChange={(done) => onChange({ ...item, done })} />
    <Input data-slot="criterion-text" aria-label={`Criterion ${index + 1}`} value={text} maxLength={500} onChange={(event) => setText(event.target.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }}
      className={cn("-ml-1 flex-1 border-transparent px-1 hover:!border-transparent focus:!border-border-strong", item.done && "text-muted-foreground line-through")} />
    <span className="flex shrink-0 opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100">
      <Button variant="ghost" size="icon-sm" aria-label={`Move ${item.text} up`} title="Move up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp /></Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Move ${item.text} down`} title="Move down" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown /></Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${item.text}`} title="Remove" onClick={onRemove}><X /></Button>
    </span>
  </div>;
}

/** Goals ticket 06: a milestone's ordered done criteria, collapsible like Sub-tasks; reached once all are ticked. */
function DoneCriteria({ slots }: { slots: MilestoneSlots }) {
  const [open, setOpen] = useState(true);
  const [adding, setAdding] = useState("");
  const { milestone } = slots;
  if (!milestone) return null;
  const { criteria } = milestone;
  const done = criteria.filter(item => item.done).length;
  const save = (next: CriterionDto[]) => slots.onChange({ ...milestone, criteria: next });
  const add = () => { if (!adding.trim()) return; save([...criteria, { text: adding.trim(), done: false }]); setAdding(""); };
  return <section className="sheet-section" aria-label="Done criteria">
    <SectionHeader title="Done criteria" open={open} onToggle={() => setOpen(value => !value)}>
      {criteria.length > 0 && <span className="subtask-progress" aria-label={`${done} of ${criteria.length} ticked`}><Progress done={done} total={criteria.length} />{done}/{criteria.length}</span>}
    </SectionHeader>
    {open && <div className="sheet-subtasks">
      {criteria.map((item, index) => <CriterionRow key={`${index}:${item.text}`} item={item} index={index} count={criteria.length}
        onChange={(changed) => save(criteria.map((other, at) => at === index ? changed : other))}
        onMove={(by) => save(moveCriterion(criteria, index, by))}
        onRemove={() => save(criteria.filter((_, at) => at !== index))} />)}
      {criteria.length < 50 && <label className="sheet-add criterion-add"><Plus />
        <Input aria-label="New done criterion" placeholder={criteria.length ? "Add done criterion" : "Add a done criterion: what must be true to reach this milestone?"} value={adding} maxLength={500}
          className="-ml-1 flex-1 border-transparent px-1 hover:!border-transparent focus:!border-border-strong"
          onChange={(event) => setAdding(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); add(); } }} />
      </label>}
    </div>}
  </section>;
}

const commentTime = (value: string) => {
  const date = new Date(value);
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(date.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) }).format(date);
  return `${day} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};
/** Comment text with web links and Markdown links (`[text](url)`, as Todoist writes them) clickable. */
export function linkify(text: string): ReactNode[] {
  const pattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"]+)/g;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(last, match.index));
    const href = match[2] ?? match[3]!;
    parts.push(<a key={match.index} href={href} target="_blank" rel="noreferrer noopener">{match[1] ?? href}</a>);
    last = match.index + match[0].length;
  }
  parts.push(text.slice(last));
  return parts.filter(part => part !== "");
}
function Avatar({ author }: { author: { name: string; image: string | null } }) {
  return author.image ? <img className="avatar sheet-avatar" src={author.image} alt="" referrerPolicy="no-referrer" />
    : <span className="avatar sheet-avatar" aria-hidden="true">{author.name.slice(0, 1).toUpperCase() || "?"}</span>;
}

/** An image attachment's preview: its bytes as a blob URL, freed on unmount. */
function AttachmentImage({ attachment, bytes }: { attachment: AttachmentDto; bytes: FileSlots["bytes"] }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true, made: string | undefined;
    bytes(attachment.id).then(data => {
      if (!live) return;
      made = URL.createObjectURL(new Blob([data], { type: attachment.mediaType }));
      setUrl(made);
    }, () => { if (live) setFailed(true); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [attachment.id, attachment.mediaType, bytes]);
  if (failed) return <span className="comment-file"><Paperclip />{attachment.name}</span>;
  return url ? <img className="comment-image" src={url} alt={attachment.name} /> : <span className="comment-image loading" aria-label={`Loading ${attachment.name}`} />;
}

function AttachmentBody({ attachment, files }: { attachment: AttachmentDto; files: FileSlots }) {
  const image = attachment.mediaType.startsWith("image/");
  const content = image ? <AttachmentImage attachment={attachment} bytes={files.bytes} />
    : <span className="comment-file"><Paperclip />{attachment.name}<span className="muted-count">{Math.max(1, Math.ceil(attachment.byteSize / 1024))} KB</span></span>;
  return files.href ? <a className="comment-attachment" href={files.href(attachment.id)} download={attachment.name}>{content}</a>
    : <button type="button" className="comment-attachment" aria-label={`Save ${attachment.name}`} onClick={() => files.save?.(attachment)}>{content}</button>;
}

function Comments({ task, slots }: { task: TaskDto; slots: CommentSlots }) {
  const [open, setOpen] = useState(true);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const files = slots.files;
  // Comments and files in one thread, oldest first, as Todoist shows a file comment.
  type Entry = { at: string; comment: CommentDto; attachment?: undefined } | { at: string; comment?: undefined; attachment: AttachmentDto };
  const thread: Entry[] = [
    ...(slots.state.data ?? []).map(comment => ({ at: comment.createdAt, comment })),
    ...(files?.state.data ?? []).map(attachment => ({ at: attachment.createdAt ?? "", attachment })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const count = slots.state.data ? thread.length : task.commentCount ?? 0;
  async function add() {
    if (!body.trim() || busy) return;
    setBusy(true);
    try { await slots.add(body.trim()); setBody(""); } catch { /* shown through slots.error; the text is kept */ } finally { setBusy(false); }
  }
  async function attach(picked: File[]) {
    if (!files || !picked.length || uploading) return;
    setUploading(true); setFileError(null);
    try { await files.attach(picked); } catch (reason) { setFileError(reason instanceof Error ? reason.message : "The files could not be attached. Try again."); } finally { setUploading(false); }
  }
  return <section className="sheet-section" aria-label="Comments">
    <SectionHeader title={<>Comments{count > 0 && <span className="muted-count">{count}</span>}</>} open={open} onToggle={() => setOpen(value => !value)} />
    {open && <>
      {slots.state.status === "pending" && <LinesSkeleton rows={2} label="Loading comments" />}
      {slots.state.status === "error" && <p className="state"><span role="alert">{slots.state.error?.message ?? "Comments could not be loaded."}</span> <button type="button" className="text-action" onClick={slots.onRetry}>Try again</button></p>}
      {thread.length > 0 && <ul className="comment-list">{thread.map(item => item.comment ? <li key={item.comment.id} className="comment">
        <Avatar author={item.comment.author} />
        <div className="comment-content">
          <p className="comment-head"><strong>{item.comment.author.name}</strong><time dateTime={item.comment.createdAt}>{commentTime(item.comment.createdAt)}</time>
            <button type="button" className="icon-button row-delete" aria-label="Delete comment" onClick={() => slots.remove(item.comment)}><X /></button></p>
          <p className="comment-body">{linkify(item.comment.body)}</p>
        </div>
      </li> : files && <li key={item.attachment.id} className="comment">
        <Avatar author={slots.author} />
        <div className="comment-content">
          <p className="comment-head"><strong>{slots.author.name}</strong>{item.at && <time dateTime={item.at}>{commentTime(item.at)}</time>}
            <button type="button" className="icon-button row-delete" aria-label={`Delete ${item.attachment.name}`} onClick={() => files.remove(item.attachment)}><X /></button></p>
          <AttachmentBody attachment={item.attachment} files={files} />
        </div>
      </li>)}</ul>}
      {slots.error && <p role="alert" className="form-error">{slots.error}</p>}
      {fileError && <p role="alert" className="form-error">{fileError}</p>}
      {uploading && <p role="status" className="state">Attaching…</p>}
      <div className="comment-composer" onPaste={(event) => { const pasted = Array.from(event.clipboardData.files); if (pasted.length && files) { event.preventDefault(); void attach(pasted); } }}>
        <Avatar author={slots.author} />
        <div className="comment-field" data-filled={body.trim() ? "" : undefined}>
          <AutoGrow aria-label="Comment" placeholder="Comment" value={body} onChange={setBody} onEnter={() => void add()} />
          {/* Shown while the field is focused or holds text; pointerdown keeps the keyboard open so the tap lands. */}
          <button type="button" className="icon-button comment-send" aria-label="Send comment" title="Send (Enter)" disabled={!body.trim() || busy}
            onPointerDown={(event) => event.preventDefault()} onClick={() => void add()}><ArrowUp /></button>
          {/* A label keeps the picker a direct user gesture in WKWebView. */}
          {files && <label className="icon-button comment-attach" aria-label="Attach files" title="Attach files" aria-disabled={uploading || undefined}><Paperclip />
            <input className="file-input" type="file" multiple disabled={uploading} onChange={(event) => { const picked = Array.from(event.target.files ?? []); event.target.value = ""; void attach(picked); }} />
          </label>}
        </div>
      </div>
    </>}
  </section>;
}
