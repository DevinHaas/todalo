// Goals ticket 29: a Coach draft's pending changes, shown in place while they
// wait (nothing is written until accepted): each changed or new row in a fine
// dotted frame with a whisper of tint and the Coach's face in its corner; a new
// date shows the old one struck through, then "→ new"; any other change only
// "→ the new state". Removed ones are struck through, new attachments dotted chips. Lists, Today, the task sheet
// and the task page read this context; the calendar draws its own blocks
// (schedule-views DraftBlock). Shell provides it from the open drafts.
// Ticket 30: a task to complete shows ticked and faded, one to delete red and
// struck through; a move names its new project or section.
// 2026-12 interactive planning: each pending change also carries ✓ and × where it shows (PendingDecide), to
// accept or drop that one change; one whose time clashes says with what (accepting it stays the user's call).
import { createContext, useContext, type CSSProperties, type MouseEvent } from "react";
import { ArrowRight, Check, CornerDownRight, Paperclip, Sparkles, TriangleAlert, X } from "lucide-react";
import type { DraftDto, DraftItemDto } from "./coach";
import { draftTime } from "./draft-views";
import { dayKey } from "./schedule";
import { cn } from "./ui";

export interface PendingChanges {
  /** A pending move, remove, complete, delete or (a task to plan placed) add, by the existing task it changes. */
  byTask: ReadonlyMap<string, DraftItemDto>;
  /** New sub-tasks and attachments by the task they go under (an existing task's ID, or a new task's item ID). */
  under: ReadonlyMap<string, DraftItemDto[]>;
  /** New tasks, in draft order. */
  added: DraftItemDto[];
  /** New and moved tasks going into a project: by its ID, or by the item of a new project ("project"). */
  into: ReadonlyMap<string, DraftItemDto[]>;
  /** New projects, in draft order. */
  projects: DraftItemDto[];
  /** 2026-12: each pending item's draft, for deciding it where it shows. */
  draftOf: ReadonlyMap<string, string>;
  /** Accepts or drops one pending item (coach-bar usePendingDecide, from Shell); absent: no controls. */
  decide?: (item: Pick<DraftItemDto, "id">, accept: boolean) => void;
}
const none: PendingChanges = { byTask: new Map(), under: new Map(), added: [], into: new Map(), projects: [], draftOf: new Map() };
export const PendingChangesContext = createContext<PendingChanges>(none);
export const usePendingChanges = () => useContext(PendingChangesContext);

/** Every open draft's pending items, grouped for the views. */
export function pendingChanges(drafts: readonly DraftDto[], decide?: PendingChanges["decide"]): PendingChanges {
  const byTask = new Map<string, DraftItemDto>(), under = new Map<string, DraftItemDto[]>(), added: DraftItemDto[] = [];
  const into = new Map<string, DraftItemDto[]>(), projects: DraftItemDto[] = [];
  const draftOf = new Map(drafts.flatMap(draft => draft.items.map(item => [item.id, draft.id] as const)));
  for (const item of drafts.flatMap(draft => draft.items.filter(row => row.state === "pending"))) {
    const parent = item.parentId ?? item.parentItemId;
    if (item.op === "project") { projects.push(item); continue; }
    // Into a new project its place points at that item; else into the project its place names.
    const project = item.place?.projectItemId ?? item.place?.projectId;
    if (project) into.set(project, [...into.get(project) ?? [], item]);
    if ((item.op === "subtask" || item.op === "attach") && parent) under.set(parent, [...under.get(parent) ?? [], item]);
    else if (item.taskId) byTask.set(item.taskId, item);
    else if (item.op === "add") added.push(item);
  }
  return { byTask, under, added, into, projects, draftOf, ...(decide && { decide }) };
}

/** "Overlaps “Taxes” (14:00–15:00)": a hard clash in the destructive colour, one with another proposal muted. */
export function PendingConflict({ change, className }: { change: Pick<DraftItemDto, "conflict">; className?: string }) {
  if (!change.conflict) return null;
  return <span className={cn("inline-flex items-center gap-1 text-xs", change.conflict.hard ? "text-destructive" : "text-muted-foreground", className)} data-pending-conflict={change.conflict.hard ? "hard" : "soft"}>
    <TriangleAlert aria-hidden="true" className="size-3 shrink-0" />{change.conflict.reason}
  </span>;
}

/**
 * ✓ and × for one pending change, where it shows. A clash only warns on ✓ (its title says with what); a delete
 * is accepted in the Coach bar, which asks to confirm. Clicks stay off the row under it.
 */
export function PendingDecide({ change, className }: { change: Pick<DraftItemDto, "id" | "op" | "title" | "conflict">; className?: string }) {
  const { decide } = usePendingChanges();
  if (!decide) return null;
  const stop = (run: () => void) => (event: MouseEvent) => { event.stopPropagation(); event.preventDefault(); run(); };
  const warning = change.conflict ? `Accept anyway: ${change.conflict.reason.replace(/^./, letter => letter.toLowerCase())}` : null;
  const button = "inline-flex size-5 items-center justify-center rounded-full border border-border bg-background text-muted-foreground hover:text-foreground disabled:opacity-40 [&_svg]:size-3";
  return <span className={cn("inline-flex items-center gap-0.5", className)} data-pending-decide={change.id} onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
    <button type="button" className={button} aria-label={`Drop: ${change.title}`} title="Drop" onClick={stop(() => decide(change, false))} data-pending-action="decline"><X /></button>
    {change.op !== "delete" && <button type="button" className={cn(button, "hover:border-brand hover:text-brand")}
      aria-label={`Accept: ${change.title}${warning ? ` (${change.conflict!.reason})` : ""}`} title={warning ?? "Accept"} onClick={stop(() => decide(change, true))} data-pending-action="accept"><Check /></button>}
  </span>;
}

/** ✓ and × at a list row's end: centred in the row, clear of the Coach mark in its top corner. */
export const pendingDecideEnd = "shrink-0 self-center pr-5";
/** The frame every pending row shares: fine dots, a whisper of the brand, room for the Coach in the corner. */
export const pendingFrame = "relative rounded-lg outline-1 outline-dotted -outline-offset-1 outline-brand/65 bg-brand/3";
/**
 * A task row's look for its pending change (Tailwind on the legacy row): the frame; to complete also
 * ticked (styles.css, data-pending) and faded; to delete red and struck through; to remove struck through.
 */
export function pendingRowClass(change: DraftItemDto | undefined) {
  if (!change) return "";
  if (change.op === "complete") return `${pendingFrame} [&_.task-title]:line-through [&>:not([data-coach-mark])]:opacity-60`;
  if (change.op === "delete") return `${pendingFrame} outline-destructive/65 bg-destructive/3 [&_.task-title]:text-destructive [&_.task-title]:line-through`;
  return change.op === "remove" ? `${pendingFrame} [&_.task-title]:line-through` : pendingFrame;
}
/** A new date or time (not a move that only changes the place): the row strikes its current date. */
export const changesDate = (change: DraftItemDto | undefined) => (change?.op === "move" || change?.op === "add" || change?.op === "remove") && !change.place?.keepsDate;
/** Plan today in the list layout: the change puts its task on `day` (an Inbox task the Coach plans today joins Today's rows). */
export const landsOn = (change: DraftItemDto | undefined, day: string) => (change?.op === "move" || change?.op === "add") && !change.place?.keepsDate && dayKey(new Date(change.start)) === day;

/** The Coach's face in a pending frame's top corner (inside it: the rows clip what sticks out). */
// Sprout's face stays on the Coach button only (2026-12): a proposal gets a quiet sparkle.
export const CoachMark = () => <span aria-hidden="true" data-coach-mark="" className="pointer-events-none absolute top-1 right-1.5 leading-none text-brand/70"><Sparkles className="size-3" /></span>;

/** What the change leads to, after an arrow: "Wed 14:00–15:00", "Health › Gym", "Later", "Done" (a Keep changes nothing: no arrow). */
const nextState = (change: DraftItemDto) => change.op === "complete" ? "Done" : change.op === "delete" ? "Deleted" : draftTime(change, true).replace(/^To /, "");

/** The chip that says what the Coach would change, as its new state: "→ Wed 14:00–15:00" (the row strikes the old date), "→ Done", "→ Health". */
export function PendingChip({ change }: { change: DraftItemDto }) {
  return <span className={cn("pill gap-1 font-medium", change.op === "delete" ? "text-destructive" : "text-brand-tint-foreground")} data-pending-change={change.op}>
    <span className="sr-only">Coach draft: </span>{change.op !== "keep" && <ArrowRight aria-hidden="true" />}{nextState(change)}
  </span>;
}

/** New attachments as dashed chips (row meta, the task sheet and page). */
export function PendingAttachments({ items, className }: { items: readonly DraftItemDto[]; className?: string }) {
  const files = items.filter(item => item.op === "attach");
  if (!files.length) return null;
  return <span className={cn("inline-flex flex-wrap gap-1", className)}>{files.map(item => <span key={item.id} data-pending-attachment={item.id}
    className="pill border border-dotted border-brand/65 text-brand-tint-foreground"><Paperclip aria-hidden="true" /><span className="sr-only">Coach draft, attach: </span>{item.title}</span>)}</span>;
}

/** A dashed row for a new task or sub-task, with what goes under it; not a task yet, so nothing to open or complete. */
export function PendingTaskRow({ item, depth = 0, color }: { item: DraftItemDto; depth?: number; color?: string | null }) {
  const pending = usePendingChanges();
  const below = pending.under.get(item.id) ?? [];
  return <>
    <div className={cn("task-row", pendingFrame)} data-pending-task={item.id} data-pending-op={item.op}
      data-depth={depth || undefined} style={{ ...(depth ? { "--depth": depth } : {}) } as CSSProperties}>
      <CoachMark />
      <span className="checkbox border-dotted border-brand" aria-hidden="true" style={color ? { borderColor: color } : undefined} />
      <div className="row-body">
        <span className="task-title text-muted-foreground"><span className="sr-only">Coach draft, {item.op === "subtask" ? "new sub-task" : item.op === "move" ? "moving in" : "new task"}: </span>{item.title}</span>
        <div className="row-meta">
          {(item.op === "add" || item.op === "move") && <span className="pill gap-1 font-medium text-brand-tint-foreground"><ArrowRight aria-hidden="true" />{nextState(item)}</span>}
          {item.op === "subtask" && <span className="pill"><CornerDownRight aria-hidden="true" />Sub-task</span>}
          <PendingAttachments items={below} />
          <PendingConflict change={item} />
        </div>
      </div>
      <PendingDecide change={item} className={pendingDecideEnd} />
    </div>
    {below.filter(child => child.op === "subtask").map(child => <PendingTaskRow key={child.id} item={child} depth={depth + 1} color={color} />)}
  </>;
}

/** New sub-tasks under an existing task's row. */
export function PendingSubtaskRows({ taskId, depth }: { taskId: string; depth: number }) {
  return <>{(usePendingChanges().under.get(taskId) ?? []).filter(item => item.op === "subtask").map(item => <PendingTaskRow key={item.id} item={item} depth={depth + 1} />)}</>;
}

/** New tasks: those landing in the Inbox (no project), or those due on `day` (Today; one in a project without a date is not). */
export function PendingNewTasks({ day }: { day?: string }) {
  const added = usePendingChanges().added.filter(item => day ? !item.place?.keepsDate && dayKey(new Date(item.start)) === day : !item.place?.projectId && !item.place?.projectItemId);
  return <>{added.map(item => <PendingTaskRow key={item.id} item={item} />)}</>;
}

/** The tasks the Coach would put in a project (its ID, or a new project's item ID), dashed above its list. */
export function PendingProjectTasks({ project }: { project: string }) {
  const items = usePendingChanges().into.get(project) ?? [];
  if (!items.length) return null;
  return <div className="mb-3 flex flex-col" aria-label="Coach draft: tasks for this project" data-pending-project-tasks="">{items.map(item => <PendingTaskRow key={item.id} item={item} />)}</div>;
}
