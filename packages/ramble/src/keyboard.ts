// Browser-independent command model. Native desktop adapters can reuse this registry.
export type Platform = "mac" | "windows" | "linux";
export type CommandContext = "global" | "view" | "task" | "editor" | "quick-add" | "project" | "upcoming" | "calendar" | "move";
export type Availability = "available" | "planned" | "excluded" | "native" | "disputed";
export interface KeyboardCommand {
  id: string; label: string; group: string; context: CommandContext;
  defaults: string[]; platformDefaults?: Partial<Record<Platform, string[]>>;
  availability: Availability; stage?: number; repeat?: boolean; note?: string;
}
const command = (id: string, label: string, group: string, context: CommandContext, defaults: string[], stage = 1, extra: Partial<KeyboardCommand> = {}): KeyboardCommand =>
  ({ id, label, group, context, defaults, stage, availability: "planned", ...extra });
export const keyboardCommands: KeyboardCommand[] = [
  command("general.capture", "Capture task", "General", "global", ["q"], 1, { availability: "available" }),
  command("general.ramble", "Open Ramble", "General", "global", ["Primary+Shift+r"], 1, { availability: "available", note: "Todalo in-app voice capture; desktop global capture is excluded." }),
  command("general.sidebar", "Toggle sidebar", "General", "global", ["m"], 1, { availability: "available" }),
  command("general.help", "Show keyboard shortcuts", "General", "global", ["?"], 1, { availability: "available" }),
  command("general.dismiss", "Dismiss or cancel", "General", "editor", ["Escape"]),
  command("general.search", "Search", "General", "global", ["/", "f"], 2, { availability: "available" }),
  command("general.quick-find", "Quick Find", "General", "global", ["Primary+k"], 2, { availability: "available" }),
  command("general.command-palette", "Command palette", "General", "global", ["Primary+p"], 2, { availability: "available", note: "Runs any command by name; ⌘P no longer prints." }),
  command("general.sync", "Sync now (refetch everything)", "General", "global", ["Primary+r"], 2, { availability: "available", note: "Replaces the page reload: refetches every read in place." }),
  command("view.toggle-nested", "Toggle nested tasks and sections", "Task actions", "view", ["Primary+Alt+0"], 2, { availability: "available" }),
  command("general.custom-css", "Toggle custom CSS", "General", "global", ["u then c"], 6, { availability: "available", note: "Theming A2b: turns Settings › Appearance › Custom CSS off or on, also over a dialog: the way back when a theme hides the settings. ?safe in the address skips it for one load." }),
...[["inbox", "Inbox", ["g then i"], 2], ["today", "Today", ["g then t"], 1], ["upcoming", "Upcoming", ["g then u"], 1], ["labels", "Labels", ["g then l"], 3], ["projects", "Projects", ["g then p"], 2], ["sections", "Navigate sections", ["g then /"], 2], ["filters", "Filters & Labels", ["g then v"], 3], ["settings", "Settings", ["o then s"], 1], ["help", "Help & resources", ["o then h"], 1], ["account", "Account menu", ["o then u"], 1], ["theme", "Toggle theme", ["o then t"], 1]].map(([id, label, keys, stage]) => command(`navigation.${id}`, label as string, "Navigation", "global", keys as string[], stage as number, { availability: ["inbox", "projects", "sections", "today", "upcoming", "settings", "help", "account", "theme"].includes(id as string) ? "available" : "planned" })),
  command("task.previous", "Previous task", "Navigation", "view", ["k", "ArrowUp"], 1, { repeat: true }),
  command("task.next", "Next task", "Navigation", "view", ["j", "ArrowDown"], 1, { repeat: true }),
  command("task.left", "Move focus left", "Navigation", "view", ["ArrowLeft"], 1, { repeat: true }),
  command("task.right", "Move focus right", "Navigation", "view", ["ArrowRight"], 1, { repeat: true }),
  command("task.reveal", "Reveal task in project", "Navigation", "task", ["Shift+g"], 2, { availability: "available" }),
  command("task.add-bottom", "Add task at bottom", "Quick Add", "view", ["a"]),
  command("task.add-top", "Add task at top", "Quick Add", "view", ["Shift+a"]),
  command("editor.submit-below", "Submit task and add below", "Quick Add", "quick-add", ["Enter"]),
  command("editor.save-below", "Save edited task and add below", "Quick Add", "editor", ["Shift+Enter"]),
  command("editor.save-above", "Save task and add above", "Quick Add", "quick-add", ["Ctrl+Enter"]),
  command("editor.save", "Save task details", "Task actions", "editor", ["Primary+Enter"]),
  command("editor.previous", "Previous task while editing", "Task actions", "editor", ["Primary+ArrowUp"]),
  command("editor.next", "Next task while editing", "Task actions", "editor", ["Primary+ArrowDown"]),
  command("task.complete", "Complete task", "Task actions", "task", ["e"]),
  command("task.details", "Open task details", "Task actions", "task", ["Enter"]),
  command("task.edit", "Edit task", "Task actions", "task", ["Primary+e"]),
  command("task.date", "Choose date", "Task actions", "task", ["t"]),
  command("task.clear-date", "Clear date", "Task actions", "task", ["Shift+t"]),
  ...[1, 2, 3, 4].map(priority => command(`task.priority-${priority}`, `Set priority ${priority}`, "Task actions", "task", [String(priority)], 3)),
  command("task.priority", "Choose priority", "Task actions", "task", ["y"], 3),
  command("task.labels", "Edit labels", "Task actions", "task", ["l"], 3),
  command("task.move", "Move task", "Task actions", "task", ["v"], 2, { availability: "available" }),
  command("task.menu", "Task action menu", "Task actions", "task", ["."]),
  command("task.select", "Select focused task", "Task actions", "task", ["x"], 1, { note: "Windows web omits X; desktop documents it. Todalo adopts the documented desktop binding." }),
  command("task.toolbar", "Focus selection toolbar", "Task actions", "task", [","]),
  command("task.delete", "Delete selected tasks", "Task actions", "task", ["Shift+Delete"], 1, { platformDefaults: { mac: ["Meta+Backspace"] } }),
  command("task.copy-url", "Copy task URL", "Task actions", "task", ["Primary+Shift+c"], 3),
  command("task.nest", "Nest task", "Task actions", "task", ["Ctrl+]"], 2, { availability: "available", note: "Explicit Control on macOS; use a custom binding on layouts without dedicated brackets." }),
  command("task.unnest", "Unnest task", "Task actions", "task", ["Ctrl+["], 2, { availability: "available" }),
  command("task.toggle-children", "Toggle child tasks", "Task actions", "task", ["Shift+e"], 2, { availability: "available" }),
  command("move.pick-up", "Pick up a task to move it", "Move by keyboard", "task", ["Shift+Space"], 2, { availability: "available" }),
  // While a task is picked up it owns the keyboard, so these keys may repeat ones used elsewhere.
  ...([["up", "Move it up", "ArrowUp"], ["down", "Move it down", "ArrowDown"], ["out", "Move it out a level", "ArrowLeft"], ["in", "Make it a sub-task", "ArrowRight"],
    ["sidebar", "Take it to the sidebar and back", "F6"], ["drop", "Drop it", "Space"], ["cancel", "Put it back where it was", "Escape"]] as const).map(([id, label, key]) =>
    command(`move.${id}`, label, "Move by keyboard", "move", [key], 2, { availability: "available", repeat: id === "up" || id === "down" })),
  command("view.layout", "Switch layout", "Views", "view", ["Shift+v"], 4, { availability: "available" }),
  command("project.section", "Create section", "Projects", "project", ["s"], 2, { availability: "available" }),
  command("goal.create", "Create goal", "Goals", "global", ["Shift+q"], 5, { availability: "available", note: "Goals ticket 01; passes on while Goals is hidden in Settings." }),
  command("task.goals", "Link task to goals", "Goals", "task", ["Shift+l"], 5, { availability: "available", note: "Goals ticket 02: opens the task's details on its Goals field." }),
  command("editor.goal-suggestion-accept", "Link suggested goal", "Goals", "editor", ["Primary+Shift+g"], 5, { availability: "available", note: "Goals ticket 03: links the goal suggested in the open task's details." }),
  command("editor.goal-suggestion-dismiss", "Dismiss suggested goal", "Goals", "editor", ["Primary+Shift+x"], 5, { availability: "available", note: "Goals ticket 03: hides that suggestion for this task." }),
  command("navigation.ui", "Component gallery", "Navigation", "global", ["o then c"], 5, { availability: "available", note: "The /ui gallery of src/ui components, light and dark (docs/agents/ui.md)." }),
  command("navigation.season", "Season", "Goals", "global", ["g then s"], 5, { availability: "available", note: "Goals ticket 04; passes on while Goals is hidden in Settings." }),
  command("season.start", "Start season", "Goals", "global", ["Shift+b"], 5, { availability: "available", note: "Goals ticket 04: on the Season page before a season is running." }),
  command("season.add-goal", "New goal in season", "Goals", "global", ["Shift+n"], 5, { availability: "available", note: "Goals ticket 04: on the Season page; creates a goal and adds it to the season. Choosing existing goals happens when starting or ending a season." }),
  command("season.move-target", "Move goal's target", "Goals", "global", ["Shift+m"], 5, { availability: "available", note: "Goals ticket 04: the focused goal on the Season page." }),
  command("season.toggle-tier", "Make goal primary or secondary", "Goals", "global", ["Shift+p"], 5, { availability: "available", note: "Goals ticket 04: the focused goal on the Season page." }),
  command("season.remove-goal", "Include or exclude goal", "Goals", "global", ["Shift+x"], 5, { availability: "available", note: "Goals ticket 05: the focused goal's switch on the Season page; excluding keeps the goal itself." }),
  command("season.end", "End season", "Goals", "global", ["Shift+f"], 5, { availability: "available", note: "Goals ticket 05: on the Season page; opens the form that carries goals into the next season." }),
  command("season.chart", "Focus trajectory chart", "Goals", "global", ["Alt+Shift+g"], 5, { availability: "available", note: "Goals ticket 16: on the Season page, focuses the first goal in the trajectory chart's legend; Tab moves between goals, Enter opens one." }),
  command("schedule.unscheduled", "Show or hide the Plan sidebar", "Goals", "global", ["Shift+u"], 5, { availability: "available", note: "Goals ticket 14c (was 08's unscheduled sidebar): on the today or week schedule; overdue, today, next 7 days and Inbox tasks to plan." }),
  command("schedule.filter", "Filter the Plan by project", "Goals", "global", ["Shift+o"], 5, { availability: "available", note: "Goals ticket 14c: focuses the Plan sidebar's project filter; Tab reaches its search and goal/label chips (shown above 10 tasks)." }),
  command("plan.reschedule-overdue", "Reschedule overdue tasks to today", "Goals", "global", ["Alt+Shift+o"], 5, { availability: "available", note: "Goals ticket 14c: the Plan sidebar's Overdue › Reschedule (keeps each task's time); Undo in the toast. Passes on when none are overdue." }),
  command("plan.add-task", "Add task in the Plan", "Goals", "global", ["Alt+Shift+a"], 5, { availability: "available", note: "Goals ticket 14c: opens the Plan sidebar's Add task (into the Inbox). Passes on when the sidebar is not shown." }),
  command("schedule.task", "Schedule task", "Goals", "task", ["Shift+j"], 5, { availability: "available", note: "Goals ticket 14c: opens the focused Plan row's schedule popover (time today and Schedule today, or a due date). Drag a row onto a slot with the mouse." }),
  command("task.unschedule", "Unschedule task", "Goals", "task", ["Shift+h"], 5, { availability: "available", note: "Clears the focused task's time and duration (it keeps its day). Also in the task sheet's … menu, the right-click menu, or drag it onto the Plan sidebar." }),
  ...([["energizing", "Energizing", "e"], ["draining", "Draining", "d"]] as const).map(([id, name, key]) =>
    command(`task.${id}`, `Rate ${name}`, "Goals", "task", [`b then ${key}`], 5, { availability: "available", note: `Goals ticket 26: the focused task's occurrence (once it has started, or is done) was ${name.toLowerCase()}; the same key again clears it. Also the task sheet's Energy field and the right-click menu, which rates calendar events too.` })),
  command("task.milestone", "Milestone", "Goals", "task", ["Shift+k"], 5, { availability: "available", note: "Goals ticket 06: opens the task's details on its Milestone switch; Space turns it on or off." }),
  command("ritual.check-in", "Start Check-in", "Goals", "global", ["Shift+c"], 5, { availability: "available", note: "Goals ticket 11 (14c: plans today in the Plan sidebar beside Today's calendar): opens the Check-in; shows a toast with a link to Settings › Rituals while the Check-in is off." }),
  command("ritual.evening-review", "Start Evening review", "Goals", "global", ["g then e"], 5, { availability: "available", note: "Goals ticket 14b: opens the Evening review (rate today's progress per goal) in the right sidebar; shows a toast with a link to Settings › Rituals while it is off." }),
  command("ritual.schedule-candidate", "Schedule suggested task today", "Goals", "global", ["Alt+Shift+s"], 5, { availability: "available", note: "Goals ticket 14c: in the Check-in, schedules the focused Plan row (else the first) today at its suggested time; its schedule popover sets another time or a due date. Passes on elsewhere." }),
  command("ritual.leave-candidate", "Leave suggested task", "Goals", "global", ["Alt+Shift+l"], 5, { availability: "available", note: "Goals ticket 14c: in the Check-in, drops the focused Plan row (else the first) from this run, as its … menu's Leave does. Passes on elsewhere." }),
  command("ritual.search-candidates", "Search suggested tasks", "Goals", "global", ["Alt+Shift+f"], 5, { availability: "available", note: "Goals 14c: focuses the Plan sidebar's task search (shown above 10 tasks), in the Check-in or not; Tab reaches the filter chips. Passes on when not shown." }),
  command("ritual.next", "Next ritual step", "Goals", "global", ["Alt+Shift+n"], 5, { availability: "available", note: "Goals ticket 14b: the open ritual's Next, Done or Finish (the Check-in's Done, at the bottom of the Plan sidebar). Passes on when none is shown." }),
  command("ritual.weekly-review", "Start Weekly review", "Goals", "global", ["g then w"], 5, { availability: "available", note: "Goals ticket 13: opens the Weekly review in the right sidebar; shows a toast with a link to Settings › Rituals while it is off." }),
  command("ritual.season-review", "Start Season review", "Goals", "global", ["g then r"], 5, { availability: "available", note: "Goals ticket 14: opens the Season review in the right sidebar (look back on each goal, then choose what continues and start the next season); shows a toast with a link to Settings › Rituals while it is off.or no season is running." }),
  command("coach.settings", "Coach settings", "Goals", "global", ["g then c"], 5, { availability: "available", note: "Goals ticket 17: opens Settings › Coach (connect an AI provider, test it, disconnect)." }),
  command("coach.test", "Test Coach connection", "Goals", "global", ["Alt+Shift+t"], 5, { availability: "available", note: "Goals ticket 17: Settings › Coach's Test connection; elsewhere tests the connected provider and shows the result as a toast." }),
  command("coach.chatgpt-sign-in", "Sign in with ChatGPT", "Goals", "global", ["Alt+Shift+c"], 5, { availability: "available", note: "Goals ticket 18: Settings › Coach's Sign in with ChatGPT (opens OpenAI's sign-in in the browser); elsewhere opens Settings › Coach." }),
  command("coach.chatgpt-open", "Open OpenAI sign-in page again", "Goals", "global", ["Alt+Shift+p"], 5, { availability: "available", note: "Goals ticket 18: while a ChatGPT sign-in waits for the browser, opens OpenAI's sign-in page again (if the tab was closed). Passes on otherwise." }),
  command("coach.chatgpt-sign-out", "Sign out of ChatGPT", "Goals", "global", ["Alt+Shift+q"], 5, { availability: "available", note: "Goals ticket 18: on Settings › Coach, signs the Coach out of ChatGPT; a saved API key takes over. Passes on otherwise." }),
  command("coach.next-provider", "Switch the Coach's provider", "Goals", "global", ["Alt+Shift+m"], 5, { availability: "available", note: "Goals ticket 17c: makes the next configured provider that can run the active one (the Coach model picker in Settings › Coach) and says which in a toast. Passes on when fewer than two can run." }),
  command("coach.draft-day", "Plan my day with the Coach", "Goals", "global", ["Alt+Shift+d"], 5, { availability: "available", note: "Goals ticket 19: the Plan sidebar's Draft my day (or Draft again): the Coach drafts today's schedule, shown dashed until accepted. Passes on when no Coach provider is connected or the Plan sidebar is not shown." }),
  command("coach.draft-week", "Plan the week with the Coach", "Goals", "global", ["Alt+Shift+w"], 5, { availability: "available", note: "Goals ticket 20: the Plan sidebar's Draft the week (or Draft again) beside the week calendar, e.g. after the Weekly review's planning step: the Coach drafts the week shown, primary goals protected. Passes on when no Coach provider is connected or the week's Plan sidebar is not shown." }),
  command("coach.accept-draft", "Accept Coach draft", "Goals", "global", ["Alt+Shift+k"], 5, { availability: "available", note: "Goals ticket 19: accepts every pending item of the Coach's draft shown (today's, or the week's: ticket 20) at once; single items have their own Accept buttons (Tab). Passes on when no draft is shown." }),
  command("coach.decline-draft", "Decline Coach draft", "Goals", "global", ["Alt+Shift+x"], 5, { availability: "available", note: "Goals ticket 19: declines every pending item of the Coach's draft shown (today's or the week's); nothing changes. Passes on when no draft is shown." }),
  command("coach.overflow-schedule", "Schedule tasks that don't fit", "Goals", "global", ["o then y"], 5, { availability: "available", note: "Goals ticket 28: Yes to the Coach draft's \"N tasks don't fit today. Schedule them tomorrow?\": drafts them onto the next day with room (around tasks and calendar events), shown dashed until accepted. Passes on when no draft asks." }),
  command("coach.overflow-drop", "Drop tasks that don't fit", "Goals", "global", ["o then d"], 5, { availability: "available", note: "Goals ticket 28: No to the Coach draft's \"Schedule them tomorrow?\": the tasks that didn't fit stay where they were. Passes on when no draft asks." }),
  command("coach.chat", "Show Coach sidebar", "Goals", "global", ["o then k"], 5, { availability: "available", note: "Goals ticket 22, read-only since ticket 29: shows or hides the Coach sidebar (what you asked, the documents, and every task the pending changes affect, each linked); the toolbar's Coach button does the same. Passes on when no Coach provider is connected." }),
  command("coach.bar", "Talk to the Coach", "Goals", "global", ["o then a"], 5, { availability: "available", note: "Goals ticket 29: focuses the Coach bar at the bottom of the page. Enter sends, Shift+Enter is a new line, Escape closes the reply (again: leaves the field). Its changes show dashed in place; the bar's × declines and ✓ accepts them, Review lists them one by one. Passes on when no Coach provider is connected." }),
  command("coach.attach", "Attach a document for the Coach", "Goals", "global", ["o then f"], 5, { availability: "available", note: "Goals ticket 29: opens the Coach bar's file picker (PDF, Word, text, Markdown, images; also drop or paste onto the bar). The Coach reads them and can turn them into tasks or attach them to tasks, as a draft. Passes on when no Coach provider is connected." }),
  command("coach.chat-clear", "New Coach conversation", "Goals", "global", ["Alt+Shift+j"], 5, { availability: "available", note: "Goals ticket 22: clears the Coach chat's history (its open draft stays). Passes on when the chat is not shown." }),
  command("coach.planning", "Plan a goal with the Coach", "Goals", "global", ["o then g"], 5, { availability: "available", note: "Goals ticket 23: opens a planning session about the goal page shown (else the season's first primary goal): ramble or type, answer the Coach's questions (arrow keys pick an option, the last is Something else…), and get a draft of new tasks and milestones. Also on the Season page, the goal page and the Weekly review's last step. Passes on when no Coach provider is connected." }),
  command("coach.planning-draft", "Draft the plan now", "Goals", "global", ["Alt+Shift+b"], 5, { availability: "available", note: "Goals ticket 23: in a planning session, skips the remaining questions and has the Coach draft the plan from what was said so far. Passes on when no session is open." }),
  command("coach.recommendation-schedule", "Update schedule from Coach recommendation", "Goals", "global", ["Alt+Shift+u"], 5, { availability: "available", note: "Goals ticket 21: on the Season page, the focused goal's recommendation (else the first): the Coach drafts the week to carry it out and Upcoming opens with the draft. Passes on when no recommendation is shown." }),
  command("coach.recommendation-chat", "Chat with coach about recommendation", "Goals", "global", ["Alt+Shift+i"], 5, { availability: "available", note: "Goals ticket 21: opens the Coach chat with the focused (else the first) recommendation as the message to send. Passes on when none is shown." }),
  command("season.capacity", "Set time for primary goals", "Goals", "global", ["Alt+Shift+h"], 5, { availability: "available", note: "Goals ticket 25: on the Season page with a Coach provider, focuses the hours a week you have for primary goals (Enter saves); the Coach's estimate warns when they need more. Passes on otherwise." }),
  command("coach.learn-patterns", "Learn patterns now", "Goals", "global", ["Alt+Shift+e"], 5, { availability: "available", note: "Goals ticket 24: Settings › Coach's Patterns › Learn now: the Coach learns from this season's goal tasks and ratings (it also does after each Weekly review). Elsewhere opens Settings › Coach. Each pattern's Edit and Delete are reached with Tab. Passes on when no Coach provider is connected." }),
  command("coach.recommendation-dismiss", "Dismiss Coach recommendation", "Goals", "global", ["Alt+Shift+z"], 5, { availability: "available", note: "Goals ticket 21: hides the focused (else the first) recommendation on the Season page for the rest of the season week. Passes on when none is shown." }),
  command("ritual.skip", "Skip ritual", "Goals", "global", ["Shift+z"], 5, { availability: "available", note: "Goals ticket 11: skips the ritual open in the right sidebar (no penalty); passes on when none is open. Close it to do it later." }),
  command("ritual.plan-clear", "No, I've got a clear idea", "Goals", "global", ["Shift+i"], 5, { availability: "available", note: "Goals ticket 13: answers the Weekly review's planning question with no and finishes it; passes on when the question is not shown (ticket 14b: the Check-in no longer asks it)." }),
  command("ritual.plan-help", "Yes, plan next week", "Goals", "global", ["Shift+y"], 5, { availability: "available", note: "Goals ticket 13: finishes the Weekly review and opens next week's schedule with the Plan sidebar; passes on when the question is not shown." }),
  command("project.goals", "Link project to goals", "Goals", "project", ["Shift+w"], 5, { availability: "available", note: "Goals ticket 02; passes on while Goals is hidden in Settings." }),
  command("project.sort-date", "Sort by date", "Projects", "project", ["d"], 2, { availability: "available", note: "Uses web project baseline D; macOS sorting subsection contradicts with Option+D. Focused task deadline takes precedence; focus the project header to sort." }),
  command("project.sort-priority", "Sort by priority", "Projects", "project", ["p"], 3, { note: "Web project baseline; macOS Option+P entry is disputed." }),
  command("project.sort-name", "Sort by name", "Projects", "project", ["n"], 2, { availability: "available", note: "Web project baseline; macOS Option+N entry is disputed." }),
  command("project.menu", "Project action menu", "Projects", "project", ["w"], 2, { availability: "available" }),
  command("view.first", "First task", "Navigation", "view", ["Ctrl+Home"], 2, { platformDefaults: { mac: ["Meta+ArrowUp"] } }),
  command("view.last", "Last task", "Navigation", "view", ["Ctrl+End"], 2, { platformDefaults: { mac: ["Meta+ArrowDown"] } }),
  command("upcoming.today", "Upcoming: go to today", "Upcoming", "upcoming", ["Home"], 4, { availability: "available", platformDefaults: { mac: ["Alt+Shift+y"] } }),
  command("upcoming.next-week", "Upcoming: next week", "Upcoming", "upcoming", ["Shift+ArrowRight"], 4, { availability: "available" }),
  command("upcoming.previous-week", "Upcoming: previous week", "Upcoming", "upcoming", ["Shift+ArrowLeft"], 4, { availability: "available" }),
  command("calendar.today", "Calendar: go to today", "Calendar", "calendar", ["t"], 4, { availability: "available", platformDefaults: { mac: ["t", "Alt+Shift+y"] }, note: "Windows Option+Shift+Y is unresolved and not silently adapted." }),
  command("calendar.next-week", "Calendar: next week", "Calendar", "calendar", ["Shift+ArrowRight"], 4, { availability: "available" }),
  command("calendar.previous-week", "Calendar: previous week", "Calendar", "calendar", ["Shift+ArrowLeft"], 4, { availability: "available" }),
  command("task.paste-file", "Paste file as a task", "Quick Add", "project", ["Primary+v"], 4, { availability: "available", note: "Native paste reads files in a project. Custom bindings require clipboard permission; browsers may expose only images and omit filenames." }),
  command("quick-add.description", "Reveal description", "Quick Add", "quick-add", ["ArrowDown"], 3),
  command("quick-add.actions", "Reveal additional actions", "Quick Add", "quick-add", ["Shift+ArrowDown"], 3),
  command("quick-add.deadline", "Choose deadline while composing", "Quick Add", "quick-add", ["{"], 3),
  command("task.deadline", "Choose deadline", "Task actions", "task", ["d"], 3, { note: "Changelog default; task context takes precedence over project sorting." }),
  command("task.clear-deadline", "Clear deadline", "Task actions", "task", ["Shift+d"], 3),
  // Print (⌘P) is not preserved: ⌘P opens the command palette.
  ...[["zoom-in", "Increase zoom", "Primary+="], ["zoom-out", "Decrease zoom", "Primary+-"], ["zoom-reset", "Reset zoom", "Primary+0"], ["focus-next", "Advance focus", "Tab"], ["focus-previous", "Reverse focus", "Shift+Tab"], ["history-back", "Browser history back", "Primary+["], ["history-forward", "Browser history forward", "Primary+]"]].map(([id, label, key]) => command(`native.${id}`, label!, "Browser", "global", [key!], 0, { availability: "native", ...(id === "history-back" ? { platformDefaults: { windows: ["Alt+ArrowLeft"], linux: ["Alt+ArrowLeft"] } } : id === "history-forward" ? { platformDefaults: { windows: ["Alt+ArrowRight"], linux: ["Alt+ArrowRight"] } } : {}), note: "Preserved browser behavior; customization is unavailable." })),
  ...[["reporting", "Reporting", "g then a"], ["productivity", "Productivity", "o then p"], ["notifications", "Notifications", "o then n"], ["comments", "Task comments", "c"], ["assignee", "Choose assignee", "Shift+r"], ["share", "Share project", "Shift+s"], ["sort-assignee", "Sort by assignee", "r"], ["insights", "Project Insights", "i"], ["project-comments", "Project comments", "c"]].map(([id, label, key]) => command(`excluded.${id}`, label!, "Deferred collaboration", "global", [key!], 0, { availability: "excluded" })),
  ...[["global-capture", "Desktop global capture", "Alt+Space"], ["global-voice", "Desktop global voice capture (new installs)", "Alt+Shift+r"], ["global-voice-legacy", "Desktop global voice capture (existing installs)", "Alt+Shift+Space"], ["window-toggle", "Show/hide desktop window", "Meta+Ctrl+t"], ["window-duplicate", "Duplicate desktop window", "Primary+Shift+n"], ["window-home", "New desktop Home window", "Primary+Alt+Shift+n"], ["window-pin", "Keep desktop window above others", "Meta+Alt+f"]].map(([id, label, key]) => command(`excluded.${id}`, label!, "Desktop", "global", [key!], 0, { availability: "excluded", ...(id === "global-capture" ? { platformDefaults: { windows: ["Ctrl+Space"] } } : id === "global-voice-legacy" ? { platformDefaults: { windows: ["Alt+Space"] } } : id === "window-pin" ? { platformDefaults: { windows: ["Ctrl+F11"] } } : {}), note: "Native desktop capability; see research for Windows and legacy alternatives." })),
  command("disputed.windows-calendar", "Windows calendar Option+Shift+Y", "Research discrepancies", "calendar", ["Alt+Shift+y"], 0, { availability: "disputed", note: "Source prints Option; this alternative is not enabled." }),
  ...[["recurring-archive", "Complete and archive recurring task (Shift+Click)"], ["mouse-edit", "Edit with Option/Alt+Click"], ["mouse-select", "Toggle selection with Command/Control+Click"], ["mouse-multiselect", "Select multiple tasks with modifier/Shift+Click"]].map(([id, label]) => command(`excluded.${id}`, label!, "Mouse gestures", "global", [], 0, { availability: "excluded" })),
  ...[["priority", "p1–p4 priority tokens"], ["project", "#project token"], ["section", "/section token"], ["assignee", "+assignee token"], ["label", "%label and legacy @label tokens"], ["reminder", "!time reminder token"], ["deadline", "{date} deadline token"], ["date", "Natural-language date, time and recurrence"]].map(([id, label]) => command(`syntax.${id}`, label!, "Text syntax", "quick-add", [], 0, { availability: "excluded", note: "Text parsing is separate from keyboard customization; existing parsing is preserved." })),
  ...[["capture", "Mobile capture (Command/Control+N)"], ["routes", "Mobile Inbox/Today/Upcoming (modifier+1/2/3)"], ["lists", "Mobile list/label/filter navigation (modifier+4/5)"], ["create", "Mobile project/label/filter creation (modifier+Shift+P/L/F)"], ["search", "Mobile search (modifier+F)"], ["settings", "Mobile settings (modifier+,)"], ["sync", "Mobile synchronization (modifier+S)"], ["top", "Android top task creation (Ctrl+Shift+N)"], ["comment", "Android save comment (Ctrl+Enter)"], ["urgent", "iOS urgent reminder (!time!)"]].map(([id, label]) => command(`mobile.${id}`, label!, "Mobile", "global", [], 0, { availability: "excluded", note: "Separate mobile hardware-keyboard scope; source duplicates label/filter modifier+5." })),
].map(item => (["general.dismiss", "task.previous", "task.next", "task.left", "task.right", "view.first", "view.last", "task.add-bottom", "task.add-top", "editor.submit-below", "editor.save-below", "editor.save-above", "editor.save", "editor.previous", "editor.next", "task.complete", "task.details", "task.edit", "task.date", "task.clear-date", "task.menu", "task.select", "task.toolbar", "task.delete", "navigation.labels", "navigation.filters", "task.priority-1", "task.priority-2", "task.priority-3", "task.priority-4", "task.priority", "task.labels", "task.deadline", "task.clear-deadline", "task.copy-url", "project.sort-priority", "quick-add.description", "quick-add.actions", "quick-add.deadline"].includes(item.id) ? { ...item, availability: "available" as const } : item));

export interface KeyboardPreferences {
  version: 1;
  registryVersion: number;
  overrides: Record<string, string[]>;
  platforms: Partial<Record<Platform, Record<string, string[]>>>;
  // Previous complete effective sets permit safe default migrations without overwriting customizations.
  lastEffective?: Partial<Record<Platform, Record<string, string[]>>>;
}
export const REGISTRY_VERSION = 1;
export const defaultPreferences = (): KeyboardPreferences => ({ version: 1, registryVersion: REGISTRY_VERSION, overrides: {}, platforms: {} });
export function adaptBinding(binding: string, platform: Platform) { return binding.replaceAll("Primary+", platform === "mac" ? "Meta+" : "Ctrl+"); }
export function effectiveBindings(id: string, preferences: KeyboardPreferences, platform: Platform, registry = keyboardCommands): string[] {
  const item = registry.find(command => command.id === id);
  const bindings = preferences.platforms[platform]?.[id] ?? preferences.overrides[id] ?? item?.platformDefaults?.[platform] ?? item?.defaults ?? [];
  return bindings.map(binding => adaptBinding(binding, platform));
}
export interface BindingError { commandId: string; platform: Platform; message: string; otherId?: string }
const modifiers = ["Meta", "Ctrl", "Alt", "Shift", "Primary"];
export function normalizeBinding(binding: string): string | null {
  const steps = binding.split(/\s+then\s+/i);
  if (!steps.length || steps.length > 3) return null;
  const normalized = steps.map(step => {
    const parts = step.trim().split("+");
    const key = parts.pop();
    if (!key || !parts.every(part => modifiers.includes(part)) || new Set(parts).size !== parts.length || (parts.includes("Primary") && (parts.includes("Ctrl") || parts.includes("Meta")))) return null;
    if (!(key.length === 1 || /^(Space|Enter|Escape|Backspace|Delete|Home|End|PageUp|PageDown|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|F\d{1,2})$/.test(key))) return null;
    return [...modifiers.filter(modifier => parts.includes(modifier)), key.length === 1 ? key.toLowerCase() : key].join("+");
  });
  return normalized.some(step => step === null) ? null : normalized.join(" then ");
}
export function reservedBinding(binding: string, platform: Platform): string | null {
  for (const step of binding.split(" then ")) {
    if (/^(Tab|Shift\+Tab)$/.test(step)) return "Tab is reserved for normal focus traversal.";
    if (/^(Meta\+q|Meta\+w|Meta\+t|Meta\+n|Meta\+l|Meta\+Shift\+[ntw]|Ctrl\+w|Ctrl\+t|Ctrl\+n|Ctrl\+l|Ctrl\+Shift\+[ntw]|Alt\+F4|Ctrl\+Alt\+Delete|F5|F11|F12)$/.test(step)) return "This combination is reserved by the browser or operating system.";
    // Hide, Hide Others, Minimize, Settings and window cycling belong to the Mac app menu (Tauri shell and browsers).
    if (platform === "mac" && /^(Meta\+Space|Meta\+Tab|Meta\+h|Meta\+Alt\+h|Meta\+m|Meta\+,|Meta\+`|Ctrl\+Arrow(Up|Down|Left|Right))$/.test(step)) return "This combination is reserved by macOS.";
  }
  return null;
}
// Specialized contexts have explicit dispatch precedence. Global bindings overlap every app context.
/** Contexts that own the keyboard while active; global keys rest. */
const exclusive = new Set<CommandContext>(["editor", "quick-add", "move"]);
export function contextsOverlap(a: CommandContext, b: CommandContext) { return a === b || (a === "global" && !exclusive.has(b)) || (b === "global" && !exclusive.has(a)); }
export function validatePreferences(preferences: KeyboardPreferences, registry = keyboardCommands): BindingError[] {
  const errors: BindingError[] = [];
  for (const platform of ["mac", "windows", "linux"] as const) {
    const assignments: { command: KeyboardCommand; binding: string }[] = [];
    for (const item of registry) {
      const override = preferences.platforms[platform]?.[item.id] ?? preferences.overrides[item.id];
      if (["excluded", "native", "disputed"].includes(item.availability)) {
        if (override !== undefined) errors.push({ commandId: item.id, platform, message: "This action cannot be customized in the browser." });
        continue;
      }
      const seen = new Set<string>();
      for (const binding of effectiveBindings(item.id, preferences, platform, registry)) {
        const normalized = normalizeBinding(binding);
        const reserved = normalized && reservedBinding(normalized, platform);
        if (!normalized || reserved || seen.has(normalized)) {
          errors.push({ commandId: item.id, platform, message: reserved ?? (!normalized ? "Use a key, chord or up to three sequence steps." : "Duplicate binding for this action.") });
          continue;
        }
        seen.add(normalized);
        assignments.push({ command: item, binding: normalized });
      }
    }
    for (let i = 0; i < assignments.length; i++) for (let j = i + 1; j < assignments.length; j++) {
      const a = assignments[i]!; const b = assignments[j]!;
      if (a.command.id === b.command.id || !contextsOverlap(a.command.context, b.command.context)) continue;
      if (a.binding === b.binding || a.binding.startsWith(b.binding + " then ") || b.binding.startsWith(a.binding + " then ")) {
        errors.push({ commandId: a.command.id, otherId: b.command.id, platform, message: `Conflicts with ${b.command.label} in overlapping contexts (including sequence prefixes).` });
      }
    }
    for (const id of Object.keys({ ...preferences.overrides, ...preferences.platforms[platform] })) {
      if (!registry.some(item => item.id === id)) errors.push({ commandId: id, platform, message: "Unknown action. Update or reset this saved assignment." });
    }
  }
  return errors;
}
export function parsePreferences(value: unknown): KeyboardPreferences {
  if (value === null || value === undefined) return defaultPreferences();
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid shortcut preferences.");
  const input = value as Record<string, unknown>;
  if (input.version !== 1 || !Number.isInteger(input.registryVersion)) throw new Error("Unsupported shortcut preference version. Your saved settings have been retained.");
  const parseMap = (map: unknown): Record<string, string[]> => {
    if (!map || typeof map !== "object" || Array.isArray(map) || Object.keys(map).length > 200) throw new Error("Invalid binding assignments.");
    const result: Record<string, string[]> = {};
    for (const [id, bindings] of Object.entries(map)) {
      if (!Array.isArray(bindings) || bindings.length > 8 || bindings.some(binding => typeof binding !== "string" || binding.length > 100)) throw new Error("Invalid binding set.");
      // Retired Home assignments must not invalidate other saved shortcuts.
      if (id === "navigation.home") continue;
      result[id] = bindings as string[];
    }
    return result;
  };
  const overrides = parseMap(input.overrides);
  const platforms: KeyboardPreferences["platforms"] = {};
  if (!input.platforms || typeof input.platforms !== "object" || Array.isArray(input.platforms)) throw new Error("Invalid platform preferences.");
  for (const [platform, map] of Object.entries(input.platforms)) {
    if (!["mac", "windows", "linux"].includes(platform)) throw new Error("Unsupported platform.");
    platforms[platform as Platform] = parseMap(map);
  }
  const lastEffective: KeyboardPreferences["lastEffective"] = {};
  if (input.lastEffective && typeof input.lastEffective === "object") for (const platform of ["mac", "windows", "linux"] as const) {
    const map = (input.lastEffective as Record<string, unknown>)[platform];
    if (map) lastEffective[platform] = parseMap(map);
  }
  return { version: 1, registryVersion: input.registryVersion as number, overrides, platforms, lastEffective };
}
export function snapshotPreferences(preferences: KeyboardPreferences, registry = keyboardCommands): KeyboardPreferences {
  return { ...preferences, registryVersion: REGISTRY_VERSION, lastEffective: Object.fromEntries((["mac", "windows", "linux"] as const).map(platform => [platform, Object.fromEntries(registry.filter(item => !["excluded", "native", "disputed"].includes(item.availability)).map(item => [item.id, effectiveBindings(item.id, preferences, platform, registry)]))])) };
}
export function safePreferences(preferences: KeyboardPreferences, platform: Platform, registry = keyboardCommands): { preferences: KeyboardPreferences; errors: BindingError[] } {
  const errors = validatePreferences(preferences, registry);
  if (!errors.length) return { preferences, errors };
  // Retain the prior saved configuration, suppressing new conflicting defaults. Never replace user overrides.
  const previous = preferences.lastEffective?.[platform];
  const platforms = { ...preferences.platforms, [platform]: { ...preferences.platforms[platform] } };
  for (const item of registry) {
    if (previous) platforms[platform]![item.id] = previous[item.id] ?? [];
    else if (errors.some(error => error.platform === platform && (error.commandId === item.id || error.otherId === item.id))) platforms[platform]![item.id] = [];
  }
  return { preferences: { ...preferences, platforms }, errors };
}
export function suggestBinding(id: string, preferences: KeyboardPreferences, platform: Platform, registry = keyboardCommands): string | null {
  for (const binding of ["Alt+Shift+1", "Alt+Shift+2", "Alt+Shift+3", "Alt+Shift+4", "Alt+Shift+5", "Alt+Shift+6", "Alt+Shift+7", "Alt+Shift+8", "Alt+Shift+9"]) {
    const next = { ...preferences, platforms: { ...preferences.platforms, [platform]: { ...preferences.platforms[platform], [id]: [binding] } } };
    if (!validatePreferences(next, registry).some(error => error.platform === platform && (error.commandId === id || error.otherId === id))) return binding;
  }
  return null;
}
export interface KeyInput { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; repeat: boolean }
export function bindingFromEvent(event: KeyInput): string | null {
  if (["Meta", "Control", "Alt", "Shift", "Dead", "Process", "Unidentified"].includes(event.key)) return null;
  // Symbols already encode Shift in their produced character (e.g. ? and {).
  const shift = event.shiftKey && (event.key.length > 1 || /[a-z ]/i.test(event.key));
  return normalizeBinding([event.metaKey && "Meta", event.ctrlKey && "Ctrl", event.altKey && "Alt", shift && "Shift", event.key === " " ? "Space" : event.key].filter(Boolean).join("+"));
}
export interface DispatchCommand { id: string; bindings: string[]; repeat?: boolean; allowInEditor?: boolean; allowInModal?: boolean; handle?: () => void | boolean }
export class KeyboardDispatcher {
  private prefix: string[] = []; private expiresAt = 0; private context = "";
  reset() { this.prefix = []; this.expiresAt = 0; }
  dispatch(event: KeyInput, commands: DispatchCommand[], context: string, now = Date.now(), environment: { typing?: boolean; modal?: boolean; composing?: boolean } = {}): { consumed: boolean; commandId?: string } {
    if (environment.composing) { this.reset(); return { consumed: false }; }
    commands = commands.filter(command => (!environment.typing || command.allowInEditor) && (!environment.modal || command.allowInModal));
    if (context !== this.context || now > this.expiresAt || event.key === "Escape") this.reset();
    this.context = context;
    const step = bindingFromEvent(event);
    if (!step) { this.reset(); return { consumed: false }; }
    const candidate = [...this.prefix, step].join(" then ");
    const exact = commands.filter(command => (!event.repeat || command.repeat) && command.bindings.some(binding => normalizeBinding(binding) === candidate));
    if (exact.length) {
      this.reset();
      for (const command of exact) {
        if (command.handle?.() !== false) return { consumed: true, commandId: command.id };
      }
      return { consumed: false };
    }
    if (!event.repeat && commands.some(command => command.bindings.some(binding => normalizeBinding(binding)?.startsWith(candidate + " then ")))) {
      this.prefix.push(step); this.expiresAt = now + 1000; return { consumed: true };
    }
    this.reset(); return { consumed: false };
  }
}
