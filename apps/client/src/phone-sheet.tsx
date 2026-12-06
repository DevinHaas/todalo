// A phone bottom sheet for pickers (Move To…, Display), after Todoist's: round × and an optional red ✓,
// a centred title, content in rounded cards. A pull on its header closes it (sheet-drag.ts).
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { useSheetDrag } from "./sheet-drag";

export function PhoneSheet({ title, done, onClose, children }: {
  title: string;
  /** Shows the red ✓ (changes apply as they are made, so it closes too). */
  done?: boolean;
  onClose(): void;
  /** `close` slides the sheet away before `onClose` unmounts it. */
  children(close: () => void): ReactNode;
}) {
  const { ref, close, handlers } = useSheetDrag<HTMLDivElement>(onClose, ".phone-sheet-grab, .phone-sheet-head");
  // On <body>: an opener that moves (the task sheet's drag, the toolbar's glass) would carry a fixed child along.
  return createPortal(<div className="dialog-backdrop phone-sheet-backdrop" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div role="dialog" aria-modal="true" aria-label={title} className="phone-sheet" tabIndex={-1} ref={ref} {...handlers}
      // Stopped here: React bubbles a portal's events to its opener (the task sheet), whose Escape would close it too.
      onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") close(); }}>
      <div className="phone-sheet-grab" aria-hidden="true" />
      <header className="phone-sheet-head">
        <button type="button" className="sheet-round" aria-label="Close" onClick={close}><X /></button>
        <h2>{title}</h2>
        {done ? <button type="button" className="sheet-round sheet-confirm" data-ready="" aria-label="Done" onClick={close}><Check /></button> : <span aria-hidden="true" />}
      </header>
      <div className="phone-sheet-body">{children(close)}</div>
    </div>
  </div>, document.body);
}
