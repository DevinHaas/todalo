// Upcoming list, month/week calendar and daily schedule (ticket 16): the legacy
// UpcomingListView, CalendarView, WeekScheduleView, TodayScheduleView and
// ScheduleGrid. Pure views (no runtime imports): screens pass rows, composers
// and handlers. Provider events (ticket 20) render first in each day, as legacy.
import { blockedByPlan } from "./paywall";
import { createPortal } from "react-dom";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, HelpCircle, LayoutGrid, List, ListChecks, Plus, X } from "lucide-react";
import { isDueToday, isOverdue, withSubtasks, type TaskDto } from "./tasks";
import {
  DRAG_THRESHOLD, HOUR_HEIGHT, addDays, addMonths, blockFor, dayKey, dragRange, dropRange, durationOf, overlapColumns, rangeAt, spanFor, taskItem, defaultDisplay, extendWindow, isTimed, labels, monthGrid, navigateViewDate, smartOrder,
  nextLayout, offsetFor, onCalendar, parseDayKey, sameDay, slotAt, startOfDay, startOfWeek, tasksByDay, upcomingSections, upcomingWindow, weekOf,
  type DisplaySettings, type ScheduleItem, type ViewDateAction,
} from "./schedule";
import { eventsByDay, type CalendarEventDto } from "./calendar";
import { ComposerChoices } from "./composer";
import { filterProjectTasks, sortProjectTasks } from "./projects";
import { defaultProjectDisplay } from "../../../packages/server/src/project-dto";
import { useLocation } from "react-router";
import { EventBlock, EventChip, EventRow, useEventGhost } from "./calendar-views";
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, cn } from "./ui";
import { Calendar, Popover } from "./popover";
import { startTaskSelection } from "./bulk-views";
import { listTree, useRowBudget } from "./views";
import { CoachMark, PendingConflict, PendingDecide } from "./pending-changes";
import type { DraftConflict } from "../../../packages/server/src/drafts";
import { startCapture, usePhone } from "./mobile-nav";
import { DisplaySheet, type DisplaySheetRow } from "./display-sheet";

type Display = DisplaySettings & { set(change: Partial<DisplaySettings>): void };
const DisplayContext = createContext<Display>({ ...defaultDisplay, set() {} });
const DISPLAY_KEY = "todalo.display";
const savedDisplays = (): Record<string, Partial<DisplaySettings>> => {
  try { return JSON.parse(localStorage.getItem(DISPLAY_KEY) ?? "{}") ?? {}; } catch { return {}; }
};
/**
 * Per page (path): Today can stay a list while Upcoming is a calendar. Kept in
 * localStorage, so each page's layout also survives reloads and app restarts.
 */
/** The calendar layout is Pro (plans.ts): on Free, choosing it opens the paywall instead. */
const calendarAllowed = (change: Partial<DisplaySettings>) => change.layout !== "calendar" || !blockedByPlan("calendar");

/** `locked` (Free, limits enforced): a calendar layout saved earlier shows as the list. */
export function DisplayProvider({ locked, children }: { locked: boolean; children: ReactNode }) {
  const { pathname } = useLocation();
  const [pages, setPages] = useState(savedDisplays);
  const set = (change: Partial<DisplaySettings>) => calendarAllowed(change) && setPages(current => {
    const next = { ...current, [pathname]: { ...current[pathname], ...change } };
    try { localStorage.setItem(DISPLAY_KEY, JSON.stringify(next)); } catch { /* private mode: in memory only */ }
    return next;
  });
  const page = { ...defaultDisplay, ...pages[pathname] };
  return <DisplayContext.Provider value={{ ...page, ...locked && page.layout === "calendar" ? { layout: defaultDisplay.layout } : {}, set }}>{children}</DisplayContext.Provider>;
}
export const useDisplay = () => useContext(DisplayContext);
/** Display's Sort and Filter on a page's tasks; the views keep this order (and filter Completed tasks themselves). */
export function useShownTasks(tasks: TaskDto[] | undefined): TaskDto[] | undefined {
  const { sorting, deadline, priority, label: chosen } = useDisplay();
  const labels = useContext(ComposerChoices).labels;
  // A deleted label filters nothing rather than hiding every task.
  const label = labels && !labels.some(item => item.id === chosen) ? "all" : chosen;
  return useMemo(() => {
    if (!tasks) return tasks;
    const shown = filterProjectTasks(tasks, { ...defaultProjectDisplay, deadline, priority, label, showCompleted: true });
    return sorting === "manual" ? smartOrder(shown) : sortProjectTasks(shown, sorting);
  }, [tasks, sorting, deadline, priority, label]);
}
/** A page with its own Display (a project's, saved on the project) hands the shared calendar its settings. */
export function DisplayOverride({ value, children }: { value: Display; children: ReactNode }) {
  return <DisplayContext.Provider value={{ ...value, set: (change) => { if (calendarAllowed(change)) value.set(change); } }}>{children}</DisplayContext.Provider>;
}

const layoutNames = { list: "List", board: "Board", calendar: "Calendar" } as const;
/** Toolbar arrows and label (legacy LayoutSwitcher). */
export function LayoutSwitcher() {
  const display = useDisplay();
  return <>
    <button type="button" className="icon-button" aria-label="Previous layout" onClick={() => display.set({ layout: nextLayout(display.layout, -1) })}><ChevronLeft /></button>
    <button type="button" className="icon-button" aria-label="Next layout" onClick={() => display.set({ layout: nextLayout(display.layout) })}><ChevronRight /></button>
    <span className="layout-label">{layoutNames[display.layout]}</span>
  </>;
}

type Choice = readonly (readonly [string, string])[];
const sortChoices: Choice = [["manual", "Smart"], ["date", "Date"], ["deadline", "Deadline"], ["added", "Date added"], ["priority", "Priority"], ["name", "Name"]];
const deadlineChoices: Choice = [["all", "All"], ["week", "This week"], ["overdue", "Overdue"], ["any", "Has deadline"], ["none", "No deadline"]];
const priorityChoices: Choice = [["all", "All"], ["1", "Priority 1"], ["2", "Priority 2"], ["3", "Priority 3"], ["4", "Priority 4"]];

export function DisplayMenu() {
  const display = useDisplay();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const labels = useContext(ComposerChoices).labels ?? [];
  // The app's own Select (as a project's Display popover), not the native picker.
  const pick = (key: "sorting" | "deadline" | "priority" | "label", title: string, choices: Choice) => {
    const items = choices.map(([value, label]) => ({ value, label }));
    return <div className="display-row"><span>{title}</span>
      <Select items={items} value={display[key]} onValueChange={(value) => { if (value) display.set({ [key]: value } as Partial<DisplaySettings>); }}>
        <SelectTrigger size="sm" aria-label={title} className="ui w-40"><SelectValue /></SelectTrigger>
        <SelectContent>{items.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select></div>;
  };
  const phone = usePhone();
  const sheetRow = (key: "sorting" | "deadline" | "priority" | "label", title: string, choices: Choice): DisplaySheetRow =>
    ({ title, value: display[key], choices, onChange: (value) => display.set({ [key]: value } as Partial<DisplaySettings>) });
  return <>
    <button type="button" className="display-button" aria-haspopup="dialog" aria-label="Display" onClick={() => setOpen(true)}><List /><Ellipsis className="phone-icon" /><span>Display</span></button>
    {/* The phone: Todoist's Display sheet (layouts as little screens, rows opening the system picker). */}
    {open && phone && <DisplaySheet layouts={Object.entries(layoutNames)} layout={display.layout} onLayout={(layout) => display.set({ layout: layout as DisplaySettings["layout"] })}
      layoutRows={display.layout === "calendar" ? [{ title: "Calendar range", value: display.calendarRange, choices: [["week", "Week"], ["month", "Month"]], onChange: (range) => display.set({ calendarRange: range as DisplaySettings["calendarRange"] }) }] : []}
      showCompleted={display.showCompleted} onShowCompleted={(showCompleted) => display.set({ showCompleted })}
      sort={[sheetRow("sorting", "Sorting", sortChoices)]}
      filter={[sheetRow("deadline", "Deadline", deadlineChoices), sheetRow("priority", "Priority", priorityChoices), sheetRow("label", "Label", [["all", "All"], ...labels.map(item => [item.id, item.name] as const)])]}
      onSelectTasks={display.layout === "list" ? startTaskSelection : undefined} onClose={close} />}
    {/* In the body: the phone's toolbar group is glass (backdrop-filter), which would trap a fixed dialog inside it. */}
    {open && !phone && createPortal(<div className="dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) close(); }} onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="display-title" className="dialog display-dialog" data-region="dialog">
        <div className="display-heading"><h2 id="display-title" className="dialog-title">Layout</h2><HelpCircle aria-hidden="true" /><button type="button" className="icon-button" aria-label="Close" autoFocus onClick={close}><X /></button></div>
        {/* Touch screens only (styles.css): with a mouse, Shift- or ⌘-click selects. */}
        {display.layout === "list" && <button type="button" className="display-select-tasks" data-selection-start onClick={() => { close(); startTaskSelection(); }}><ListChecks />Select tasks</button>}
        <div className="segmented" role="group" aria-label="Layout">
          <button type="button" aria-pressed={display.layout === "list"} onClick={() => display.set({ layout: "list" })}><List />List</button>
          <button type="button" aria-pressed={display.layout === "board"} onClick={() => display.set({ layout: "board" })}><LayoutGrid />Board</button>
          <button type="button" aria-pressed={display.layout === "calendar"} onClick={() => display.set({ layout: "calendar" })}><CalendarDays />Calendar</button>
        </div>
        {display.layout === "calendar" && <div className="segmented" role="group" aria-label="Calendar range">
          {(["week", "month"] as const).map(range => <button key={range} type="button" aria-pressed={display.calendarRange === range} onClick={() => display.set({ calendarRange: range })}>{range === "week" ? "Week" : "Month"}</button>)}
        </div>}
        <label className="display-switch"><span>Completed tasks</span><input type="checkbox" role="switch" checked={display.showCompleted} onChange={(event) => display.set({ showCompleted: event.target.checked })} /></label>
        <div className="display-stubs">
          <div className="display-section">Sort</div>
          {pick("sorting", "Sorting", sortChoices)}
        </div>
        <div className="display-stubs">
          <div className="display-section">Filter</div>
          {pick("deadline", "Deadline", deadlineChoices)}{pick("priority", "Priority", priorityChoices)}
          {pick("label", "Label", [["all", "All"], ...labels.map(item => [item.id, item.name] as const)])}
        </div>
      </div>
    </div>, document.body)}
  </>;
}

/** Row rendering and writes supplied by the screen. */
export interface ScheduleSlots {
  /** A list row (TaskRow with actions) and its place in that list (listTree). */
  row(task: TaskDto, place: { depth: number; nested: boolean }): ReactNode;
  /** Opens the task's edit dialog; edits save through taskMutations.update. */
  open(task: TaskDto): void;
  complete(task: TaskDto): void;
  remove(task: TaskDto): void;
  /** A clicked schedule slot (or one dragged over): opens the composer with that date and time range. */
  slot(start: Date, end: Date): void;
  /** Goals ticket 07: dragging tasks on the today and week schedule; absent, task blocks only open on click. */
  planner?: PlannerSlots;
}

/** A sidebar task dragged over a day column: its key and the pointer's offset in it (px). */
export interface IncomingTask { task: TaskDto; day: string; y: number }

/**
 * Time blocks (goals ticket 07, reworked): every task with a time is a block.
 * Move or resize it, drag it onto the Plan sidebar, or drop a sidebar task on a slot.
 */
export interface PlannerSlots {
  /** The CSS colour of the task's first goal (sidebar order), if any. */
  taskColor(task: TaskDto): string | null;
  /** A moved or resized task's new range; settles once saved or refused. */
  change(task: TaskDto, start: Date, end: Date): Promise<unknown>;
  /** Dropped on the Plan sidebar: clears its time. */
  unschedule(task: TaskDto): void;
  /** A sidebar task being dragged over the grid (its ghost shows there). */
  incoming?: IncomingTask | null;
  /** Controls above the grid (the Plan sidebar toggle). */
  toolbar?: ReactNode;
  /** Ticket 19: a Coach draft's pending items, shown dashed until accepted. */
  draft?: DraftBlock[];
  /** Ticket 20: the week calendar reports the Monday it shows (the week the Coach drafts). */
  week?(start: Date): void;
}

/** One pending draft item on the grid: where it puts the task (add, move) or which block it takes off (remove). */
export interface DraftBlock { itemId: string; /** Ticket 30: complete and delete mark the task's own block. */ op: "add" | "move" | "remove" | "complete" | "delete"; taskId: string | null; title: string; start: Date; end: Date | null; color: string | null; /** 2026-12: where its time clashes. */ conflict?: DraftConflict }

/** Legacy UpcomingListView: week strip, scroll-spy and one section per day for a year. */
export function UpcomingList({ tasks, events = [], slots, composer, now = new Date(), onReschedule }: {
  tasks: TaskDto[]; events?: CalendarEventDto[]; slots: ScheduleSlots; composer: (day: Date) => ReactNode; now?: Date;
  /** Overdue › Reschedule: every overdue task to today. */
  onReschedule?: (ids: string[]) => void;
}) {
  const { showCompleted } = useDisplay();
  const phone = usePhone();
  const [overdueOpen, setOverdueOpen] = useState(true);
  const [activeDay, setActiveDay] = useState(() => dayKey(now));
  const [range, setRange] = useState(() => upcomingWindow(now));
  const list = useRef<HTMLDivElement>(null);
  const { overdue, days, later } = upcomingSections(tasks, range, showCompleted, now);
  const eventDays = eventsByDay(events);
  const active = parseDayKey(activeDay);
  // The phone's week strip marks days with something on them.
  const busy = new Set([...days.filter(day => day.tasks.length).map(day => day.key), ...eventDays.keys()]);
  const today = dayKey(now);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  // A year of day sections at once was ~370 composers and 11k nodes: six weeks render, and four
  // more each time the end of the list nears (a day navigated to renders at once). Without
  // IntersectionObserver (tests) every day renders.
  const [shownUntil, setShownUntil] = useState(() => typeof IntersectionObserver === "undefined" ? "9999-12-31" : dayKey(addDays(now, 42)));
  const showUntil = (day: Date) => setShownUntil(key => key < dayKey(day) ? dayKey(day) : key);
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = more.current, container = list.current;
    if (!target || !container) return;
    // Observed again after each step: a sentinel still in range adds the next weeks too.
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) setShownUntil(key => dayKey(addDays(parseDayKey(key), 28))); }, { root: container, rootMargin: "0px 0px 800px 0px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [shownUntil]);
  const shownDays = days.filter(day => day.key <= shownUntil);
  // The first screenful of rows at once, the rest a frame later (views.tsx useRowBudget).
  let left = useRowBudget();
  const take = <T,>(items: T[]) => { const shown = items.slice(0, Math.max(0, left)); left -= items.length; return shown; };
  // Sub-tasks without a date come along under a day's parent; those with one are listed on their own day.
  const undated = tasks.filter(task => !task.dueDate && (showCompleted || task.status !== "done"));
  const rows = (listed: TaskDto[]) => { const items = withSubtasks(listed, undated), place = listTree(items); return take(items).map(task => slots.row(task, place(task))); };
  const allShown = shownDays.length === days.length;

  const scrollTo = (key: string, container = list.current) => {
    const section = container?.querySelector<HTMLElement>(`section[id="${key}"]`);
    if (container && section) container.scrollTop += section.getBoundingClientRect().top - container.getBoundingClientRect().top;
  };
  function goToDay(day: Date) {
    setRange(current => extendWindow(current, day));
    showUntil(addDays(day, 7));
    setActiveDay(dayKey(day));
    requestAnimationFrame(() => scrollTo(dayKey(day)));
  }
  const navigate = (action: ViewDateAction) => goToDay(navigateViewDate(active, action));

  // Scroll-spy by geometry (legacy): the topmost section at or above the list's top is active.
  useEffect(() => {
    const container = list.current;
    if (!container) return;
    const update = () => {
      const top = container.getBoundingClientRect().top;
      let current: string | null = null;
      for (const section of container.querySelectorAll("section[id]")) {
        if (section.getBoundingClientRect().top - top <= 1) current = section.id; else break;
      }
      if (current) setActiveDay(current);
    };
    scrollTo(dayKey(now), container);
    update();
    container.addEventListener("scroll", update, { passive: true });
    return () => container.removeEventListener("scroll", update);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount, as legacy.
  }, []);

  return <div className="upcoming" data-region="task-list">
    {/* Desktop, as Todoist: the month (a calendar to jump to any day) and a compact ‹ Today › control. */}
    <div className="upcoming-nav">
      <Popover label="Jump to a date" className="upcoming-month" triggerClassName="upcoming-month-button"
        trigger={<><strong>{labels.monthName(active)}</strong> {active.getFullYear()}<ChevronDown aria-hidden="true" /></>}>
        {close => <Calendar selected={active} now={now} onSelect={(day) => { close(); goToDay(day); }} />}
      </Popover>
      <div className="week-stepper" role="group" aria-label="Week">
        {/* Nothing before this week: the past is in Overdue. */}
        <button type="button" aria-label="Previous week" data-view-nav="previous-week" disabled={dayKey(weekOf(active)[0]!) <= today} onClick={() => navigate("previous-week")}><ChevronLeft /></button>
        <button type="button" data-view-nav="today" onClick={() => navigate("today")}>Today</button>
        <button type="button" aria-label="Next week" data-view-nav="next-week" onClick={() => navigate("next-week")}><ChevronRight /></button>
      </div>
    </div>
    {/* The phone's month line (styles.css): back to today. */}
    <button type="button" className="week-month" onClick={() => navigate("today")}>
      {active.toLocaleDateString(undefined, { month: "short", year: "numeric" })}<ChevronRight aria-hidden="true" />
    </button>
    {/* On the phone a sideways swipe turns the week. */}
    <nav className="week-strip" aria-label="Week"
      onPointerDown={(event) => { swipe.current = { x: event.clientX, y: event.clientY }; }}
      onPointerUp={(event) => {
        const start = swipe.current; swipe.current = null;
        if (!start || event.pointerType === "mouse") return;
        const dx = event.clientX - start.x;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(event.clientY - start.y) * 1.5) navigate(dx < 0 ? "next-week" : "previous-week");
      }}>
      {weekOf(active).map(day => { const key = dayKey(day); return <a key={key} href={`#${key}`} aria-current={key === activeDay ? "date" : undefined}
        data-today={key === today || undefined} data-past={key < today || undefined} data-busy={busy.has(key) || undefined}
        onClick={(event) => { event.preventDefault(); goToDay(day); }}>
        <span className="weekday">{labels.weekday(day)}</span><span className="weekday-initial" aria-hidden="true">{labels.weekday(day).charAt(0)}</span><span className="date">{day.getDate()}</span>
      </a>; })}
    </nav>
    <div ref={list} className="upcoming-scroll" tabIndex={-1}>
      {overdue.length > 0 && <section>
        <div className="upcoming-overdue-head">
          <button type="button" className="section-toggle" aria-expanded={overdueOpen} onClick={() => setOverdueOpen(open => !open)}>
            <ChevronDown className={overdueOpen ? "" : "closed"} />Overdue<span className="muted-count">{overdue.length}</span>
          </button>
          {onReschedule && <button type="button" className="text-action reschedule" data-plan-action="reschedule" onClick={() => onReschedule(overdue.map(task => task.id))}>Reschedule</button>}
        </div>
        {overdueOpen && rows(overdue)}
      </section>}
      {/* The phone (styles.css): a day with something on it keeps its heading at the top while it scrolls by; + adds a task on that day. */}
      {shownDays.map(({ day, key, tasks: dayTasks }) => <section key={key} id={key} data-move-target={`day:${key}`} data-busy={busy.has(key) || undefined}>
        {phone ? <div className="day-head">
          <h2 className="section-heading muted">{labels.day(day, now)}</h2>
          <button type="button" aria-label={`Add task on ${labels.day(day, now)}`} onClick={() => { const start = new Date(day); start.setHours(0, 0, 0, 0); startCapture(start.toISOString()); }}><Plus /></button>
        </div> : <h2 className="section-heading muted">{labels.day(day, now)}</h2>}
        {eventDays.get(key)?.map(event => <EventRow key={event.id} event={event} />)}
        {rows(dayTasks)}
        {!phone && composer(day)}
      </section>)}
      {!allShown && <div ref={more} className="h-px" aria-hidden="true" />}
      {allShown && later.length > 0 && <section><h2 className="section-heading muted">Later</h2>{rows(later)}</section>}
    </div>
  </div>;
}

function TaskChip({ task, slots }: { task: TaskDto; slots: ScheduleSlots }) {
  return <button type="button" className="task-chip" data-task-id={task.id} onClick={(event) => { event.stopPropagation(); slots.open(task); }}>{task.title}</button>;
}

/** Legacy AllDayRow: complete, open and (on hover) delete. */
function AllDayRow({ task, slots }: { task: TaskDto; slots: ScheduleSlots }) {
  const done = task.status === "done";
  return <div className="all-day-row" data-task-id={task.id}>
    <button type="button" role="checkbox" aria-checked={done} aria-label={`Complete ${task.title}`} className="round-check" onClick={() => slots.complete(task)} />
    <button type="button" className={done ? "all-day-title done" : "all-day-title"} title={task.title} onClick={() => slots.open(task)}>{task.title}</button>
    <button type="button" className="icon-button row-delete" aria-label={`Delete ${task.title}`} onClick={() => slots.remove(task)}><X /></button>
  </div>;
}

function CurrentTimeLine({ days, template }: { days: Date[]; template: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(id); }, []);
  return <div className="now-line" style={{ top: offsetFor(now), gridTemplateColumns: template }} aria-hidden="true">
    <span className="now-label">{labels.time(now)}</span>
    {days.map(day => <span key={dayKey(day)} className={sameDay(day, now) ? "now-mark today" : "now-mark"} />)}
  </div>;
}

/** Shared column template so header, all-day row, hour lines and columns align. */
const gridTemplate = (days: Date[]) => `3rem repeat(${days.length}, minmax(0, 1fr))`;

/** Legacy ScheduleGrid: 48px hours, timed blocks, click-to-add slots, now line. */
function ScheduleGrid({ days, byDay, eventDays, slots, header }: { days: Date[]; byDay: Map<string, TaskDto[]>; eventDays: Map<string, CalendarEventDto[]>; slots: ScheduleSlots; header: ReactNode }) {
  // The phone puts the toolbar (Plan) beside the page title when the page has a place for it (Today).
  const [titleSlot, setTitleSlot] = useState<Element | null>(null);
  // 2026-12 Plan mode: the entry sits beside the page title in every layout and on every screen size.
  useEffect(() => { setTitleSlot(document.querySelector("[data-title-actions]")); }, []);
  const scroll = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const template = gridTemplate(days);
  // Centre on now once. The grid's height is CSS: it fills the screen below the page (styles.css, "One screen").
  useEffect(() => {
    const container = scroll.current;
    if (container) container.scrollTop = Math.max(offsetFor(new Date()) - (container.clientHeight - (head.current?.offsetHeight ?? 0)) / 2, 0);
  }, []);
  const planner = slots.planner;
  const columns = useRef<HTMLDivElement>(null);
  // Ranges kept after a drop until the write settles (task writes are not optimistic).
  const [saving, setSaving] = useState<ReadonlyMap<string, Range>>(new Map());
  // The live preview: where the dragged (or new) task lands, snapped to the grid.
  const [ghost, setGhost] = useState<Ghost | null>(null);
  // A drag ends in a click on the block or column; that click must not open anything.
  const dragged = useRef(false);
  const click = (day: Date, event: MouseEvent<HTMLDivElement>) => {
    if (dragged.current) return;
    const { start, end } = slotAt(day, event.clientY - event.currentTarget.getBoundingClientRect().top);
    slots.slot(start, end);
  };
  const dayIndex = (x: number) => [...columns.current?.querySelectorAll<HTMLElement>("[data-day]") ?? []]
    .findIndex(column => { const rect = column.getBoundingClientRect(); return x >= rect.left && x < rect.right; });
  /** Follows the pointer until release: `dy` px and columns moved, and where it is; `done(false)` was a click. */
  function track(event: ReactPointerEvent, move: (dy: number, shift: number, x: number, y: number) => void, done: (moved: boolean) => void) {
    const x0 = event.clientX, y0 = event.clientY, from = dayIndex(x0);
    let moved = false;
    const onMove = (next: PointerEvent) => {
      if (!moved && Math.abs(next.clientY - y0) < DRAG_THRESHOLD && Math.abs(next.clientX - x0) < DRAG_THRESHOLD) return;
      moved = true;
      const to = dayIndex(next.clientX);
      move(next.clientY - y0, to < 0 || from < 0 ? 0 : to - from, next.clientX, next.clientY);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (moved) { dragged.current = true; setTimeout(() => { dragged.current = false; }); }
      done(moved);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }
  // Mouse and pen only: a finger on an empty slot scrolls the schedule. The range opens the composer, like a click.
  const createDown = (day: Date, event: ReactPointerEvent<HTMLDivElement>) => {
    if (!planner || event.button !== 0 || event.pointerType === "touch" || event.target !== event.currentTarget) return;
    const y0 = event.clientY - event.currentTarget.getBoundingClientRect().top;
    let range: Range | null = null;
    track(event, dy => setGhost({ ...(range = rangeAt(day, y0, y0 + dy)), title: "New task", color: null }), moved => { setGhost(null); if (moved && range) slots.slot(range.start, range.end); });
  };
  const itemDown = (item: ScheduleItem, mode: "move" | "resize", event: ReactPointerEvent) => {
    if (!planner || event.button !== 0) return;
    event.stopPropagation();
    let range: Range | null = null;
    let sidebar: HTMLElement | null = null;
    const mark = (target: HTMLElement | null) => { if (target === sidebar) return; sidebar?.removeAttribute("data-drop-target"); target?.setAttribute("data-drop-target", ""); sidebar = target; };
    track(event, (dy, shift, x, y) => {
      // Moved onto the Plan sidebar: releasing there unschedules the task.
      mark(mode === "move" ? sidebarAt(x, y) : null);
      range = sidebar ? null : dragRange(mode, item.start, item.end, dy, mode === "move" ? shift : 0);
      setGhost(range && { ...range, title: item.title, color: item.color, key: item.key });
    }, moved => {
      const out = sidebar !== null;
      mark(null);
      setGhost(null);
      if (!moved) return;
      if (out) return planner.unschedule(item.task);
      if (!range) return;
      const kept = range;
      setSaving(current => new Map(current).set(item.key, kept));
      void planner.change(item.task, kept.start, kept.end).catch(() => {}).finally(() => setSaving(current => { const next = new Map(current); next.delete(item.key); return next; }));
    });
  };
  const open = (item: ScheduleItem) => { if (!dragged.current) slots.open(item.task); };
  // Every timed task placed by its (possibly just dropped) start, so one moved to another day lands there.
  // In start order, so DOM order (j/k, Tab, editor prev/next) runs top to bottom like the grid.
  const items = days.flatMap(day => (byDay.get(dayKey(day)) ?? []).filter(isTimed))
    .map(task => taskItem(task, planner?.taskColor(task) ?? null)).map(item => ({ ...item, ...saving.get(item.key) }))
    .sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime());
  // A sidebar task dragged over a column: its ghost at the snapped slot, for its own duration.
  const incoming = planner?.incoming;
  const drafted = planner?.draft ?? [];
  // A task the draft moves fades at its old time; one it removes shows dashed and struck through.
  const draftOf = new Map(drafted.flatMap(block => block.taskId && block.op !== "add" ? [[block.taskId, block.op as Exclude<DraftBlock["op"], "add">] as const] : []));
  // A Google event dragged over a column (calendar-views.tsx): the same ghost, for the event's own duration.
  const eventGhost = useEventGhost();
  const shown = ghost ?? eventGhost ?? (incoming ? { ...dropRange(parseDayKey(incoming.day), incoming.y, durationOf(incoming.task)), title: incoming.task.title, color: planner.taskColor(incoming.task) } : null);

  return <>
    {planner?.toolbar && (titleSlot ? createPortal(planner.toolbar, titleSlot) : <div className="ui flex items-start justify-end gap-2 pb-2">{planner.toolbar}</div>)}
    <div ref={scroll} className="schedule scrollbar-subtle" data-region="schedule">
    <div ref={head} className="schedule-head">{header}</div>
    <div className="schedule-body" style={{ height: 24 * HOUR_HEIGHT }}>
      {Array.from({ length: 24 }, (_, hour) => <div key={hour} className="hour-line" style={{ top: hour * HOUR_HEIGHT, gridTemplateColumns: template }}>
        <span>{String(hour).padStart(2, "0")}:00</span>{days.map(day => <span key={dayKey(day)} className="rule" />)}
      </div>)}
      <div ref={columns} className="schedule-columns" style={{ gridTemplateColumns: template }}>
        <div />
        {days.map(day => {
          const events = (eventDays.get(dayKey(day)) ?? []).filter(event => !event.allDay);
          const tasks = items.filter(item => sameDay(item.start, day));
          const placed = drafted.filter(block => block.end && sameDay(block.start, day)) as (DraftBlock & { end: Date })[];
          // Overlapping events, tasks and drafted blocks sit side by side.
          const layout = overlapColumns([...events.map(event => blockFor(event.start, event.end)), ...tasks, ...placed]);
          return <div key={dayKey(day)} className="schedule-column select-none" data-day={dayKey(day)} onClick={(event) => click(day, event)} onPointerDown={(event) => createDown(day, event)}>
            {events.map((event, index) => <EventBlock key={event.id} event={event} style={sideBySide(layout[index]!)} />)}
            {tasks.map((item, index) => <BlockView key={item.key} item={item} style={sideBySide(layout[events.length + index]!)} draggable={Boolean(planner)} lifted={ghost?.key === item.key}
              draft={draftOf.get(item.task.id)} onOpen={() => open(item)} onDrag={(mode, event) => itemDown(item, mode, event)} />)}
            {placed.map((block, index) => <div key={block.itemId} data-draft-block={block.op} data-draft-item={block.itemId} data-conflict={block.conflict ? block.conflict.hard ? "hard" : "soft" : undefined}
              aria-label={`Draft: ${block.op === "add" ? "add" : "move"} ${block.title}, ${labels.time(block.start)}–${labels.time(block.end)}${block.conflict ? `. ${block.conflict.reason}` : ""}`}
              className="timed-block pointer-events-none z-[1] border border-dotted border-brand/65"
              // Ticket 29: the pending frame (pending-changes.tsx), dotted all round in the goal's colour, the Coach in its corner.
              // 2026-12: a clash with the schedule draws it in the destructive colour, and says with what.
              style={{ ...spanFor(block.start, block.end), ...tone(block.color), ...(block.color && { borderColor: block.color }), ...(block.conflict?.hard && { borderColor: "var(--color-destructive)", borderStyle: "dashed" }), ...sideBySide(layout[events.length + tasks.length + index]!) }}>
              <CoachMark />
              <span className="timed-title pr-4">{block.title}</span><span className="timed-range">{labels.time(block.start)}–{labels.time(block.end)}</span>
              {block.conflict && <PendingConflict change={block} className="min-w-0 [&>svg]:shrink-0" />}
              {/* Centred at the right; in a short block (30 min is 24px) the buttons shrink to stay inside it. */}
              <PendingDecide change={{ id: block.itemId, op: block.op, title: block.title, conflict: block.conflict }}
                className="pointer-events-auto absolute inset-y-0.5 right-1 [&_svg]:max-h-[70%] [&>button]:aspect-square [&>button]:h-[min(1rem,100%)] [&>button]:w-auto" />
            </div>)}
            {shown && sameDay(shown.start, day) && <div aria-hidden="true" data-ghost="" className="timed-block pointer-events-none z-[2] border border-dashed border-primary shadow-popover"
              style={{ ...spanFor(shown.start, shown.end), ...tone(shown.color) }}>
              <span className="timed-title">{shown.title}</span><span className="timed-range">{labels.time(shown.start)}–{labels.time(shown.end)}</span>
            </div>}
          </div>;
        })}
      </div>
      <CurrentTimeLine days={days} template={template} />
    </div>
  </div>
  </>;
}

type Range = { start: Date; end: Date };
/** The Plan sidebar's column under the pointer (anywhere below its top, however short its list). */
const sidebarAt = (x: number, y: number) => {
  const sidebar = document.querySelector<HTMLElement>("[data-plan]");
  const rect = sidebar?.getBoundingClientRect();
  return rect && x >= rect.left && x <= rect.right && y >= rect.top ? sidebar! : null;
};
type Ghost = Range & { title: string; color: string | null; key?: string };
/** Column `column` of `columns` across the day column; the full width when alone. */
const sideBySide = ({ column, columns }: { column: number; columns: number }): CSSProperties => columns > 1
  ? { left: `calc(${(column / columns) * 100}% + 0.125rem)`, width: `calc(${100 / columns}% - 0.25rem)`, right: "auto" } : {};
/** A task block's goal colour: a left edge and a light tint (over the glass surface when glass is on); the neutral task colour without a goal. */
// A soft tint in the goal's colour, no side stripe (2026-12: keep blocks clean).
const tone = (color: string | null): CSSProperties => color ? { backgroundColor: `color-mix(in srgb, ${color} 18%, var(--design-surface, var(--color-background)))` } : {};

/**
 * One scheduled task on the grid, in its goal's colour. Drag to move, drag the
 * bottom edge to resize; Enter or a click opens it, right-click opens its menu.
 */
function BlockView({ item, style, draggable, lifted, draft, onOpen, onDrag }: { item: ScheduleItem; style: CSSProperties; draggable: boolean; lifted: boolean; draft?: Exclude<DraftBlock["op"], "add">; onOpen: () => void; onDrag: (mode: "move" | "resize", event: ReactPointerEvent) => void }) {
  // Tailwind's button reset outranks the legacy .timed-block layout and fill, so they are restated here.
  return <button type="button" className={cn("timed-block z-[1] flex flex-col justify-start bg-muted text-left", draggable && "touch-none", (lifted || draft === "move") && "opacity-40",
    // Ticket 29: a removed block is grey, dashed, hatched and struck through.
    draft === "remove" && "border border-dotted border-border-strong bg-hatched opacity-60 [&_.timed-title]:line-through",
    // Ticket 30: one to delete is red, dashed and struck through; one to complete looks done (styles.css).
    draft === "delete" && "border border-dotted border-destructive opacity-70 [&_.timed-title]:text-destructive [&_.timed-title]:line-through")}
    data-block="task" data-task-id={item.task.id} data-done={item.done || undefined} data-draft={draft} style={{ ...spanFor(item.start, item.end), ...(draft !== "remove" && draft !== "delete" && tone(item.color)), ...style }}
    onClick={(event) => { event.stopPropagation(); onOpen(); }} onPointerDown={draggable ? (event) => onDrag("move", event) : undefined}>
    <span className="timed-title">{item.title}</span><span className="timed-range">{labels.time(item.start)}–{labels.time(item.end)}</span>
    {draggable && <span aria-hidden="true" data-resize="" className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" onPointerDown={(event) => onDrag("resize", event)} />}
  </button>;
}

/** Today's calendar layout (legacy TodayScheduleView): overdue and all-day tasks above the hours. */
export function TodaySchedule({ tasks, events = [], slots, now = new Date() }: { tasks: TaskDto[]; events?: CalendarEventDto[]; slots: ScheduleSlots; now?: Date }) {
  const { showCompleted } = useDisplay();
  const shown = tasks.filter(task => onCalendar(task, showCompleted));
  const today = shown.filter(task => isDueToday(task, now));
  const allDay = [...shown.filter(task => isOverdue(task, now) && !isDueToday(task, now) && (showCompleted || task.status !== "done")), ...today.filter(task => !isTimed(task))];
  const todayEvents = eventsByDay(events).get(dayKey(now)) ?? [];
  return <ScheduleGrid days={[startOfDay(now)]} byDay={new Map([[dayKey(now), today]])} eventDays={new Map([[dayKey(now), todayEvents]])} slots={slots} header={
    <div className="all-day single"><span className="all-day-label">All day</span><div className="all-day-cell" data-drop-day={dayKey(now)}>
      {todayEvents.filter(event => event.allDay).map(event => <EventRow key={event.id} event={event} />)}
      {allDay.map(task => <AllDayRow key={task.id} task={task} slots={slots} />)}
    </div></div>
  } />;
}

function WeekSchedule({ tasks, events, anchor, onNavigate, slots, now }: { tasks: TaskDto[]; events: CalendarEventDto[]; anchor: Date; onNavigate: (action: ViewDateAction) => void; slots: ScheduleSlots; now: Date }) {
  const { showCompleted } = useDisplay();
  const days = weekOf(anchor);
  const shownWeek = dayKey(days[0]!);
  useEffect(() => { slots.planner?.week?.(parseDayKey(shownWeek)); }, [shownWeek]); // eslint-disable-line react-hooks/exhaustive-deps
  const byDay = tasksByDay(tasks, showCompleted);
  const eventDays = eventsByDay(events);
  const template = gridTemplate(days);
  return <div>
    <div className="calendar-nav">
      <button type="button" className="button outline small" data-view-nav="previous-week" onClick={() => onNavigate("previous-week")}>Prev</button>
      <div className="calendar-title"><h2 aria-live="polite">{labels.week(days[0])}</h2><button type="button" className="button ghost small" data-view-nav="today" onClick={() => onNavigate("today")}>Today</button></div>
      <button type="button" className="button outline small" data-view-nav="next-week" onClick={() => onNavigate("next-week")}>Next</button>
    </div>
    <ScheduleGrid days={days} byDay={byDay} eventDays={eventDays} slots={slots} header={<>
      <div className="week-days" style={{ gridTemplateColumns: template }}><div />
        {days.map(day => <div key={dayKey(day)} className={sameDay(day, now) ? "today" : undefined}>{labels.weekday(day)} {day.getDate()}</div>)}
      </div>
      <div className="all-day" style={{ gridTemplateColumns: template }}><span className="all-day-label">All day</span>
        {days.map(day => <div key={dayKey(day)} className="all-day-cell" data-drop-day={dayKey(day)}>
          {(eventDays.get(dayKey(day)) ?? []).filter(event => event.allDay).map(event => <EventRow key={event.id} event={event} />)}
          {(byDay.get(dayKey(day)) ?? []).filter(task => !isTimed(task)).map(task => <AllDayRow key={task.id} task={task} slots={slots} />)}
        </div>)}
      </div>
    </>} />
  </div>;
}

function MonthGrid({ tasks, events, month, setMonth, onNavigate, slots, now }: { tasks: TaskDto[]; events: CalendarEventDto[]; month: Date; setMonth: (month: Date) => void; onNavigate: (action: ViewDateAction) => void; slots: ScheduleSlots; now: Date }) {
  const { showCompleted } = useDisplay();
  const byDay = tasksByDay(tasks, showCompleted);
  const eventDays = eventsByDay(events);
  const weekStart = startOfWeek(month, 1);
  const weekEnd = addDays(weekStart, 6);
  return <div>
    <div className="calendar-nav">
      <button type="button" className="button outline small" onClick={() => setMonth(addMonths(month, -1))}>Prev</button>
      <div className="calendar-title"><h2 aria-live="polite">{labels.month(month)}</h2><span className="week-of">Week of {labels.monthDay(weekStart)}</span></div>
      <button type="button" className="button outline small" onClick={() => setMonth(addMonths(month, 1))}>Next</button>
    </div>
    <div className="week-nav">
      <button type="button" className="button ghost small" data-view-nav="previous-week" onClick={() => onNavigate("previous-week")}>Previous week</button>
      <button type="button" className="button outline small" data-view-nav="today" onClick={() => onNavigate("today")}>Today</button>
      <button type="button" className="button ghost small" data-view-nav="next-week" onClick={() => onNavigate("next-week")}>Next week</button>
    </div>
    <div className="month-grid">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(name => <div key={name} className="month-weekday">{name}</div>)}
      {monthGrid(month).map(day => {
        const classes = ["month-day", day.getMonth() === month.getMonth() ? "" : "outside", day >= weekStart && day <= weekEnd ? "current-week" : ""].filter(Boolean).join(" ");
        return <div key={dayKey(day)} className={classes} data-drop-day={dayKey(day)}>
          <div className={sameDay(day, now) ? "month-date today" : "month-date"}>{day.getDate()}</div>
          {eventDays.get(dayKey(day))?.map(event => <EventChip key={event.id} event={event} />)}
          {(byDay.get(dayKey(day)) ?? []).map(task => <TaskChip key={task.id} task={task} slots={slots} />)}
        </div>;
      })}
    </div>
  </div>;
}

const SHOW_DAY = "todalo:calendar-day";
let shownDay: Date | null = null;
/**
 * Puts the calendar on `day`'s week (the Weekly review's planning step, ticket 13).
 * Kept until a calendar takes it, so it also works when the calendar mounts after the call.
 */
export const showCalendarDay = (day: Date) => { shownDay = day; window.dispatchEvent(new Event(SHOW_DAY)); };
const takeShownDay = () => { const day = shownDay; shownDay = null; return day; };

/** Legacy CalendarView: one anchor date shared by month and week, Week/Month from Display. */
export function CalendarView({ tasks, events = [], slots, now = new Date() }: { tasks: TaskDto[]; events?: CalendarEventDto[]; slots: ScheduleSlots; now?: Date }) {
  const { calendarRange } = useDisplay();
  const [anchor, setAnchor] = useState(() => takeShownDay() ?? now);
  useEffect(() => {
    const show = () => { const day = takeShownDay(); if (day) setAnchor(day); };
    window.addEventListener(SHOW_DAY, show);
    return () => window.removeEventListener(SHOW_DAY, show);
  }, []);
  const navigate = (action: ViewDateAction) => setAnchor(current => navigateViewDate(current, action, new Date()));
  return <div aria-label="Calendar view" className="calendar" data-region="calendar">{calendarRange === "week"
    ? <WeekSchedule tasks={tasks} events={events} anchor={anchor} onNavigate={navigate} slots={slots} now={now} />
    : <MonthGrid tasks={tasks} events={events} month={anchor} setMonth={setAnchor} onNavigate={navigate} slots={slots} now={now} />}</div>;
}

