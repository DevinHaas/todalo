// The phone's Display sheet (the page's ••• button), after Todoist's: the layouts as little phone
// screens, Completed tasks, then Sort and Filter as rows that open the system picker. Changes apply at once.
import type { ReactNode } from "react";
import { ChevronRight, ListChecks } from "lucide-react";
import { PhoneSheet } from "./phone-sheet";

type Choices = readonly (readonly [string, string])[];
export interface DisplaySheetRow { title: string; value: string; choices: Choices; onChange(value: string): void }

/** A layout drawn as a phone screen: rows, columns, a month grid or a table. */
function LayoutGlyph({ layout }: { layout: string }) {
  const content: Record<string, ReactNode> = {
    list: [0, 1, 2, 3].map(row => <g key={row}><circle cx="9" cy={13 + row * 7} r="1.6" /><path d={`M13 ${13 + row * 7}h11`} /></g>),
    board: [[7, 16], [14, 24], [21, 11]].map(([x, height]) => <rect key={x} x={x} y="9" width="4.5" height={height} rx="1.5" />),
    calendar: <><path d="M7 11h18" />{[0, 1, 2, 3].map(row => [0, 1, 2].map(column => <circle key={`${row}${column}`} cx={10 + column * 6} cy={17 + row * 6} r="1.4" />))}</>,
    table: <><rect x="7" y="9" width="18" height="28" rx="1.5" /><path d="M7 16h18M7 23h18M7 30h18M14 9v28" /></>,
  };
  return <svg viewBox="0 0 32 46" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <rect x="1.5" y="1.5" width="29" height="43" rx="6" />
    <g className="layout-glyph-content">{content[layout]}</g>
  </svg>;
}

/** A row showing its value; the transparent <select> over it opens the system picker. */
function PickRow({ row }: { row: DisplaySheetRow }) {
  const current = row.choices.find(([value]) => value === row.value)?.[1] ?? row.value;
  return <label className="sheet-row">
    <span className="sheet-row-name">{row.title}</span><span className="sheet-row-value">{current}</span><ChevronRight className="sheet-row-chevron" />
    <select className="sheet-row-select" aria-label={row.title} value={row.value} onChange={(event) => row.onChange(event.target.value)}>
      {row.choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
  </label>;
}

export function DisplaySheet({ layouts, layout, onLayout, layoutRows = [], showCompleted, onShowCompleted, sort, filter, onSelectTasks, onClose }: {
  layouts: Choices; layout: string; onLayout(layout: string): void;
  /** Under the layouts (the calendar's week or month). */
  layoutRows?: DisplaySheetRow[];
  showCompleted: boolean; onShowCompleted(show: boolean): void;
  sort: DisplaySheetRow[]; filter: DisplaySheetRow[];
  /** Todoist keeps Select in this menu, not on the page (list layouts). */
  onSelectTasks?: () => void;
  onClose(): void;
}) {
  const group = (title: string, rows: DisplaySheetRow[]) => rows.length > 0 && <>
    <h3 className="sheet-group-title">{title}</h3>
    <ul className="sheet-group">{rows.map(row => <li key={row.title}><PickRow row={row} /></li>)}</ul>
  </>;
  return <PhoneSheet title="Display" done onClose={onClose}>{close => <>
    <h3 className="sheet-group-title">Layout</h3>
    <ul className="sheet-group">
      <li className="layout-picks" role="radiogroup" aria-label="Layout">
        {layouts.map(([value, label]) => <button key={value} type="button" role="radio" aria-checked={layout === value} className="layout-pick" onClick={() => onLayout(value)}>
          <LayoutGlyph layout={value} /><span>{label}</span>
        </button>)}
      </li>
      {layoutRows.map(row => <li key={row.title}><PickRow row={row} /></li>)}
      <li><label className="sheet-row"><span className="sheet-row-name">Completed tasks</span>
        <input type="checkbox" role="switch" className="sheet-switch" checked={showCompleted} onChange={(event) => onShowCompleted(event.target.checked)} />
      </label></li>
      {onSelectTasks && <li><button type="button" className="sheet-row" data-selection-start onClick={() => { close(); onSelectTasks(); }}>
        <span className="sheet-row-name">Select tasks</span><ListChecks className="sheet-row-chevron" />
      </button></li>}
    </ul>
    {group("Sort", sort)}
    {group("Filter", filter)}
  </>}</PhoneSheet>;
}
