import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AudioLines, CalendarClock, CalendarDays, ChevronDown, FlaskConical, Gift, HelpCircle, Inbox, Keyboard,
  LineChart, ListFilter, LogOut, MessageSquare, MoreHorizontal, PanelLeft, Plus, RefreshCw, Search, Settings, UserRound,
} from "lucide-react";
import type { Account } from "./session";
import { coachReads, connection, projectReads, queries, reads, session } from "./runtime";
import { taskKeys, todaySections, type NewTask, type TaskDto, type TodayDto } from "./tasks";
import { useBulkSelection } from "./bulk-screens";
import { Composer, TaskDialogs, TaskEditor, TaskTree, TaskView, TodayView, type RowActions, type TaskDialog } from "./views";
import { useEditorExtras, useTaskWrites } from "./task-writes";
import { useTaskSheet } from "./task-sheet-screen";
import { DisplayMenu, DisplayProvider, LayoutSwitcher, LayoutToggle, useDisplay, useShownTasks } from "./schedule-views";
import { PlanEntryElsewhere, TodayCalendar } from "./schedule-screens";
import { BoardScreen } from "./board-screens";
import { TaskAttachmentsScreen } from "./attachment-screens";
import { TaskOrganizerScreen, useOrganizationMutations } from "./organization-screens";
import { Popover } from "./popover";
import { LiveUpdates, SyncStatus, useCalendarEvents, useSyncReload } from "./calendar-screens";
import { syncedAgo, type Sync } from "./sync";
import { appVersion, lastSeenKey, showWhatsNew } from "./releases";
import { ReleaseDialog, type ReleaseDialogKind } from "./release-views";
import { ShortcutKeys } from "./keyboard-views";
import { QuickFind } from "./search-screens";
import { KeyboardCommands, taskNeighbour, useCommandBindings } from "./keyboard-screens";
import { TaskContextMenu } from "./task-menu";
import { PrimaryTimeBanner } from "./nudge-screens";
import { useOpenSettings } from "./settings-nav";
import { LevelAvatar, ProfileMenuLevel, ProgressCelebrations, ProgressChip } from "./profile-screen";
import { PersonalizationSync, useSidebarLayout } from "./personalization-screens";
import { sidebarViews, type SidebarEntry } from "./personalization";
import { CriteriaConfirmHost, GoalsSidebar, SeasonsSidebar, useGoalsShown, useMilestoneTaskIds, useTaskGoalOf } from "./goal-screens";
import { MilestoneTasks, TaskGoals, TaskTreeStores, taskTreeStore } from "./task-tree";
import { GettingStartedCard } from "./onboarding-screen";
import { useWidgetSync } from "./widget-sync";
import { markStep } from "./onboarding";
import { openRitual, RitualHost, RitualsSidebar, TodayRituals, useRitualTaskIds } from "./ritual-screens";
import { CoachChatButton, CoachChatHost } from "./coach-chat-screens";
import { FavoritesSidebar } from "./metadata-screens";
import { ProjectsSidebar } from "./project-screens";
import { CoachBar, useCoachBarOpen } from "./coach-bar";
import { TabBar, useCaptureRequests, usePhone } from "./mobile-nav";
import { PendingChangesContext, pendingChanges } from "./pending-changes";
import { PlanningHost } from "./planning-screens";
import { useCommandDrag } from "./quick-add-drag";
import { SidebarResizer } from "./sidebar-resizer";
import { cn } from "./ui";
import { openFeedback, useFeedbackBoard } from "./feedback-board";
import { helpLink } from "./help";

const helpCenter = helpLink();

// ponytail: controls legacy also left without a feature (Reporting, More)
// keep their legacy appearance but are inert (aria-disabled).
/** Runs of views become one list; every section is its own group (the gap between groups is CSS). */
function sidebarGroups(layout: readonly SidebarEntry[], render: (entry: SidebarEntry) => ReactNode) {
  const groups: ReactNode[] = [];
  let views: ReactNode[] = [];
  const flush = () => { if (views.length) groups.push(<ul key={`views-${groups.length}`} className="nav">{views}</ul>); views = []; };
  for (const entry of layout) {
    if (sidebarViews.includes(entry)) views.push(render(entry));
    else { flush(); groups.push(render(entry)); }
  }
  flush();
  return groups;
}

/** The phone's Browse: the views first, as one card (Todoist's), then the sections in the account's order. */
const browseOrder = (layout: readonly SidebarEntry[]) => [...layout.filter(entry => sidebarViews.includes(entry)), ...layout.filter(entry => !sidebarViews.includes(entry))];

function Inert({ icon, label, badge, muted }: { icon: ReactNode; label: string; badge?: string; muted?: boolean }) {
  return <li className={muted ? "muted" : undefined}><span className="nav-item" aria-disabled="true">{icon}<span>{label}</span>{badge && <span className="nav-beta">{badge}</span>}</span></li>;
}

const startOfToday = () => { const day = new Date(); day.setHours(0, 0, 0, 0); return day.toISOString(); };

/** Legacy sidebar quick add: an undated task goes to the Inbox. */
function QuickAdd({ userId, onClose }: { userId: string; onClose: () => void }) {
  const { create } = useTaskWrites(userId);
  const [added, setAdded] = useState<TaskDto | null>(null);
  const drag = useCommandDrag();
  // Phone: the sheet rises (styles.css .risen) the moment the keyboard starts up, or after a beat
  // when no on-screen keyboard comes (hardware keyboard, desktop). Set on the node: no render in the way.
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = window.visualViewport;
    const rise = () => sheet.current?.classList.add("risen");
    const keyboard = () => { if (document.documentElement.hasAttribute("data-keyboard")) rise(); };
    view?.addEventListener("resize", keyboard);
    const fallback = setTimeout(rise, 600);
    return () => { view?.removeEventListener("resize", keyboard); clearTimeout(fallback); };
  }, []);
  return <div className="dialog-backdrop pt-0" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    {drag.guides}
    {/* 40% from the top by default; ⌘-drag moves it (quick-add-drag.tsx). */}
    <div ref={sheet} role="dialog" aria-modal="true" aria-label="Add task" className={cn("dialog quick-add mt-[40vh]", drag.dragging && "cursor-grabbing select-none")}
      style={drag.style} onPointerDown={drag.onPointerDown} data-region="quick-add">
      <Composer startOpen quick dueDate={() => null} onCancel={onClose} onCreate={async (task) => setAdded(await create.mutateAsync(task))} />
      {added && <p role="status" className="state">Added “{added.title}”{added.projectId ? "" : " to Inbox"}. <Link to={`/tasks/${encodeURIComponent(added.id)}`} onClick={onClose}>View task</Link></p>}
    </div>
  </div>;
}

const connectionCopy = { online: "", offline: "You're offline. Changes can't be saved until you reconnect.", unreachable: "Can't reach todalo. Changes can't be saved right now." };

/** Ticket 22: always mounted so screen readers announce each change; empty while online. */
function ConnectionStatus() {
  const state = useSyncExternalStore(connection.subscribe, connection.get);
  return <div role="status" className="connection-status" data-state={state}>{state !== "online" && <>
    {connectionCopy[state]}
    {state === "unreachable" && <button type="button" className="text-action" onClick={() => void queries.refetchQueries({ type: "active" })}>Try again</button>}
  </>}</div>;
}

/** Save and add's composer, next to the task it was saved from (legacy creationSlot). */
function InsertComposer({ edge, task, onCreate, onClose }: { edge: "above" | "below"; task: TaskDto; onCreate: (task: NewTask, direction: "above" | "below") => Promise<unknown>; onClose: () => void }) {
  return <section className="task-insert" aria-label={`Add task ${edge} ${task.title}`}>
    <Composer key={edge} startOpen projectId={task.projectId} sectionId={task.sectionId} placement={{ edge, anchorId: task.id }}
      dueDate={() => task.dueDate ? new Date(new Date(task.dueDate).setHours(0, 0, 0, 0)).toISOString() : null}
      onCancel={onClose} onCreate={onCreate} />
  </section>;
}

/** Focuses a row's title once nothing else holds focus (the dialog or composer that had it closed). */
function focusRow(id: string, fallback: HTMLElement | null) {
  requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    (document.querySelector<HTMLElement>(`:is(main, [data-plan]) [data-task-id="${CSS.escape(id)}"] .task-title`) ?? (fallback?.isConnected ? fallback : null))?.focus();
  });
}

/**
 * Legacy TaskKeyboardProvider's editor: a row title opens the edit dialog over
 * the list and the URL stays (`/tasks/:id` is for links). Previous/Next walk the
 * page's visible rows, Save and add opens a composer next to the row, and
 * closing returns focus to the row.
 */
function TaskDialogHost({ account, children }: { account: Account; children: ReactNode }) {
  const userId = account.user.id;
  const cache = useQueryClient();
  const [id, setId] = useState<string | null>(null);
  const [inserting, setInserting] = useState<{ edge: "above" | "below"; task: TaskDto } | null>(null);
  // ⌘E: the row whose quick add editor replaces it.
  const [editing, setEditing] = useState<string | null>(null);
  const organize = useMutation(useOrganizationMutations(userId).organize);
  const opener = useRef<HTMLElement | null>(null);
  const writes = useTaskWrites(userId);
  const extras = useEditorExtras(userId, id);
  // The row's copy shows at once (Today holds every owned task); the read keeps the editor current.
  const query = useQuery({ ...reads.task(userId, id ?? ""), enabled: id !== null,
    placeholderData: () => cache.getQueryData<TodayDto>(taskKeys.today(userId))?.tasks.find(task => task.id === id) });
  // Every owned task: rows' sub-task progress and inline children (no extra request; Shell keeps it loaded).
  const all = useQuery(reads.today(userId)).data?.tasks ?? null;
  // Rows subscribe to their own slice of it (task-tree.ts): set after each commit, before paint.
  const [treeStore] = useState(() => { const store = taskTreeStore(); store.set(all); return store; });
  useLayoutEffect(() => treeStore.set(all), [treeStore, all]);
  const milestones = useMilestoneTaskIds(userId);
  const goalOfTask = useTaskGoalOf(userId);
  // Ticket 29: the Coach drafts' pending changes, shown in place in rows and the sheet, only while the Coach bar is open.
  const coachConnected = Boolean(useQuery(coachReads.provider(userId)).data?.provider);
  const coachOpen = useCoachBarOpen();
  const openDrafts = useQuery({ ...coachReads.drafts(userId), enabled: coachConnected }).data?.drafts;
  const pending = useMemo(() => pendingChanges(coachConnected && coachOpen ? openDrafts ?? [] : []), [coachConnected, coachOpen, openDrafts]);
  // Opening a ritual's item (Check-in, Evening review; list row, schedule block) starts that ritual instead.
  const ritualItems = useRitualTaskIds(userId);
  const { pathname } = useLocation();
  useEffect(() => { setId(null); setInserting(null); setEditing(null); }, [pathname]);
  // The mutations' functions, not their results (a new object each render), so the dialog
  // context below stays the same between renders and memoised rows keep it.
  const create = writes.create.mutateAsync, update = writes.update.mutateAsync, reorganize = organize.mutateAsync;
  // Stable across renders, so memoised rows (views.tsx TaskRowBody) keep their props.
  const rituals = useRef(ritualItems);
  rituals.current = ritualItems;
  const open = useCallback((next: string) => {
    const ritual = rituals.current.get(next);
    if (ritual) { openRitual(ritual); return; }
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setInserting(null); setEditing(null); setId(next);
  }, []);
  const edit = useCallback((next: string) => { setInserting(null); setEditing(next); }, []);
  const dialog = useMemo<TaskDialog>(() => ({
    open, edit,
    editor: (task) => editing === task.id ? <div className="dialog quick-add inline-quick-add row-edit" aria-label={`Edit ${task.title}`}>
      <Composer key={task.id} startOpen quick editing={task} dueDate={() => task.dueDate} projectId={task.projectId} sectionId={task.sectionId}
        onCancel={() => { setEditing(null); focusRow(task.id, null); }}
        onUpdate={async (details, projectId) => {
          await update({ id: task.id, details });
          if (projectId !== task.projectId) await reorganize({ task, change: { projectId, sectionId: null } });
        }} />
    </div> : null,
    slot: (anchor, edge) => inserting?.task.id === anchor && inserting.edge === edge
      ? <InsertComposer edge={edge} task={inserting.task} onClose={() => { setInserting(null); focusRow(anchor, opener.current); }}
        // The composer follows the task just added, as the next draft does (legacy onCreated).
        onCreate={async (task, direction) => { const created = await create(task); setInserting({ edge: direction, task: created }); }} /> : null,
  }), [inserting, create, editing, update, reorganize, open, edit]);
  const close = () => { if (id) focusRow(id, opener.current); setId(null); };
  const neighbour = (step: -1 | 1) => id ? taskNeighbour(id, step) : undefined;
  const task = id ? query.data : null;
  const sheet = useTaskSheet(account, task, close);
  return <TaskDialogs.Provider value={dialog}><TaskTree.Provider value={all}><TaskTreeStores.Provider value={treeStore}><MilestoneTasks.Provider value={milestones}><TaskGoals.Provider value={goalOfTask}><PendingChangesContext.Provider value={pending}>
    <TaskContextMenu userId={userId} onOpen={dialog.open}>{children}</TaskContextMenu>
    {/* Saving keeps the sheet open (Previous/Next and sub-tasks switch the task in place). */}
    {task && <TaskEditor key={task.id} task={task} labels={extras.labels} shareUrl={extras.shareUrl} onClose={close} {...sheet}
      navigation={{ previous: Boolean(neighbour(-1)), next: Boolean(neighbour(1)), go: (step) => { const next = neighbour(step); if (next) setId(next); } }}
      onSave={(details) => writes.update.mutateAsync({ id: task.id, details })}
      onOpen={setId}
      onInsert={(edge) => { close(); setInserting({ edge, task }); }} />}
  </PendingChangesContext.Provider></TaskGoals.Provider></MilestoneTasks.Provider></TaskTreeStores.Provider></TaskTree.Provider></TaskDialogs.Provider>;
}

/** The page column: lists keep a readable width; board and calendar layouts use the full width. */
function Content({ children }: { children: ReactNode }) {
  return <main className="content" data-layout={useDisplay().layout} data-region="content">{children}</main>;
}

export function Shell({ account }: { account: Account }) {
  useWidgetSync(account.user.id);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [finding, setFinding] = useState<"find" | "sections" | null>(null);
  const [addingGoal, setAddingGoal] = useState(false);
  const goalsShown = useGoalsShown(account.user.id);
  const today = useQuery(reads.today(account.user.id));
  useFeedbackBoard(account);
  useCaptureRequests(() => { setMobileOpen(false); setAdding(true); });
  // The Jump to widget's Browse button (links.ts LINK_ACTIONS).
  useEffect(() => {
    const browse = () => setMobileOpen(true);
    window.addEventListener("todalo:browse", browse);
    return () => window.removeEventListener("todalo:browse", browse);
  }, []);
  useEffect(() => {
    if (!mobileOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setMobileOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [mobileOpen]);
  const count = today.data?.openCount ?? 0;
  const layout = useSidebarLayout(account.user.id);
  const { pathname } = useLocation();
  const projectPage = pathname.startsWith("/projects");
  useEffect(() => { if (pathname === "/upcoming") markStep("upcoming"); }, [pathname]);
  const phone = usePhone();
  const openSettings = useOpenSettings();

  return <DisplayProvider><div className="app-shell" data-collapsed={collapsed} data-mobile-open={mobileOpen} data-region="app">
    <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} />
    <aside className="sidebar" data-tauri-drag-region aria-label="Sidebar" onClick={(event) => { if ((event.target as Element).closest("a")) setMobileOpen(false); }} data-region="sidebar">
      {/* Desktop: the one toggle, open and collapsed (it stays visible, styles.css). Mobile: closes the drawer. */}
      <button type="button" className="icon-button sidebar-toggle" aria-label="Toggle sidebar" aria-expanded={!collapsed}
        onClick={() => { if (mobileOpen) setMobileOpen(false); else setCollapsed(closed => !closed); }}><PanelLeft /></button>
      {/* The phone's Browse tab: titled like the other tabs' pages (hidden wider, styles.css). */}
      <h1 className="page-title browse-title">Browse</h1>
      <AccountMenu account={account} onNavigate={() => setMobileOpen(false)} />
      <div className="add-row">
        <button type="button" className="add-task" onClick={() => { setAdding(true); setMobileOpen(false); }}><Plus /><span>Add task</span></button>
        <Link to="/ramble" className="icon-button brand" aria-label="Open Ramble"><AudioLines /></Link>
        {/* The phone's Browse: Settings sits in this group, top right (styles.css). */}
        <button type="button" className="icon-button browse-settings" aria-label="Settings" onClick={() => openSettings()}><Settings /></button>
      </div>
      {/* The account's layout (Settings › Sidebar): views next to each other share one list; each section is its own group. */}
      <nav className="sidebar-nav" data-region="sidebar-nav">{sidebarGroups(phone ? browseOrder(layout) : layout, (entry) => {
        const user = account.user.id;
        switch (entry) {
          case "rituals": return <RitualsSidebar key={entry} userId={user} />;
          case "season": return <SeasonsSidebar key={entry} userId={user} />;
          case "goals": return <GoalsSidebar key={entry} userId={user} adding={addingGoal} onAdding={setAddingGoal} />;
          case "favorites": return <FavoritesSidebar key={entry} userId={user} />;
          case "projects": return <ProjectsSidebar key={entry} userId={user} />;
          case "search": return <li key={entry}><button type="button" className="nav-item" onClick={() => { setFinding("find"); setMobileOpen(false); }}><Search /><span>Search</span></button></li>;
          case "inbox": return <li key={entry}><NavLink to="/inbox" className="nav-item"><Inbox /><span>Inbox</span></NavLink></li>;
          case "today": return <li key={entry}><NavLink to="/today" className="nav-item"><CalendarClock /><span>Today</span>{count > 0 && <span className="nav-badge">{count}</span>}</NavLink></li>;
          case "upcoming": return <li key={entry}><NavLink to="/upcoming" className="nav-item"><CalendarDays /><span>Upcoming</span></NavLink></li>;
          case "filters": return <li key={entry}><NavLink to="/filters" className={({ isActive }) => isActive || pathname.startsWith("/labels") ? "nav-item active" : "nav-item"}><ListFilter /><span>Filters & Labels</span></NavLink></li>;
          case "reporting": return <Inert key={entry} icon={<LineChart />} label="Reporting" muted />;
          case "more": return <Inert key={entry} icon={<MoreHorizontal />} label="More" muted />;
        }
      })}</nav>
      <a className="nav-item help" {...helpCenter} onClick={click => { setMobileOpen(false); helpCenter.onClick(click); }}><HelpCircle /><span>Help & resources</span></a>
    </aside>
    <SidebarResizer />
    <div className="inset">
      <div className="toolbar" data-tauri-drag-region data-region="toolbar">
        <div className="toolbar-start" data-tauri-drag-region>
          <button type="button" className="icon-button trigger" aria-label="Toggle sidebar" onClick={() => { setCollapsed(false); setMobileOpen(true); }}><PanelLeft /></button>
          {/* A project page has its own Display (project-views DisplayPopover). */}
          {!projectPage && <LayoutSwitcher />}
        </div>
        {/* The phone: the streak on the left, in its own glass capsule. */}
        {phone && <div className="toolbar-streak"><ProgressChip userId={account.user.id} /></div>}
        {/* The phone: the page's name in the middle (Upcoming; Today and the rest show theirs large), and one glass group on the right. */}
        {pathname === "/upcoming" && <span className="toolbar-title" data-tauri-drag-region>Upcoming</span>}
        <div className="toolbar-start toolbar-actions" data-tauri-drag-region><SyncStatus userId={account.user.id} /><CoachChatButton userId={account.user.id} />{!projectPage && <LayoutToggle />}{!projectPage && <DisplayMenu />}</div>
      </div>
      <ConnectionStatus />
      {/* Ticket 29: the Coach bar floats at the bottom of every main view. */}
      <Content><TaskDialogHost account={account}><Outlet /><CoachBar userId={account.user.id} /><ProgressCelebrations userId={account.user.id} /></TaskDialogHost></Content>
    </div>
    {/* The phone's bottom bar; Browse shows the sidebar as its page. */}
    <TabBar browsing={mobileOpen} onBrowse={() => setMobileOpen(true)} onTab={() => setMobileOpen(false)} />
    {/* The Plan sidebar (schedule-screens Planner) portals here: full height, beside the page column. */}
    <div id="plan-slot" className="contents" />
    <RitualHost userId={account.user.id} />
    <PersonalizationSync userId={account.user.id} />
    <CoachChatHost userId={account.user.id} />
    <PlanningHost userId={account.user.id} />
    {adding && <QuickAdd userId={account.user.id} onClose={() => setAdding(false)} />}
    <LiveUpdates userId={account.user.id} />
    <CriteriaConfirmHost />
    {finding && <QuickFind userId={account.user.id} sectionsOnly={finding === "sections"} onClose={() => setFinding(null)} />}
    <KeyboardCommands userId={account.user.id} onCapture={() => setAdding(true)}
      // Hidden Goals: the key passes on.
      onNewGoal={() => { if (!goalsShown) return false; setCollapsed(false); setMobileOpen(true); setAddingGoal(true); }} onFind={(sectionsOnly) => setFinding(sectionsOnly ? "sections" : "find")}
      onSidebar={() => window.matchMedia("(max-width: 767px)").matches ? setMobileOpen(open => !open) : setCollapsed(closed => !closed)} />
  </div></DisplayProvider>;
}

export function TodayScreen({ account }: { account: Account }) {
  const query = useQuery(reads.today(account.user.id));
  // Row project pills; Today still renders if the project list fails.
  const projects = useQuery(projectReads.list(account.user.id));
  const projectNames = Object.fromEntries((projects.data ?? []).map(project => [project.id, project.name]));
  const writes = useTaskWrites(account.user.id);
  const display = useDisplay();
  const events = useCalendarEvents(account.user.id);
  // The phone shows rituals only on the Today card when ready, so their task rows leave the list there.
  const phone = usePhone();
  const ritualIds = useRitualTaskIds(account.user.id);
  const base = useMemo(() => {
    if (!phone || !ritualIds.size || !query.data) return query;
    const tasks = query.data.tasks.filter(task => !ritualIds.has(task.id));
    const hiddenOpen = query.data.tasks.filter(task => ritualIds.has(task.id) && task.status !== "done").length;
    return { status: query.status, error: query.error, data: { ...query.data, tasks, openCount: Math.max(0, query.data.openCount - hiddenOpen) } };
  }, [phone, ritualIds, query]);
  // Display's Sort and Filter.
  const shown = useShownTasks(base.data?.tasks);
  const state = useMemo(() => base.data && shown ? { status: base.status, error: base.error, data: { ...base.data, tasks: shown } } : base, [base, shown]);
  const { overdue, today } = todaySections(state.data?.tasks ?? [], new Date(), display.showCompleted);
  const selection = useBulkSelection(account.user.id, [...overdue, ...today]);
  return <TodayView state={state} events={events} onRetry={() => void query.refetch()} projectNames={projectNames} actions={writes.actions} selection={selection}
    titleActions={<>{!phone && <ProgressChip userId={account.user.id} />}{display.layout !== "calendar" && <PlanEntryElsewhere userId={account.user.id} scope="day" />}</>}
    banner={<><PrimaryTimeBanner userId={account.user.id} tasks={query.data?.tasks ?? []} days={1} /><GettingStartedCard userId={account.user.id} /><TodayRituals userId={account.user.id} /></>}
    // `calendar` renders any non-list layout over the whole collection (legacy Today's ViewSwitcher).
    showCompleted={display.showCompleted} calendar={display.layout === "calendar" ? (tasks) => <TodayCalendar account={account} tasks={tasks} />
      : display.layout === "board" ? (tasks) => <BoardScreen account={account} tasks={tasks} /> : undefined}
    composer={<Composer dueDate={startOfToday} onCreate={(task) => writes.create.mutateAsync(task)} />} />;
}

export function TaskScreen({ account }: { account: Account }) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const query = useQuery(reads.task(account.user.id, id));
  const writes = useTaskWrites(account.user.id);
  // Legacy TaskDetailPage opens the edit dialog on arrival; closing it keeps the page.
  const [closedFor, setClosedFor] = useState<string | null>(null);
  // Save and add above/below: the editor closes and a composer adds next to this task.
  const [inserting, setInserting] = useState<{ edge: "above" | "below"; task: TaskDto } | null>(null);
  const actions: RowActions = {
    complete: writes.actions.complete,
    remove: (task) => writes.remove.mutate(task, { onSuccess: () => navigate("/today", { replace: true }) }),
  };
  // The editor's label checkboxes (without the list it keeps the task's labels) and task link.
  const extras = useEditorExtras(account.user.id, id);
  const sheet = useTaskSheet(account, query.data, () => navigate("/today", { replace: true }));
  const editor = inserting?.task.id === id ? <InsertComposer edge={inserting.edge} task={inserting.task} onCreate={(task) => writes.create.mutateAsync(task)} onClose={() => setInserting(null)} />
    : closedFor !== id && query.data && <TaskEditor key={id} task={query.data} labels={extras.labels} shareUrl={extras.shareUrl} onClose={() => setClosedFor(id)} {...sheet}
    onSave={(details) => writes.update.mutateAsync({ id, details })}
    onOpen={(other) => navigate(`/tasks/${encodeURIComponent(other)}`)}
    onInsert={(edge) => { setClosedFor(id); setInserting({ edge, task: query.data! }); }} />;
  return <TaskView state={query} onRetry={() => void query.refetch()} actions={actions}
    onEdit={() => setClosedFor(null)} editor={editor}
    organize={(task) => <TaskOrganizerScreen userId={account.user.id} task={task} />}
    attachments={<TaskAttachmentsScreen userId={account.user.id} taskId={id} />} />;
}

const right = "ml-auto pl-3 text-xs text-muted-foreground";

/** The Sync row: time since the last sync, ticking while the menu is open. */
function SyncRow({ sync, onSync }: { sync: Sync; onSync: () => void }) {
  const state = useSyncExternalStore(sync.subscribe, () => sync.state);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  const at = sync.lastSyncedAt;
  return <button type="button" role="menuitem" className="popover-item" onClick={onSync}>
    <RefreshCw /><span>Sync</span><span className={right} aria-live="polite">{state === "syncing" ? "Syncing…" : at === null ? "Not yet" : syncedAgo(at, now)}</span>
  </button>;
}

/** Sidebar account menu (Todoist-style): Settings; What's new, Latest experiments and Send feedback; Sync; Log out; version and Changelog. */
function AccountMenu({ account, onNavigate }: { account: Account; onNavigate: () => void }) {
  const userId = account.user.id;
  const openSettings = useOpenSettings();
  const settingsKeys = useCommandBindings(userId, "navigation.settings");
  const helpKeys = useCommandBindings(userId, "general.help");
  const { sync, reload, splash } = useSyncReload(userId);
  const [pending, setPending] = useState(false);
  const [dialog, setDialog] = useState<ReleaseDialogKind | null>(null);
  // After an update, What's new opens once; a first-ever run only records the version.
  useEffect(() => {
    const key = lastSeenKey(userId);
    if (showWhatsNew(appVersion, localStorage.getItem(key))) setDialog("whats-new");
    localStorage.setItem(key, appVersion);
  }, [userId]);
  const divider = <div role="separator" className="mx-1 h-px bg-border" />;
  return <>
    <Popover label="Account menu" role="menu" className="account-menu [&>.popover]:w-60" triggerClassName="account-trigger"
      trigger={<><LevelAvatar account={account} /><span>{account.user.name}</span><ChevronDown className="chevron" /></>}>
      {close => {
        const show = (kind: ReleaseDialogKind) => () => { close(false); onNavigate(); setDialog(kind); };
        return <>
          <Link role="menuitem" className="popover-item" to="/profile" onClick={() => { close(false); onNavigate(); }}><UserRound /><span>Profile</span><ProfileMenuLevel userId={userId} className={right} /></Link>
          <button type="button" role="menuitem" className="popover-item" onClick={() => { close(false); onNavigate(); openSettings(); }}>
            <Settings /><span>Settings</span>{settingsKeys.length > 0 && <span className={right}><ShortcutKeys bindings={settingsKeys.slice(0, 1)} /></span>}
          </button>
          {divider}
          <button type="button" role="menuitem" className="popover-item" onClick={show("whats-new")}><Gift /><span>What's new</span></button>
          <button type="button" role="menuitem" className="popover-item" onClick={show("experiments")}><FlaskConical /><span>Latest experiments</span></button>
          <button type="button" role="menuitem" className="popover-item" onClick={() => { close(false); onNavigate(); window.dispatchEvent(new Event("todalo:help")); }}>
            <Keyboard /><span>Keyboard shortcuts</span>{helpKeys.length > 0 && <span className={right}><ShortcutKeys bindings={helpKeys.slice(0, 1)} /></span>}
          </button>
          <button type="button" role="menuitem" className="popover-item" onClick={() => { close(false); onNavigate(); openFeedback(); }}><MessageSquare /><span>Send feedback</span></button>
          {divider}
          <SyncRow sync={sync} onSync={() => { close(false); onNavigate(); reload(); }} />
          {divider}
          <button type="button" role="menuitem" className="popover-item" disabled={pending} onClick={async () => { setPending(true); await session.signOut(); setPending(false); }}>
            <LogOut /><span>{pending ? "Please wait…" : "Log out"}</span>
          </button>
          {divider}
          <p className="flex items-center gap-1 px-2 py-1 text-xs text-muted-foreground">
            <span>v{appVersion}</span><span aria-hidden="true">·</span>
            <button type="button" role="menuitem" className="cursor-pointer rounded-sm border-0 bg-transparent p-0 font-medium text-brand hover:underline focus-visible:underline focus-visible:outline-none" onClick={show("changelog")}>Changelog</button>
          </p>
        </>;
      }}
    </Popover>
    <ReleaseDialog kind={dialog} onClose={() => setDialog(null)} />
    {splash}
  </>;
}
