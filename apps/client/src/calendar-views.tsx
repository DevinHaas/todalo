// Provider events and the Calendars settings (ticket 20): the legacy event-item
// and calendar-account-card. Pure views; screens pass data and handlers.
// A Google event opens in Google Calendar (its htmlLink), never the task editor.
// Inside an EventMoveProvider it also moves: drag it (schedule, month, lists) or
// pick a new date and time; a read-only one says why on hover instead.
import { createContext, useContext, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CalendarClock, Eye, EyeOff } from "lucide-react";
import { dropMove, eventDayKey, movedEvent, eventFields, openEvent, pickedMove, readOnlyReason, type CalendarAccountDto, type CalendarEventDto, type CalendarEventMoveInput, type CalendarVisibilityInput, type EventDrop } from "./calendar";
import { DatePicker, DateSheet, type DateFields } from "./date-sheet";
import { helpLink } from "./help";
import { usePhone } from "./mobile-nav";
import { Popover } from "./popover";
import { DRAG_THRESHOLD, blockFor, labels, minutesForOffset } from "./schedule";
import type { ReadState } from "./views";
import { CardsSkeleton } from "./skeletons";

/** Moves an event (calendar-screens.tsx EventMoves: optimistic, then Google). */
export type EventMover = (event: CalendarEventDto, input: CalendarEventMoveInput) => void;
const Mover = createContext<EventMover | null>(null);
export const EventMoveProvider = Mover.Provider;

// A new tab in the browser; the system browser natively (openEvent).
const link = (event: CalendarEventDto) => ({ href: event.htmlLink ?? undefined, target: "_blank", rel: "noreferrer", draggable: false, onClick: (click: { preventDefault(): void; stopPropagation(): void }) => openEvent(event, click) });
const dot = (color: string): CSSProperties => ({ backgroundColor: color });
const tint = (color: string, percent: number): CSSProperties => ({ backgroundColor: `color-mix(in srgb, ${color} ${percent}%, transparent)` });
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What an event element needs to move: the drag handler and its date button, or the read-only reason as hover text. */
function useMove(event: CalendarEventDto) {
  const move = useContext(Mover);
  if (!move) return { attributes: {}, date: null };
  if (event.readOnly) return { attributes: { title: readOnlyReason(event) ?? undefined, "data-read-only": event.readOnly }, date: null };
  return {
    attributes: { "data-movable": "", "data-event-day": eventDayKey(event), "data-event-start": event.start, "data-event-end": event.end, "data-event-all-day": event.allDay || undefined,
      onPointerDown: (pointer: ReactPointerEvent<HTMLElement>) => drag(event, pointer, move) },
    date: <EventDate event={event} move={move} />,
  };
}

/** A dragged event's landing slot on the schedule; ScheduleGrid draws it with the task drag's ghost. */
export type EventGhost = { start: Date; end: Date; title: string; color: string };
let gridGhost: EventGhost | null = null;
const ghostWatchers = new Set<() => void>();
const setGridGhost = (next: EventGhost | null) => { gridGhost = next; ghostWatchers.forEach(watcher => watcher()); };
const watchGhost = (watcher: () => void) => { ghostWatchers.add(watcher); return () => { ghostWatchers.delete(watcher); }; };
export const useEventGhost = () => useSyncExternalStore(watchGhost, () => gridGhost, () => null);

/** The neighbouring event rows' times, read from their data attributes. */
const timesOf = (row: HTMLElement | undefined) => row && { start: row.dataset.eventStart!, end: row.dataset.eventEnd!, allDay: row.dataset.eventAllDay !== undefined };

/** Where a drop at (x, y) puts the event: a schedule column, an all-day or month cell, or a list day between events. */
type Target = { drop: EventDrop; put?: (ghost: HTMLElement) => void };
function dropAt(self: HTMLElement, x: number, y: number, top: number): Target | null {
  const hit = document.elementFromPoint(x, y) as HTMLElement | null;
  // data-day: a schedule column; data-drop-day: an all-day or month cell (not the Plan sidebar's drop targets).
  const zone = hit?.closest<HTMLElement>("[data-day], [data-drop-day], section[id]");
  const key = zone?.dataset.day ?? zone?.dataset.dropDay ?? zone?.id ?? "";
  if (zone && DAY.test(key) && zone.tagName !== "SECTION") {
    // A block keeps its top edge where it was dragged; a row dropped on the grid starts at the pointer.
    if (zone.classList.contains("schedule-column")) return { drop: { kind: "grid", day: key, minutes: minutesForOffset(self.classList.contains("event-block") ? top : y - zone.getBoundingClientRect().top) } };
    return { drop: { kind: zone.classList.contains("all-day-cell") ? "allDay" : "month", day: key }, put: ghost => zone.append(ghost) };
  }
  // A list: Upcoming's day section, or the list the row is in (Today).
  const parent = self.parentElement, box = parent?.getBoundingClientRect();
  const list = zone?.tagName === "SECTION" && DAY.test(key) ? zone : box && y >= box.top && y <= box.bottom && x >= box.left && x <= box.right ? parent : null;
  if (!list) return null;
  const rows = [...list.querySelectorAll<HTMLElement>("[data-event-start]")].filter(row => row !== self);
  const middle = (row: HTMLElement) => { const rect = row.getBoundingClientRect(); return rect.top + rect.height / 2; };
  const before = rows.filter(row => middle(row) < y).at(-1), after = rows.find(row => middle(row) >= y);
  return { drop: { kind: "list", day: DAY.test(key) ? key : self.dataset.eventDay!, before: timesOf(before), after: timesOf(after) },
    put: ghost => after ? after.before(ghost) : before ? before.after(ghost) : list.append(ghost) };
}

/**
 * The drag preview at the target, like a task drag's: the schedule's dashed ghost
 * (ScheduleGrid), or a dashed row or chip where the event would land in a list or
 * cell, with its new time and its own duration. `null` clears it.
 */
let cellGhost: HTMLElement | null = null;
function preview(event: CalendarEventDto, target: Target | null) {
  cellGhost?.remove();
  cellGhost = null;
  const input = target && dropMove(event, target.drop);
  const placed = input ? movedEvent(event, input) : event;
  const start = new Date(placed.start), end = new Date(placed.end);
  setGridGhost(target?.drop.kind === "grid" ? { start, end, title: event.title, color: event.color } : null);
  if (!target?.put) return;
  const ghost = cellGhost = document.createElement("div");
  ghost.setAttribute("aria-hidden", "true");
  ghost.dataset.ghost = "";
  ghost.className = `${target.drop.kind === "month" ? "event-chip" : "event-row"} pointer-events-none border border-dashed border-primary shadow-popover`;
  const part = (className: string, text = "") => { const span = ghost.appendChild(document.createElement("span")); span.className = className; span.textContent = text; return span; };
  part(target.drop.kind === "month" ? "event-dot small" : "event-dot").style.backgroundColor = event.color;
  part("event-title", event.title);
  if (!placed.allDay) part("event-time", `${labels.time(start)}–${labels.time(end)}`);
  target.put(ghost);
}

/**
 * Drags an event element with the mouse or pen (a finger scrolls; the date button
 * moves it on touch). It follows the pointer; on release the drop becomes a move
 * by time (calendar.ts dropMove), and the click that ends a drag opens nothing.
 */
function drag(event: CalendarEventDto, pointer: ReactPointerEvent<HTMLElement>, move: EventMover) {
  // The date button, and presses in its (portalled) picker that bubble here through React, never drag.
  const target = pointer.target as HTMLElement;
  if (pointer.button !== 0 || pointer.pointerType === "touch" || !pointer.currentTarget.contains(target) || target.closest("[data-event-date]")) return;
  pointer.stopPropagation(); // not the schedule column's drag-to-create
  const self = pointer.currentTarget, x0 = pointer.clientX, y0 = pointer.clientY, top0 = self.offsetTop;
  let moved = false;
  const onMove = (next: PointerEvent) => {
    const dx = next.clientX - x0, dy = next.clientY - y0;
    if (!moved && Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
    moved = true;
    self.style.pointerEvents = "none"; // first, so the drop target under the pointer is not the event itself
    self.setAttribute("data-dragging", "");
    // Over a target it fades in place and the ghost shows where it lands (like a task block); elsewhere it follows the pointer.
    const target = dropAt(self, next.clientX, next.clientY, top0 + dy);
    preview(event, target);
    Object.assign(self.style, target ? { transform: "", opacity: "0.4", zIndex: "" } : { transform: `translate(${dx}px, ${dy}px)`, opacity: "", zIndex: "3" });
  };
  const onUp = (up: PointerEvent) => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    const drop = moved && up.type === "pointerup" ? dropAt(self, up.clientX, up.clientY, top0 + up.clientY - y0)?.drop : null;
    preview(event, null);
    Object.assign(self.style, { transform: "", pointerEvents: "", zIndex: "", opacity: "" });
    self.removeAttribute("data-dragging");
    if (!moved) return;
    const swallow = (click: MouseEvent) => { click.preventDefault(); click.stopPropagation(); };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));
    const input = drop && dropMove(event, drop);
    if (input) move(event, input);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

/** The event's date and time in the shared date picker (a popover; the phone's sheet). */
function EventDate({ event, move }: { event: CalendarEventDto; move: EventMover }) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const fields = eventFields(event);
  const label = event.allDay ? labels.monthDay(new Date(`${fields.date}T00:00`)) : `${labels.monthDay(new Date(event.start))} ${fields.start}–${fields.end}`;
  const change = (next: Partial<DateFields>) => { const input = pickedMove(event, next); if (input) move(event, input); };
  const name = `Change date of ${event.title}`;
  // data-scroll-row: the popover renders on the body, so a short block's overflow can't clip it.
  return <span className="event-date" data-event-date="" data-scroll-row="">
    {phone ? <button type="button" className="icon-button small" aria-label={name} onClick={() => setOpen(true)}><CalendarClock /></button>
      : <Popover label={name} triggerClassName="icon-button small" trigger={<CalendarClock />}>
        {close => <DatePicker popover fixed label={label} value={fields} onChange={change} close={close} />}
      </Popover>}
    {open && <DateSheet fixed label={label} value={fields} onChange={change} onClose={() => setOpen(false)} />}
  </span>;
}

/** Legacy EventRow: list sections and all-day rows. */
export function EventRow({ event }: { event: CalendarEventDto }) {
  const { attributes, date } = useMove(event);
  return <div className="event-row" data-event-id={event.id} {...attributes}>
    <a className="event-link" {...link(event)}>
      <span className="event-dot" style={dot(event.color)} />
      <span className="event-title">{event.title}</span>
      {!event.allDay && <span className="event-time">{labels.time(new Date(event.start))}–{labels.time(new Date(event.end))}</span>}
    </a>
    {date}
  </div>;
}

/** Legacy EventChip: month cells. */
export function EventChip({ event }: { event: CalendarEventDto }) {
  const { attributes } = useMove(event);
  return <div className="event-chip" style={tint(event.color, 20)} data-event-id={event.id} {...attributes}>
    <a className="event-link" {...link(event)}><span className="event-dot small" style={dot(event.color)} /><span className="event-title">{event.title}</span></a>
  </div>;
}

/** Legacy TimedEventBlock: schedule columns, placed like task blocks. */
export function EventBlock({ event, style }: { event: CalendarEventDto; style?: CSSProperties }) {
  const block = blockFor(event.start, event.end);
  const { attributes, date } = useMove(event);
  return <div className="event-block" style={{ top: block.top, height: block.height, borderColor: event.color, ...tint(event.color, 15), ...style }} data-event-id={event.id} {...attributes}>
    <a className="event-link" {...link(event)}><span className="timed-title">{event.title}</span><span className="timed-range">{labels.time(block.start)}–{labels.time(block.end)}</span></a>
    {date}
  </div>;
}

export interface CalendarActions {
  showEvents(accountId: string, showEvents: boolean): void;
  setVisible(accountId: string, calendar: CalendarVisibilityInput): void;
  resync(accountId: string): void;
  disconnect(accountId: string): void;
}

/** Legacy settings › Calendars: one card per linked Google account. `link` is the system-browser Google link button. */
export function CalendarSettings({ state, onRetry, actions, pending, error, link }: {
  state: ReadState<CalendarAccountDto[]>; onRetry: () => void; actions: CalendarActions;
  /** Account IDs with a write in flight (legacy disabled the card while pending). */
  pending: ReadonlySet<string>; error: string | null; link: ReactNode;
}) {
  let body: ReactNode;
  if (state.status === "pending") body = <CardsSkeleton rows={2} label="Loading calendars" />;
  else if (!state.data) body = <p className="error" role="alert">{state.error?.message ?? "Your calendars could not be loaded. Try again."} <button type="button" className="text-action" onClick={onRetry}>Try again</button></p>;
  else body = <>
    {state.data.length === 0 && <p className="setting-hint">No Google accounts connected yet. Sign in with Google to get started.</p>}
    {state.data.map(account => <AccountCard key={account.id} account={account} actions={actions} pending={pending.has(account.id)} link={link} />)}
  </>;
  return <section className="calendar-settings" aria-labelledby="calendars-title">
    <h2 id="calendars-title" className="settings-heading">Calendars</h2>
    {error && <p className="error" role="alert">{error}</p>}
    {body}
    <div className="calendar-link">
      <p className="setting-hint"><a className="text-action" {...helpLink("google-calendar")}>Find out how to show events from multiple accounts.</a></p>
      {link}
    </div>
  </section>;
}

function AccountCard({ account, actions, pending, link }: { account: CalendarAccountDto; actions: CalendarActions; pending: boolean; link: ReactNode }) {
  if (account.needsConsent) return <div className="calendar-card">
    <div className="calendar-card-head"><span className="calendar-email">{account.email}</span>{link}</div>
    <p className="calendar-hint">Grant calendar access to show this account&apos;s events.</p>
  </div>;
  return <div className="calendar-card" aria-busy={pending || undefined}>
    <div className="calendar-card-head">
      <span className="calendar-email">{account.email}</span>
      <span className="calendar-status"><span className={account.hasSyncError ? "status-dot error" : "status-dot"} />{account.hasSyncError ? "Error" : "Live"}</span>
      <span className="calendar-card-actions">
        <button type="button" className="button ghost small" disabled={pending} onClick={() => actions.resync(account.id)}>Resync</button>
        <button type="button" className="button destructive small" disabled={pending} onClick={() => actions.disconnect(account.id)}>Disconnect</button>
      </span>
    </div>
    <p className="calendar-hint">Resync if calendars aren&apos;t up-to-date.</p>
    <label className="calendar-show">
      <span><span className="setting-title">Show events in Today/Upcoming</span><span className="setting-hint">Events are shown in Today and Upcoming.</span></span>
      <input type="checkbox" role="switch" className="switch" checked={account.showEvents} disabled={pending} onChange={(event) => actions.showEvents(account.id, event.target.checked)} />
    </label>
    <ul className="calendar-list">
      {account.calendars.map(cal => <li key={cal.id}>
        <span className="event-dot" style={dot(cal.color)} /><span className="calendar-name">{cal.summary}</span>
        <button type="button" className="icon-button" disabled={pending} aria-pressed={cal.enabled} aria-label={cal.enabled ? `Hide ${cal.summary}` : `Show ${cal.summary}`}
          onClick={() => actions.setVisible(account.id, { googleCalendarId: cal.id, summary: cal.summary, color: cal.color, visible: !cal.enabled })}>
          {cal.enabled ? <Eye /> : <EyeOff />}
        </button>
      </li>)}
    </ul>
  </div>;
}
