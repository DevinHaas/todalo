// The Date picker, after Todoist's: the current date, quick picks, a scrolling run of months (past days dimmed,
// today in the today colour, the picked day filled) and Time / Repeat at the foot. The phone shows it in a
// bottom sheet (DateSheet); the desktop date chip in a popover, with a month header and ‹ ○ › nav.
// Every pick saves at once; a quick pick closes it, a calendar day keeps the phone sheet open for the time.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Ban, CalendarArrowUp, CalendarCheck, ChevronLeft, ChevronRight, ChevronsUpDown, Circle, Clock, Repeat, Sofa, Sun, X } from "lucide-react";
import { PhoneSheet } from "./phone-sheet";
import { quickDates } from "./quick-add";
import { dateInputValue, localInstant, repeatChoice, repeatLabel, repeatPresets, type RecurrenceDto, type RepeatChoice } from "./tasks";
import type { Option } from "./popover";

export const repeatNames: Record<Exclude<RepeatChoice, "custom">, string> = { none: "Does not repeat", daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
export const repeatOptions: Option<RepeatChoice>[] = (Object.keys(repeatNames) as (keyof typeof repeatNames)[]).map(value => ({ value, label: repeatNames[value] }));
/** A picked calendar day (local midnight) as the `<input type="date">` value the draft keeps. */
export const dayValue = (date: Date) => dateInputValue(date.toISOString());

export type DateFields = { date: string; start: string; end: string; recurrence: RecurrenceDto | null };

const quickIcons: Record<string, typeof Sun> = { Today: CalendarCheck, Tomorrow: Sun, "This weekend": Sofa, "Next week": CalendarArrowUp };
const weekdays = ["M", "T", "W", "T", "F", "S", "S"];
const monthYear = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
const monthOnly = new Intl.DateTimeFormat("en-US", { month: "short" });
const dayName = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const MONTHS = 12;

/**
 * Enter in one of the picker's fields (the time inputs) confirms it and closes the picker. Without this
 * the desktop popover, which renders inside the composer's form, let Enter submit the task (implicit
 * submission) and the popover stayed open over the next, empty draft. Buttons keep Enter as a click.
 */
export const confirmOnEnter = (close: () => void) => (event: KeyboardEvent) => {
  if (event.key !== "Enter" || (event.target as HTMLElement).tagName !== "INPUT") return;
  event.preventDefault(); event.stopPropagation(); close();
};

export function DateSheet({ value, label, onChange, onClose, fixed }: {
  value: DateFields; label: string; onChange(change: Partial<DateFields>): void; onClose(): void; fixed?: boolean;
}) {
  return <PhoneSheet title="Date" done onClose={onClose}>{close => <DatePicker value={value} label={label} onChange={onChange} close={close} fixed={fixed} />}</PhoneSheet>;
}

export function DatePicker({ value, label, onChange, close, popover, onCustom, fixed }: {
  value: DateFields; label: string; onChange(change: Partial<DateFields>): void; close(): void;
  /** Desktop: a month header with ‹ ○ ›, framed Time / Repeat buttons, and a picked day closes it. */
  popover?: boolean;
  /** Adds "Custom…" to Repeat. */
  onCustom?(): void;
  /** A calendar event: always dated and never repeated here, so no "No date" and no Repeat. */
  fixed?: boolean;
}) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const picked = value.date ? new Date(localInstant(value.date)) : undefined;
  const first = picked && picked < today ? new Date(picked.getFullYear(), picked.getMonth(), 1) : new Date(today.getFullYear(), today.getMonth(), 1);
  const months = Array.from({ length: MONTHS }, (_, index) => new Date(first.getFullYear(), first.getMonth() + index, 1));
  const scroller = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);
  const sections = () => [...scroller.current?.querySelectorAll<HTMLElement>("section[data-month]") ?? []];
  // Sections sit under the pinned weekday row; the scroller is their offsetParent (position: relative).
  const pinned = () => scroller.current?.querySelector<HTMLElement>(".date-sheet-weekdays")?.offsetHeight ?? 0;
  const scrollTo = (index: number, behavior: ScrollBehavior = "smooth") => {
    const section = sections()[index];
    if (section && scroller.current) scroller.current.scrollTo({ top: section.offsetTop - pinned(), behavior });
  };
  const monthIndex = (date: Date) => (date.getFullYear() - first.getFullYear()) * 12 + date.getMonth() - first.getMonth();
  // Open on the picked day's month (or this one), not on an older overdue month above it.
  useEffect(() => { scrollTo(monthIndex(picked && picked >= today ? picked : today), "instant"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    const top = (scroller.current?.scrollTop ?? 0) + pinned() + 1;
    setShown(Math.max(0, sections().filter(section => section.offsetTop <= top).length - 1));
  };
  const choice = repeatChoice(value.recurrence);
  const repeats = choice === "custom" && value.recurrence ? [...repeatOptions, { value: "custom" as const, label: repeatLabel(value.recurrence) }]
    : onCustom ? [...repeatOptions, { value: "custom" as const, label: "Custom…" }] : repeatOptions;
  const pick = (date: Date) => { onChange({ date: dayValue(date) }); close(); };
  const setStart = (start: string) => onChange(start ? { date: value.date || dayValue(today), start } : { start: "", end: "" });
  // No time yet: an "Add time" button, not an empty native field (WebKit draws one like a value).
  const [timing, setTiming] = useState(false);

  return <div className="date-picker" data-popover={popover || undefined} onKeyDown={confirmOnEnter(close)}>
    <p className="date-sheet-value" data-empty={!value.date || undefined}>{value.date ? label : "No date"}</p>
    <ul className="sheet-group date-sheet-quick">
      {quickDates().filter(quick => quick.label !== "Later this week").map(quick => {
        const Icon = quickIcons[quick.label] ?? CalendarCheck;
        return <li key={quick.label}><button type="button" className="sheet-row" data-quick={quick.label} onClick={() => pick(quick.date)}>
          <Icon /><span className="sheet-row-name">{quick.label}</span><span className="sheet-row-value">{quick.day}</span>
        </button></li>;
      })}
      {value.date && !fixed && <li><button type="button" className="sheet-row" onClick={() => { onChange({ date: "", start: "", end: "" }); close(); }}>
        <Ban /><span className="sheet-row-name">No date</span>
      </button></li>}
    </ul>
    {popover && <div className="date-sheet-head">
      <strong role="status">{monthYear.format(months[shown])}</strong>
      <button type="button" className="icon-button small" aria-label="Previous month" disabled={shown === 0} onClick={() => scrollTo(shown - 1)}><ChevronLeft /></button>
      <button type="button" className="icon-button small" aria-label="This month" onClick={() => scrollTo(monthIndex(today))}><Circle /></button>
      <button type="button" className="icon-button small" aria-label="Next month" disabled={shown === MONTHS - 1} onClick={() => scrollTo(shown + 1)}><ChevronRight /></button>
    </div>}
    <div className="date-sheet-months" ref={scroller} onScroll={onScroll} role="group" aria-label="Calendar">
      <div className="date-sheet-weekdays" aria-hidden="true">{weekdays.map((day, index) => <span key={index}>{day}</span>)}</div>
      {months.map(month => {
        const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
        return <section key={month.getTime()} data-month={`${month.getFullYear()}-${month.getMonth()}`} aria-label={monthYear.format(month)}>
          <h3>{month.getFullYear() === today.getFullYear() ? monthOnly.format(month) : monthYear.format(month)}</h3>
          <div className="date-sheet-days">
            {Array.from({ length: (month.getDay() + 6) % 7 }, (_, index) => <span key={`blank-${index}`} />)}
            {Array.from({ length: count }, (_, index) => {
              const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
              return <button key={index} type="button" aria-label={dayName.format(date)} aria-pressed={picked?.getTime() === date.getTime()}
                data-today={date.getTime() === today.getTime() || undefined} data-past={date < today || undefined}
                onClick={() => popover ? pick(date) : onChange({ date: dayValue(date) })}>{index + 1}</button>;
            })}
          </div>
        </section>;
      })}
    </div>
    <ul className="sheet-group date-sheet-foot">
      {popover ? <li><div className="date-time">
        <Clock />
        {value.start || timing ? <input type="time" aria-label="Start time" autoFocus={!value.start} value={value.start} onChange={(event) => setStart(event.target.value)} />
          : <button type="button" className="date-time-add" onClick={() => setTiming(true)}>Add time</button>}
        {value.start && <><span>–</span><input type="time" aria-label="End time" value={value.end} onChange={(event) => onChange({ end: event.target.value })} />
          <button type="button" className="icon-button small" aria-label="Clear time" onClick={() => { setTiming(false); setStart(""); }}><X /></button></>}
      </div></li> : <>
        <li><TimeRow label="Time" icon={<Clock />} value={value.start} onCommit={setStart} /></li>
        {value.start && <li><TimeRow label="Ends" value={value.end} onCommit={(end) => onChange({ end })} /></li>}
      </>}
      {!fixed && <li><label className="sheet-row"><Repeat /><span className="sheet-row-name">Repeat</span>
        <span className="sheet-row-value">{choice === "none" ? "None" : repeats.find(option => option.value === choice)?.label}</span><ChevronsUpDown className="sheet-row-chevron" />
        <select className="sheet-row-select" aria-label="Repeat" data-field="repeat" value={choice}
          onChange={(event) => { const next = event.target.value as RepeatChoice; if (next === "custom") onCustom?.(); else onChange({ recurrence: next === "none" ? null : repeatPresets[next] }); }}>
          {repeats.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label></li>}
    </ul>
  </div>;
}

/** A row over a native time picker; saved when the picker closes (blur) or on Enter (before confirmOnEnter closes the sheet), not on every wheel turn. */
function TimeRow({ label, icon, value, onCommit }: { label: string; icon?: ReactNode; value: string; onCommit(value: string): void }) {
  const [time, setTime] = useState(value);
  useEffect(() => setTime(value), [value]);
  return <label className="sheet-row" data-nested={icon ? undefined : ""}>{icon}<span className="sheet-row-name">{label}</span>
    <span className="sheet-row-value">{time || "None"}</span>
    <input type="time" className="sheet-row-select" aria-label={label} value={time} onChange={(event) => setTime(event.target.value)}
      onBlur={() => { if (time !== value) onCommit(time); }} onKeyDown={(event) => { if (event.key === "Enter" && time !== value) onCommit(time); }} />
  </label>;
}
