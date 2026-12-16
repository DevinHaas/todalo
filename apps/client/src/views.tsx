import { createContext, memo, useContext, useEffect, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { CalendarDays, ChevronDown, ChevronRight, Ellipsis, Flag, FlagTriangleRight, GitBranch, Goal, Hash, Inbox, MessageSquare, Pencil, Plus, Repeat, Tag, X } from "lucide-react";
import {
  dateInputValue, deadlineLabel, dueLabel, isDueToday, isOverdue, localInstant, repeatChoice, repeatLabel, repeatPresets, shortDateLabel, timeInputValue,
  todayHeading, todaySections, treeDepths, type RecurrenceDto, type RepeatChoice, type TaskDetails, type TaskDto, type TodayDto,
} from "./tasks";
import { AccountTransportError } from "./errors";
import { releaseFocus } from "./software-keyboard";
import { eventDayKey, type CalendarEventDto } from "./calendar";
import { EventRow } from "./calendar-views";
import type { DraftItemDto } from "./coach";
import { dayKey } from "./schedule";
import { goalColorValue } from "./goals";
import { Button, cn } from "./ui";
import { copyText, taskPath } from "./links";
import { Dropdown, type Option } from "./popover";
import { ComposerChoices } from "./composer";
import { MilestoneTasks, TaskGoals, subtasksOf, treeIndex, useTaskTree, type TaskGoal } from "./task-tree";
import { GoalIcon } from "./goal-views";
import { CoachMark, PendingAttachments, PendingChip, PendingConflict, PendingDecide, PendingNewTasks, PendingSubtaskRows, changesDate, landsOn, pendingDecideEnd, pendingRowClass, usePendingChanges } from "./pending-changes";
import { CalendarSkeleton, TaskDetailSkeleton, TaskListSkeleton } from "./skeletons";
import { TodayEmpty } from "./today-empty";

// Pure screen views: no runtime/transport imports, so they render in tests.
export type ReadState<T> = { status: "pending" | "error" | "success"; data?: T; error: Error | null };

export function Failure({ error, onRetry }: { error: Error | null; onRetry: () => void }) {
  return <div className="state"><p role="alert">{error?.message ?? "Your tasks could not be loaded. Try again."}</p><button type="button" className="text-action" onClick={onRetry}>Try again</button></div>;
}

/** Row writes; without them a row keeps the inert legacy checkbox. */
export interface RowActions { complete(task: TaskDto): void; remove(task: TaskDto): void }

/** Ticket 15: one row's place in a selection (bulk-views `Selection`). */
export interface RowSelection { selected: boolean; toggle(): void }
/** Ticket 15 slots: the header's Select button, the selection toolbar, and each row's checkbox. */
export interface SelectionSlots { toolbar: ReactNode; row(task: TaskDto): RowSelection | undefined }

/**
 * Legacy collapsedIds: parents whose sub-tasks are hidden (Shift+E, toggle
 * nested). Page state, cleared on navigation (keyboard-screens.tsx).
 */
let collapsed: ReadonlySet<string> = new Set();
const collapseListeners = new Set<() => void>();
export const collapsedTasks = {
  get: () => collapsed,
  subscribe(listener: () => void) { collapseListeners.add(listener); return () => { collapseListeners.delete(listener); }; },
  // Clearing an empty set (every navigation does) would re-render every row for nothing.
  set(next: ReadonlySet<string>) { if (next === collapsed || (!next.size && !collapsed.size)) return; collapsed = next; collapseListeners.forEach(listener => listener()); },
  toggle(id: string) { const next = new Set(collapsed); if (!next.delete(id)) next.add(id); collapsedTasks.set(next); },
};

/**
 * The edit dialog over the list (legacy TaskKeyboardProvider, shell.tsx): a
 * title tap opens it without leaving the page, and `slot` places Save and
 * add's composer above or below its row. Without it a title is a plain link.
 */
export interface TaskDialog {
  open(id: string): void;
  slot(id: string, edge: "above" | "below"): ReactNode;
  /** ⌘E: edit the task in place with the quick add editor; `editor` is that editor while it is open (else null). */
  edit?(id: string): void;
  editor?(task: TaskDto): ReactNode;
}
export const TaskDialogs = createContext<TaskDialog | null>(null);

export { TaskTree, subtasksOf } from "./task-tree";

/** A list's rows with their indent (`depth`) and whether their sub-tasks are rows of the same list (`nested`). */
export function listTree(tasks: readonly TaskDto[]) {
  const depths = treeDepths(tasks);
  const parents = new Set(tasks.map(task => task.parentId));
  return (task: TaskDto) => ({ depth: depths.get(task.id) ?? 0, nested: parents.has(task.id) });
}

/** Hidden while any ancestor is collapsed (Shift+E, the row chevron). */
function hiddenBy(task: TaskDto, tasks: readonly TaskDto[] | null, closed: ReadonlySet<string>) {
  if (!task.parentId || !closed.size) return false;
  const { byId } = treeIndex(tasks);
  for (let parent: string | null = task.parentId, guard = 0; parent && guard < 10; parent = byId.get(parent)?.parentId ?? null, guard++) if (closed.has(parent)) return true;
  return false;
}

const none: readonly never[] = [];

type TaskRowProps = Parameters<typeof TaskRowWrapper>[0];
/**
 * Memoised on its inputs (`now` to the minute, since lists pass a new Date each render): with
 * the tree store (task-tree.ts) a change elsewhere in the list re-renders only rows it touches.
 */
export const TaskRow = memo(TaskRowWrapper, (a: TaskRowProps, b: TaskRowProps) => a.task === b.task && Math.floor(a.now.getTime() / 60_000) === Math.floor(b.now.getTime() / 60_000)
  && a.projectName === b.projectName && a.actions === b.actions && a.selection === b.selection && a.depth === b.depth && a.nested === b.nested && a.inToday === b.inToday && a.tools === b.tools);

function TaskRowWrapper({ task, now, projectName, actions, selection, depth = 0, nested = false, inToday = false, tools }: {
  task: TaskDto; now: Date; projectName?: string; actions?: RowActions; selection?: RowSelection;
  /** Hover tools before the delete button (the project page's edit, date, comment and menu). */
  tools?: ReactNode;
  /** Indent level in its list (listTree). */
  depth?: number;
  /** Its sub-tasks are rows of the same list: the chevron collapses them instead of expanding them inline. */
  nested?: boolean;
  /** On the Today page an all-day today date is implied and not shown. */
  inToday?: boolean;
}) {
  const milestone = useContext(MilestoneTasks).has(task.id);
  // Ticket 14c: a goal task's circle is in its goal's colour, with the goal's icon in the meta line.
  const goal = useContext(TaskGoals)(task);
  const closed = useSyncExternalStore(collapsedTasks.subscribe, collapsedTasks.get, collapsedTasks.get);
  const [expanded, setExpanded] = useState(false);
  // Only this row's slice of the tree: hidden, sub-task counts, and the open children while shown inline.
  const tree = useTaskTree(tasks => {
    const sub = subtasksOf(task.id, tasks);
    return `${hiddenBy(task, tasks, closed)}|${sub.done.length}|${sub.total}|${expanded && !nested ? sub.open.map(child => child.id).join(",") : ""}`;
  });
  const hidden = hiddenBy(task, tree, closed);
  const dialog = useContext(TaskDialogs);
  const { labels } = useContext(ComposerChoices);
  const subtasks = subtasksOf(task.id, tree);
  // Ticket 29: a Coach draft's pending change to this task, and what it would add under it.
  const pending = usePendingChanges();
  const change = pending.byTask.get(task.id);
  const under = pending.under.get(task.id) ?? none;
  const showing = nested ? !closed.has(task.id) : expanded;
  const labelNames = task.labelIds.map(id => labels?.find(label => label.id === id)?.name).filter(Boolean);
  const labelText = labelNames.length === task.labelIds.length ? labelNames.join(", ") : `${task.labelIds.length} label${task.labelIds.length > 1 ? "s" : ""}`;
  const editor = dialog?.editor?.(task);
  if (editor && !hidden) return <>{editor}</>;
  // The row itself is memoised on these values: a change elsewhere in the list leaves it alone.
  return <>{dialog?.slot(task.id, "above")}
    <TaskRowBody task={task} minute={Math.floor(now.getTime() / 60_000)} projectName={projectName} actions={actions} selected={selection?.selected} onSelect={selection?.toggle}
      depth={depth} nested={nested} inToday={inToday} tools={tools} milestone={milestone} goal={goal} hidden={hidden} open={dialog?.open} edit={dialog?.edit}
      labelText={labelText} change={change} under={under} done={subtasks.done.length} total={subtasks.total} showing={showing} setExpanded={setExpanded} />
  {!nested && expanded && !hidden && subtasks.open.map(child => <TaskRow key={child.id} task={child} now={now} projectName={projectName} actions={actions} depth={depth + 1} inToday={inToday} />)}
  {!hidden && <PendingSubtaskRows taskId={task.id} depth={depth} />}
  {dialog?.slot(task.id, "below")}</>;
}

const TaskRowBody = memo(function TaskRowBody({ task, minute, projectName, actions, selected, onSelect, depth, nested, inToday, tools, milestone, goal, hidden, open, edit, labelText, change, under, done, total, showing, setExpanded }: {
  task: TaskDto; minute: number; projectName?: string; actions?: RowActions; selected?: boolean; onSelect?: () => void;
  depth: number; nested: boolean; inToday: boolean; tools?: ReactNode; milestone: boolean; goal: TaskGoal | null; hidden: boolean;
  open?: (id: string) => void; edit?: (id: string) => void; labelText: string;
  change?: DraftItemDto; under: readonly DraftItemDto[]; done: number; total: number; showing: boolean; setExpanded: (change: (value: boolean) => boolean) => void;
}) {
  const now = new Date(minute * 60_000);
  const ring = goal ? { "--ring-color": goalColorValue(goal.color) } as CSSProperties : undefined;
  const onOpen = open ? (event: MouseEvent) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(task.id);
  } : undefined;
  const date = shortDateLabel(task, now, inToday);
  // Goals ticket 31: a Later task stays listed, muted, with a "Later" chip.
  return <div className={`${task.parentId ? "task-row child" : "task-row"} group/task ${pendingRowClass(change)}`} data-task-id={task.id} data-parent-id={task.parentId ?? undefined} hidden={hidden}
    data-depth={depth || undefined} data-pending={change?.op} style={{ ...(depth ? { "--depth": depth } : {}) } as CSSProperties}
    data-done={task.status === "done" || undefined} data-selected={selected || undefined} data-region="task-row">
    {change && <CoachMark />}
    {onSelect && <input type="checkbox" className="select-box" aria-label={`Select ${task.title}`} checked={Boolean(selected)} onChange={onSelect} />}
    {actions
      ? <button type="button" role="checkbox" aria-checked={task.status === "done"} aria-label={`Complete ${task.title}`} className="checkbox" data-priority={task.priority} style={ring} onClick={() => actions.complete(task)} />
      : <span className="checkbox" data-priority={task.priority} style={ring} aria-hidden="true" />}
    <div className="row-body">
      <Link to={taskPath(task.id)} className="task-title" onClick={onOpen}>{task.title}{milestone && <MilestoneMark />}</Link>
      {edit && <button type="button" hidden data-edit onClick={() => edit(task.id)}>Edit {task.title}</button>}
      <div className="row-meta">
        {/* A pending new date: the current one struck through, the chip after it "→ the new one". */}
        {date && <span className={cn(isOverdue(task, now) ? "pill due overdue" : isDueToday(task, now) ? "pill due today" : "pill due", changesDate(change) && "text-muted-foreground! line-through")} data-pending-was={changesDate(change) || undefined}><CalendarDays />{date}</span>}
        {change && <PendingChip change={change} />}
        {change && <PendingConflict change={change} />}
        <PendingAttachments items={under} />
        {task.recurrence && <span className="pill" aria-label={repeatLabel(task.recurrence)}><Repeat /></span>}
        {task.priority < 4 && <span className="pill priority" aria-label={`Priority ${task.priority}`}><Flag data-priority={task.priority} />P{task.priority}</span>}
        {task.deadline && <span className="pill"><Goal />Deadline {deadlineLabel(task.deadline)}</span>}
        {task.labelIds.length > 0 && <span className="pill"><Tag />{labelText}</span>}
        {total > 0 && <button type="button" className="pill subtasks" aria-expanded={showing}
          aria-label={`Sub-tasks ${done} of ${total} done, ${showing ? "hide" : "show"}`}
          onClick={() => nested ? collapsedTasks.toggle(task.id) : setExpanded(value => !value)}>
          <GitBranch />{done}/{total}<ChevronRight className="chevron" />
        </button>}
        {goal && <span className="pill" title={goal.title}><GoalIcon color={goal.color} icon={goal.icon} size="xs" /><span className="sr-only">Goal {goal.title}</span></span>}
        {(task.commentCount ?? 0) > 0 && <span className="pill comments" aria-label={`${task.commentCount} comment${task.commentCount! > 1 ? "s" : ""}`}><MessageSquare />{task.commentCount}</span>}
        <span className="pill project">{projectName ?? "Inbox"}{projectName ? <Hash /> : <Inbox />}</span>
      </div>
    </div>
    {/* Over the title line's end (styles.css), so the row's second line runs the full width. */}
    <span className="row-tools">
      {tools ?? <RowTools task={task} />}
      {actions && <button type="button" className="icon-button row-delete" aria-label={`Delete ${task.title}`} onClick={() => actions.remove(task)}><X /></button>}
    </span>
    {/* At the row's end, centred, as on a new task's dashed row (PendingTaskRow). */}
    {change && <PendingDecide change={change} className={pendingDecideEnd} />}
  </div>;
});

/**
 * A row's hover tools (Todoist): edit, any extras of the page (`children`), and the task menu,
 * which is the row's right-click menu opened under the button. Nothing outside the app shell.
 */
export function RowTools({ task, children }: { task: TaskDto; children?: ReactNode }) {
  const dialog = useContext(TaskDialogs);
  if (!dialog) return null;
  const more = (event: MouseEvent<HTMLButtonElement>) => {
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    event.currentTarget.closest("[data-task-id]")?.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: left, clientY: bottom, button: 2 }));
  };
  return <span className="flex shrink-0 items-start opacity-0 group-hover/task:opacity-100 group-focus-within/task:opacity-100 pointer-coarse:hidden" data-row-tools="">
    <Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} title="Edit" onClick={() => (dialog.edit ?? dialog.open)(task.id)}><Pencil className="size-5" /></Button>
    {children}
    <Button variant="ghost" size="icon" aria-label={`More actions for ${task.title}`} title="More actions" onClick={more}><Ellipsis className="size-5" /></Button>
  </span>;
}

/** The small flag after a milestone's title (task rows, board cards, the goal page). */
export const MilestoneMark = () => <span className="milestone-mark" title="Milestone"><FlagTriangleRight aria-hidden="true" /><span className="sr-only">Milestone</span></span>;

// The task composer with smart quick add (tickets 5, 12) lives in composer.tsx.
export { Composer } from "./composer";

/**
 * A long list's rows: the first screenful when it mounts and all of them a frame later, so switching
 * to a 400-row list paints its top before building the rest (keyboard navigation, selection and
 * find have the full list a frame later). VITE_PROGRESSIVE_ROWS=0 renders everything at once.
 */
const FIRST_ROWS = import.meta.env.VITE_PROGRESSIVE_ROWS === "0" ? Infinity : 30;
export function useRowBudget() {
  const [budget, setBudget] = useState(FIRST_ROWS);
  useEffect(() => {
    if (budget === Infinity) return;
    const frame = requestAnimationFrame(() => setBudget(Infinity));
    return () => cancelAnimationFrame(frame);
  }, [budget]);
  return budget;
}

export function TodayView({ state, onRetry, now = new Date(), projectNames = {}, actions, composer, showCompleted = false, showDone = true, calendar, events = [], selection, banner, titleActions }: {
  state: ReadState<TodayDto>; onRetry: () => void; now?: Date; projectNames?: Record<string, string>;
  actions?: RowActions; composer?: ReactNode;
  /** Display settings (ticket 16): completed tasks, and the Calendar layout in place of the list. */
  showCompleted?: boolean; calendar?: (tasks: TaskDto[]) => ReactNode;
  /** Settings › General: the Done section (completed today). Reporting lists every completed task either way. */
  showDone?: boolean;
  /** Ticket 20: provider events; today's render first in the Today section (legacy TodayView). */
  events?: CalendarEventDto[];
  /** Ticket 15: Select button, toolbar and row checkboxes (list layout only). */
  selection?: SelectionSlots;
  /** Goals ticket 27: the no-primary-goal-time banner, under the title. */
  banner?: ReactNode;
  /** 2026-12 Plan mode: beside the title (the calendar's planner portals its own there instead). */
  titleActions?: ReactNode;
}) {
  const [overdueOpen, setOverdueOpen] = useState(true);
  const [doneOpen, setDoneOpen] = useState(false);
  const budget = useRowBudget();
  const pending = usePendingChanges();
  const header = <><div className="project-header"><h1 className="page-title">Today</h1><div className="ui" data-title-actions>{titleActions}</div></div><p className="page-count">{state.data ? `${state.data.openCount} tasks` : " "}</p>{banner}</>;
  if (state.status === "pending") return <div>{header}{calendar ? <CalendarSkeleton days={1} /> : <TaskListSkeleton />}</div>;
  if (!state.data) return <div>{header}<Failure error={state.error} onRetry={onRetry} /></div>;
  if (calendar) return <div>{header}{state.status === "error" && <Failure error={state.error} onRetry={onRetry} />}{calendar(state.data.tasks)}</div>;
  const { overdue, today, done } = todaySections(state.data.tasks, now, showCompleted);
  const tree = listTree([...overdue, ...today]);
  const todayEvents = events.filter(event => eventDayKey(event) === dayKey(now));
  // Plan today in the list: a task the Coach's draft puts on today (from the Inbox, a later day) shows with its draft time.
  const listed = new Set([...overdue, ...today].map(task => task.id));
  const planned = state.data.tasks.filter(task => task.status !== "done" && !listed.has(task.id) && landsOn(pending.byTask.get(task.id), dayKey(now)));
  // A failed refetch keeps the last list (and an open composer's draft) on screen.
  return <div>{header}{state.status === "error" && <Failure error={state.error} onRetry={onRetry} />}{selection?.toolbar}<div className="sections" data-region="task-list">
    {overdue.length > 0 && <section>
      <button type="button" className="section-toggle" aria-expanded={overdueOpen} onClick={() => setOverdueOpen(open => !open)}>
        <ChevronDown className={overdueOpen ? "" : "closed"} />Overdue<span className="muted-count">{overdue.length}</span>
      </button>
      {overdueOpen && overdue.slice(0, budget).map(task => <TaskRow key={task.id} task={task} now={now} projectName={task.projectId ? projectNames[task.projectId] : undefined} actions={actions} selection={selection?.row(task)} {...tree(task)} />)}
    </section>}
    <section>
      <h2 className="section-heading">{todayHeading(now)}</h2>
      {todayEvents.map(event => <EventRow key={event.id} event={event} />)}
      {today.slice(0, Math.max(0, budget - (overdueOpen ? overdue.length : 0))).map(task => <TaskRow key={task.id} task={task} now={now} projectName={task.projectId ? projectNames[task.projectId] : undefined} actions={actions} selection={selection?.row(task)} inToday {...tree(task)} />)}
      {planned.map(task => <TaskRow key={task.id} task={task} now={now} projectName={task.projectId ? projectNames[task.projectId] : undefined} actions={actions} inToday />)}
      <PendingNewTasks day={dayKey(now)} />
      {composer ?? <span className="composer" aria-disabled="true"><Plus />Add task</span>}
      {/* Calendar events are not tasks: a day with only events left is still clear. */}
      {today.length === 0 && overdue.length === 0 && planned.length === 0 && <TodayEmpty finished={done.length > 0} />}
    </section>
    {/* Completed today, like Overdue but closed until opened; a row's checkbox reopens it. */}
    {showDone && done.length > 0 && <section>
      <button type="button" className="section-toggle" aria-expanded={doneOpen} onClick={() => setDoneOpen(open => !open)}>
        <ChevronDown className={doneOpen ? "" : "closed"} />Done<span className="muted-count">{done.length}</span>
      </button>
      {doneOpen && done.map(task => <TaskRow key={task.id} task={task} now={now} projectName={task.projectId ? projectNames[task.projectId] : undefined} actions={actions} />)}
    </section>}
  </div></div>;
}

export function TaskView({ state, onRetry, actions, attachments, onEdit, editor, organize }: {
  state: ReadState<TaskDto | null>; onRetry: () => void; actions?: RowActions; attachments?: ReactNode;
  /** Opens the edit dialog (rendered as `editor`); without it the page stays read-only. */
  onEdit?: () => void; editor?: ReactNode;
  /** Ticket 13: Move / Nest / Unnest for the loaded task. */
  organize?: (task: TaskDto) => ReactNode;
}) {
  let body: ReactNode;
  if (state.status === "pending") body = <TaskDetailSkeleton />;
  else if (state.status === "error") body = <Failure error={state.error} onRetry={onRetry} />;
  else if (!state.data) body = <><h1 className="page-title">Task not found</h1><p className="state">This task does not exist or you do not have access to it.</p></>;
  else {
    const task = state.data;
    const meta = [`Priority ${task.priority}`, task.dueDate && `Due ${dueLabel(task.dueDate)}`, task.recurrence && repeatLabel(task.recurrence), task.deadline && `Deadline ${deadlineLabel(task.deadline)}`].filter(Boolean).join(" · ");
    body = <>
      <h1 className="page-title">{task.title}</h1>
      {task.status === "done" && <p>Completed task</p>}
      {task.description && <p className="description">{task.description}</p>}
      <p>{meta}</p>
      {attachments}
      {(actions || onEdit) && <div className="task-actions">
        {onEdit && <button type="button" className="button" onClick={onEdit}>Edit task details</button>}
        {actions && task.status !== "done" && <button type="button" className="button outline" onClick={() => actions.complete(task)}>Complete task</button>}
        {actions && <button type="button" className="button destructive" onClick={() => actions.remove(task)}>Delete task</button>}
      </div>}
      {organize?.(task)}
      {editor}
    </>;
  }
  // Legacy "Open task collection": the task's project, else the Inbox.
  const collection = state.data ? state.data.projectId ? `/projects/${encodeURIComponent(state.data.projectId)}` : "/inbox" : null;
  return <article className="task-detail">{body}{collection && <Link className="text-action" to={collection}>Open task collection</Link>}<Link className="text-action" to="/today">Back to Today</Link></article>;
}

// The task sheet (detail and edit dialog) lives in task-sheet.tsx.
export { TaskEditor } from "./task-sheet";
