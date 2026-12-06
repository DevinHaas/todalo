// The phone task sheet's Date drawer, after Todoist's: the current date, quick picks, a scrolling run of
// months (past days dimmed, today in the today colour, the picked day filled) and Time / Repeat rows.
// Every pick saves at once; a picked day closes the drawer.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Ban, CalendarArrowUp, CalendarCheck, ChevronsUpDown, Clock, Repeat, Sofa, Sun } from "lucide-react";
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
const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });
const dayName = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const MONTHS = 12;

export function DateSheet({ value, label, onChange, onClose }: {
  value: DateFields; label: string; onChange(change: Partial<DateFields>): void; onClose(): void;
}) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const picked = value.date ? new Date(localInstant(value.date)) : undefined;
  const first = picked && picked < today ? new Date(picked.getFullYear(), picked.getMonth(), 1) : new Date(today.getFullYear(), today.getMonth(), 1);
  const months = Array.from({ length: MONTHS }, (_, index) => new Date(first.getFullYear(), first.getMonth() + index, 1));
  const scroller = useRef<HTMLDivElement>(null);
  // Open on the picked day's month (or this one), not on an older overdue month above it.
  useEffect(() => {
    const at = picked && picked >= today ? picked : today;
    const month = scroller.current?.querySelector<HTMLElement>(`[data-month="${at.getFullYear()}-${at.getMonth()}"]`);
    if (month && scroller.current) scroller.current.scrollTop = month.offsetTop - scroller.current.offsetTop - 28;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const choice = repeatChoice(value.recurrence);
  const repeats = choice === "custom" && value.recurrence ? [...repeatOptions, { value: "custom" as const, label: repeatLabel(value.recurrence) }] : repeatOptions;
  const pickDay = (date: Date, close: () => void) => { onChange({ date: dayValue(date) }); close(); };

  return <PhoneSheet title="Date" done onClose={onClose}>{close => <>
    <p className="date-sheet-value" data-empty={!value.date || undefined}>{value.date ? label : "No date"}</p>
    <ul className="sheet-group">
      {quickDates().filter(quick => quick.label !== "Later this week").map(quick => {
        const Icon = quickIcons[quick.label] ?? CalendarCheck;
        return <li key={quick.label}><button type="button" className="sheet-row" data-quick={quick.label} onClick={() => pickDay(quick.date, close)}>
          <Icon /><span className="sheet-row-name">{quick.label}</span><span className="sheet-row-value">{quick.day}</span>
        </button></li>;
      })}
      {value.date && <li><button type="button" className="sheet-row" onClick={() => { onChange({ date: "", start: "", end: "" }); close(); }}>
        <Ban /><span className="sheet-row-name">No date</span>
      </button></li>}
    </ul>
    <div className="date-sheet-months" ref={scroller} role="group" aria-label="Calendar">
      <div className="date-sheet-weekdays" aria-hidden="true">{weekdays.map((day, index) => <span key={index}>{day}</span>)}</div>
      {months.map(month => {
        const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
        return <section key={month.getTime()} data-month={`${month.getFullYear()}-${month.getMonth()}`} aria-label={monthName.format(month)}>
          <h3>{monthName.format(month)}</h3>
          <div className="date-sheet-days">
            {Array.from({ length: (month.getDay() + 6) % 7 }, (_, index) => <span key={`blank-${index}`} />)}
            {Array.from({ length: count }, (_, index) => {
              const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
              return <button key={index} type="button" aria-label={dayName.format(date)} aria-pressed={picked?.getTime() === date.getTime()}
                data-today={date.getTime() === today.getTime() || undefined} data-past={date < today || undefined} onClick={() => pickDay(date, close)}>{index + 1}</button>;
            })}
          </div>
        </section>;
      })}
    </div>
    <ul className="sheet-group">
      <li><TimeRow label="Time" icon={<Clock />} value={value.start} onCommit={(start) => onChange(start ? { date: value.date || dayValue(today), start } : { start: "", end: "" })} /></li>
      {value.start && <li><TimeRow label="Ends" value={value.end} onCommit={(end) => onChange({ end })} /></li>}
      <li><label className="sheet-row"><Repeat /><span className="sheet-row-name">Repeat</span>
        <span className="sheet-row-value">{choice === "none" ? "None" : repeats.find(option => option.value === choice)?.label}</span><ChevronsUpDown className="sheet-row-chevron" />
        <select className="sheet-row-select" aria-label="Repeat" data-field="repeat" value={choice}
          onChange={(event) => { const next = event.target.value as RepeatChoice; if (next !== "custom") onChange({ recurrence: next === "none" ? null : repeatPresets[next] }); }}>
          {repeats.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label></li>
    </ul>
  </>}</PhoneSheet>;
}

/** A row over a native time picker; saved when the picker closes (blur), not on every wheel turn. */
function TimeRow({ label, icon, value, onCommit }: { label: string; icon?: ReactNode; value: string; onCommit(value: string): void }) {
  const [time, setTime] = useState(value);
  useEffect(() => setTime(value), [value]);
  return <label className="sheet-row" data-nested={icon ? undefined : ""}>{icon}<span className="sheet-row-name">{label}</span>
    <span className="sheet-row-value">{time || "None"}</span>
    <input type="time" className="sheet-row-select" aria-label={label} value={time} onChange={(event) => setTime(event.target.value)}
      onBlur={() => { if (time !== value) onCommit(time); }} />
  </label>;
}
