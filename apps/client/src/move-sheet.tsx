// The phone's Move To… sheet (the task sheet's "Move to" chip), after Todoist's: a search field,
// Inbox, then My Projects with each project's sections indented beneath it; the current place is ticked.
import { Fragment, useState, type ReactNode } from "react";
import { Check, Hash, Inbox, Rows2, Search } from "lucide-react";
import type { SectionDto } from "../../../packages/server/src/project-dto";
import { CHARCOAL } from "./metadata";
import { PhoneSheet } from "./phone-sheet";

export interface MoveSlots {
  sections: SectionDto[];
  owner: { name: string; image: string | null };
}

export function MoveSheet({ at, projects, slots, onPick, onClose }: {
  at: { projectId: string | null; sectionId: string | null };
  projects: { id: string; name: string; color?: string | null }[];
  slots: MoveSlots;
  onPick(projectId: string | null, sectionId: string | null): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const { owner } = slots;
  return <PhoneSheet title="Move To…" onClose={onClose}>{close => {
    const row = (key: string, icon: ReactNode, name: string, current: boolean, place: [string | null, string | null], nested = false) =>
      <li key={key}><button type="button" className="sheet-row" data-nested={nested || undefined} aria-current={current || undefined} onClick={() => { onPick(...place); close(); }}>
        {icon}<span className="sheet-row-name">{name}</span>{current && <Check className="move-tick" aria-label="Current" />}
      </button></li>;
    const groups = projects.map(project => {
      const sections = slots.sections.filter(section => section.projectId === project.id && (matches(project.name) || matches(section.name)));
      if (!matches(project.name) && !sections.length) return null;
      return <Fragment key={project.id}>
        {row(project.id, <Hash style={{ color: project.color ?? CHARCOAL }} />, project.name, at.projectId === project.id && !at.sectionId, [project.id, null])}
        {sections.map(section => row(section.id, <Rows2 />, section.name, at.sectionId === section.id, [project.id, section.id], true))}
      </Fragment>;
    }).filter(Boolean);
    const inboxSections = slots.sections.filter(section => section.projectId === null && (matches("Inbox") || matches(section.name)));
    return <>
      <label className="move-search"><Search aria-hidden="true" />
        <input type="search" placeholder="Type a project or section" aria-label="Search projects and sections" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {(matches("Inbox") || inboxSections.length > 0) && <ul className="sheet-group">
        {row("inbox", <Inbox />, "Inbox", at.projectId === null && !at.sectionId, [null, null])}
        {inboxSections.map(section => row(section.id, <Rows2 />, section.name, at.sectionId === section.id, [null, section.id], true))}
      </ul>}
      {groups.length > 0 && <>
        <h3 className="sheet-group-title">
          {owner.image ? <img className="avatar" src={owner.image} alt="" referrerPolicy="no-referrer" /> : <span className="avatar" aria-hidden="true">{owner.name.slice(0, 1).toUpperCase() || "?"}</span>}
          My Projects
        </h3>
        <ul className="sheet-group">{groups}</ul>
      </>}
      {!groups.length && !matches("Inbox") && !inboxSections.length && <p className="move-empty">Nothing matches “{query.trim()}”.</p>}
    </>;
  }}</PhoneSheet>;
}
