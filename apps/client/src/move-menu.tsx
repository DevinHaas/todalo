// V, and the selection bar's "Move to…": where a task goes, after Todoist's menu. A search field, Inbox,
// then My Projects with each project's sections beneath it; the current place is ticked.
import { useContext, useEffect, useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, GalleryVertical, Hash, Inbox } from "lucide-react";
import type { Destination } from "./bulk";
import { ComposerChoices } from "./composer";
import { CHARCOAL } from "./metadata";
import { Popover, PopoverContent } from "./ui";
import { cn } from "./ui/lib/utils";

export interface MovePlace extends Destination { key: string; name: string; color?: string | null; nested: boolean }
type Choices = Pick<React.ContextType<typeof ComposerChoices>, "projects" | "sections">;

/** Inbox and its sections, then every open project and its sections; a project's name also matches its sections. */
export function movePlaces({ projects = [], sections = [] }: Choices, query = ""): MovePlace[] {
  const needle = query.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  return [{ id: null, name: "Inbox", color: null, archived: false }, ...projects].filter(project => !project.archived).flatMap(project => {
    const own = matches(project.name);
    const inside = sections.filter(section => section.projectId === project.id && (own || matches(section.name)));
    return !own && !inside.length ? [] : [
      { key: project.id ?? "inbox", name: project.name, color: project.color, nested: false, projectId: project.id, sectionId: null },
      ...inside.map(section => ({ key: section.id, name: section.name, nested: true, projectId: project.id, sectionId: section.id })),
    ];
  });
}

export function MoveMenu({ at, anchor, onPick, onClose }: { at: Destination | null; anchor: Element | null; onPick(place: Destination): void; onClose(): void }) {
  return <Popover open onOpenChange={open => { if (!open) onClose(); }}>
    {/* Focus goes back by hand: the row may be gone after the move. */}
    <PopoverContent anchor={anchor} align="start" finalFocus={false} aria-label="Move to" className="ui w-72 gap-0 overflow-hidden rounded-xl p-0">
      <MoveList at={at} onPick={onPick} />
    </PopoverContent>
  </Popover>;
}

export function MoveList({ at, onPick }: { at: Destination | null; onPick(place: Destination): void }) {
  const choices = useContext(ComposerChoices);
  const { owner } = choices;
  const id = useId();
  const [query, setQuery] = useState("");
  const places = movePlaces(choices, query);
  const isHere = (place: MovePlace) => Boolean(at && at.projectId === place.projectId && (at.sectionId ?? null) === place.sectionId);
  // Opens on the current place; typing goes to the first match.
  const [active, setActive] = useState<string | null>(null);
  const index = Math.max(0, places.findIndex(place => active ? place.key === active : !query && isHere(place)));
  const current = places[index];
  const optionId = (key: string) => `${id}-${key}`;
  useEffect(() => { if (current) document.getElementById(optionId(current.key))?.scrollIntoView?.({ block: "nearest" }); }, [current?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step) { event.preventDefault(); setActive(places[Math.max(0, Math.min(places.length - 1, index + step))]?.key ?? null); }
    else if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); if (current) onPick({ projectId: current.projectId, sectionId: current.sectionId }); }
  };
  const option = (place: MovePlace, icon: ReactNode) => <div key={place.key} id={optionId(place.key)} role="option" aria-selected={place === current} aria-current={isHere(place) || undefined}
    onMouseMove={() => { if (place !== current) setActive(place.key); }} onClick={() => onPick({ projectId: place.projectId, sectionId: place.sectionId })}
    className={cn("flex min-h-control cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-foreground [&>svg]:size-4 [&>svg]:shrink-0", place.nested && "pl-8 [&>svg:first-child]:text-muted-foreground", place === current && "bg-accent")}>
    {icon}<span className="min-w-0 flex-1 truncate">{place.name}</span>{isHere(place) && <Check aria-label="Current" />}
  </div>;
  const inbox = places.filter(place => place.projectId === null), projects = places.filter(place => place.projectId !== null);
  const list = (group: MovePlace[]) => group.map(place => option(place, place.nested ? <GalleryVertical /> : place.projectId ? <Hash style={{ color: place.color ?? CHARCOAL }} /> : <Inbox />));
  return <>
    <input autoFocus role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={`${id}-list`} aria-activedescendant={current && optionId(current.key)}
      aria-label="Type a project name" placeholder="Type a project name" autoComplete="off" spellCheck={false} value={query} onKeyDown={onKeyDown}
      onChange={event => { setQuery(event.target.value); setActive(null); }}
      className="h-10 w-full shrink-0 border-0 border-b border-border bg-transparent px-3 text-sm text-foreground shadow-none outline-none placeholder:text-muted-foreground" />
    <div id={`${id}-list`} role="listbox" aria-label="Projects and sections" className="scrollbar-subtle max-h-80 overflow-y-auto p-1">
      {list(inbox)}
      {projects.length > 0 && <div role="group" aria-label="My Projects">
        <div className="flex min-h-control items-center gap-2 px-2 text-sm font-semibold text-foreground" aria-hidden="true">
          {owner && (owner.image ? <img className="size-5 rounded-full object-cover" src={owner.image} alt="" referrerPolicy="no-referrer" />
            : <span className="grid size-5 place-items-center rounded-full bg-muted text-xs text-muted-foreground">{owner.name.slice(0, 1).toUpperCase() || "?"}</span>)}
          My Projects
        </div>
        {list(projects)}
      </div>}
      {!places.length && <p className="m-0 px-2 py-4 text-center text-sm text-muted-foreground">No project matches.</p>}
    </div>
  </>;
}
