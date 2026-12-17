import { Fragment, useEffect, useMemo, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ArrowRight, Circle, CircleCheck, Command, Hash, ListTree, Search, X } from "lucide-react";
import { rankCommands, type ClientCommandId, type PaletteCommand } from "./keyboard";
import { ShortcutKeys } from "./keyboard-views";
import { cn } from "./ui";
import { Link } from "react-router";
import { completedByDay, type TaskDto } from "./tasks";
import { Failure, TaskRow, type ReadState, type RowActions } from "./views";
import { CollectionBody, type CollectionSlots } from "./metadata-views";
import { matchFindItems, type FindItem, type SearchDto } from "./search";
import { releaseFocus } from "./software-keyboard";
import { LinesSkeleton, TaskListSkeleton } from "./skeletons";

type FindRow = { key: string; group: string; label: string; where?: string; icon: ReactNode; keys?: string[]; muted?: boolean; run: () => void };
/** Commands whose name contains the query; only when none does, the fuzzy matches (so "wo" lists Work, not every scattered w…o). */
const matchCommands = (commands: PaletteCommand[], query: string) => {
  const q = query.trim().toLocaleLowerCase();
  const plain = commands.filter(command => commandLabel(command).toLocaleLowerCase().includes(q));
  return (plain.length ? rankCommands(plain, query) : rankCommands(commands, query)).slice(0, 8);
};
const commandLabel = (command: PaletteCommand) => command.name.replace(/^[^:]+: /, "");
const kindIcon = (item: FindItem) => item.kind === "Project" ? <Hash /> : item.kind === "Section" ? <ListTree /> : item.done ? <CircleCheck /> : <Circle />;

/**
 * ⌘K: one bar to find anything and do anything. Before typing it lists recent
 * commands, navigation, projects and every other command; typing matches tasks
 * (with where they live), projects, sections and commands. Arrows move, Enter
 * opens, Escape closes. `sectionsOnly` is "Navigate sections" (no commands).
 */
export function QuickFindDialog({ state, onRetry, sectionsOnly = false, commands = [], recent = [], bindings, onCommand, onOpen, onClose }: {
  state: ReadState<{ items: FindItem[] }>; onRetry: () => void; sectionsOnly?: boolean;
  commands?: PaletteCommand[]; recent?: string[]; bindings?: (id: string) => string[]; onCommand?: (id: ClientCommandId) => void;
  onOpen: (href: string) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const items = state.data?.items ?? [];
  const typed = query.trim() !== "";
  const go = (href: string) => { onClose(); onOpen(href); };
  const itemRow = (group: string) => (item: FindItem): FindRow => ({ key: `${item.kind}-${item.id}`, group, label: item.title, where: item.where, icon: kindIcon(item), muted: item.done, run: () => go(item.href) });
  const commandRow = (group: string) => (command: PaletteCommand): FindRow => ({ key: `command-${group}-${command.id}`, group, label: commandLabel(command),
    icon: command.group === "Navigation" ? <ArrowRight /> : <Command />, keys: bindings?.(command.id), run: () => onCommand?.(command.id) });
  const rows: FindRow[] = useMemo(() => {
    if (sectionsOnly) return matchFindItems(items, query, true).map(itemRow("Sections"));
    if (typed) {
      const found = matchFindItems(items, query);
      return [
        ...found.filter(item => item.kind === "Task").map(itemRow("Tasks")),
        ...found.filter(item => item.kind === "Project").map(itemRow("Projects")),
        ...found.filter(item => item.kind === "Section").map(itemRow("Sections")),
        ...matchCommands(commands, query).map(commandRow("Commands")),
        { key: "search-all", group: "", label: `Search all tasks for “${query.trim()}”`, icon: <Search />, run: () => go(`/search?q=${encodeURIComponent(query)}`) },
      ];
    }
    const byId = new Map(commands.map(command => [command.id, command]));
    const recentCommands = recent.flatMap(id => byId.get(id as ClientCommandId) ?? []);
    const groups = [...new Set(commands.map(command => command.group))].sort((a, b) => Number(b === "Navigation") - Number(a === "Navigation"));
    return [
      ...recentCommands.map(commandRow("Recent")),
      ...groups.flatMap(group => [
        ...commands.filter(command => command.group === group).map(commandRow(group)),
        // Projects right after navigation: they are places to go, too.
        ...group === "Navigation" ? items.filter(item => item.kind === "Project").map(itemRow("Projects")) : [],
      ]),
      ...!commands.length ? items.filter(item => item.kind === "Project").map(itemRow("Projects")) : [],
    ];
  }, [items, query, typed, sectionsOnly, commands, recent, bindings]); // eslint-disable-line react-hooks/exhaustive-deps
  const index = Math.max(0, Math.min(active, rows.length - 1));
  const current = rows[index];
  const optionId = (key: string) => `find-${key.replace(/\W/g, "-")}`;
  useEffect(() => { if (current) document.getElementById(optionId(current.key))?.scrollIntoView?.({ block: "nearest" }); }, [current?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const step = event.key === "ArrowDown" || (event.ctrlKey && event.key === "n") ? 1 : event.key === "ArrowUp" || (event.ctrlKey && event.key === "p") ? -1 : 0;
    if (step) { event.preventDefault(); setActive((index + step + rows.length) % Math.max(rows.length, 1)); }
    else if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); current?.run(); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
  };
  const loading = state.status === "pending" && (typed || sectionsOnly);
  return <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh] dark:bg-black/60" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div role="dialog" aria-modal="true" aria-label={sectionsOnly ? "Navigate sections" : "Search or run a command"} onKeyDown={onKeyDown} data-region="quick-find"
      className="flex max-h-[70vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl">
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input ref={releaseFocus} autoFocus role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="find-list"
          aria-activedescendant={current ? optionId(current.key) : undefined}
          aria-label={sectionsOnly ? "Search sections" : "Search tasks, projects, sections and commands"}
          placeholder={sectionsOnly ? "Search sections…" : "Search or type a command…"} autoComplete="off" spellCheck={false} value={query}
          onChange={(event) => { setQuery(event.target.value); setActive(0); }}
          className="h-8 min-w-0 flex-1 border-0 bg-transparent p-0 text-lg text-foreground shadow-none outline-none placeholder:text-muted-foreground" />
        <button type="button" aria-label="Close" onClick={onClose}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-muted p-0 text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
      </div>
      {loading ? <div className="p-3"><LinesSkeleton rows={4} label="Searching" /></div>
        : state.status === "error" && !state.data && (typed || sectionsOnly) ? <div className="p-3"><Failure error={state.error} onRetry={onRetry} /></div>
        : <ul id="find-list" role="listbox" aria-label="Results" className="m-0 min-h-0 list-none overflow-y-auto p-1.5">
          {rows.map((row, position) => <Fragment key={row.key}>
            {row.group && row.group !== rows[position - 1]?.group && <li role="presentation" className="px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground first:pt-1.5">{row.group}</li>}
            <li id={optionId(row.key)} role="option" aria-selected={position === index}
              onMouseMove={() => { if (position !== index) setActive(position); }} onClick={row.run}
              className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-foreground [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground", position === index && "bg-accent")}>
              {row.icon}
              <span className={cn("min-w-0 flex-1 truncate", row.muted && "text-muted-foreground line-through")}>{row.label}</span>
              {row.where && <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{row.where}</span>}
              {row.keys && row.keys.length > 0 && <ShortcutKeys bindings={row.keys} />}
            </li>
          </Fragment>)}
          {!rows.length && <li role="presentation" className="px-3 py-6 text-center text-sm text-muted-foreground">No results.</li>}
        </ul>}
      <div className="flex items-center gap-4 border-t border-border px-4 py-2 text-xs text-muted-foreground max-md:hidden" aria-hidden="true">
        <span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>↵</kbd> to open</span><span><kbd>esc</kbd> to close</span>
      </div>
    </div>
  </div>;
}

/** Legacy /search page: the query form, the result count and the matching tasks. */
export function SearchView({ query, state, onSearch, onRetry, ...slots }: CollectionSlots & {
  query: string; state: ReadState<SearchDto>; onSearch: (query: string) => void; onRetry: () => void;
}) {
  const [draft, setDraft] = useState(query);
  const submit = (event: FormEvent) => { event.preventDefault(); onSearch(draft); };
  const tasks: TaskDto[] = state.data?.tasks ?? [];
  return <div className="collection">
    <div className="project-header"><h1 className="page-title">Search</h1></div>
    <form className="search-form" role="search" onSubmit={submit}>
      <input aria-label="Search tasks" name="q" placeholder="Search tasks" enterKeyHint="search" value={draft} onChange={(event) => setDraft(event.target.value)} />
      <button type="submit" className="button outline">Search</button>
    </form>
    {state.status === "pending" ? <TaskListSkeleton heading={false} label="Searching tasks" />
      : state.status === "error" && !state.data ? <Failure error={state.error} onRetry={onRetry} />
      : <>
        <p className="state" role="status">{tasks.length} results</p>
        {state.status === "error" && <Failure error={state.error} onRetry={onRetry} />}
        <CollectionBody tasks={tasks} {...slots} />
      </>}
  </div>;
}

/** Focuses (and so scrolls to) a Quick Find section target once the project renders it. */
export function revealHash(href: string, doc: Document = document, until = Date.now() + 3000) {
  const id = href.split("#")[1];
  if (!id) return;
  const target = doc.getElementById(id);
  if (target) { target.focus(); return; }
  if (Date.now() < until) setTimeout(() => revealHash(href, doc, until), 50);
}

/** /reporting: every completed task by the day it was completed, latest first. A row's checkbox reopens it. */
export function ReportingView({ status, error, tasks, more, onMore, onRetry, projectNames = {}, actions, now = new Date() }: {
  status: "pending" | "error" | "success"; error: Error | null; tasks: TaskDto[];
  /** More pages exist ("idle"), one is loading, or this is everything (undefined). */
  more?: "idle" | "loading"; onMore: () => void; onRetry: () => void;
  projectNames?: Record<string, string>; actions?: RowActions; now?: Date;
}) {
  const days = completedByDay(tasks, now);
  return <div className="collection">
    <div className="project-header"><h1 className="page-title">Reporting</h1></div>
    {status === "pending" ? <TaskListSkeleton heading={false} label="Loading completed tasks" />
      : status === "error" && !tasks.length ? <Failure error={error} onRetry={onRetry} />
      : <div className="sections" data-region="task-list">
        {status === "error" && <Failure error={error} onRetry={onRetry} />}
        {!days.length && <p className="state" role="status">Tasks you complete show up here.</p>}
        {days.map(day => <section key={day.heading}>
          <h2 className="section-heading">{day.heading} <span className="muted-count">{day.tasks.length}</span></h2>
          {day.tasks.map(task => <TaskRow key={task.id} task={task} now={now} projectName={task.projectId ? projectNames[task.projectId] : undefined} actions={actions} />)}
        </section>)}
        {more && <button type="button" className="button outline" disabled={more === "loading"} onClick={onMore}>{more === "loading" ? "Loading…" : "Show earlier"}</button>}
      </div>}
  </div>;
}
