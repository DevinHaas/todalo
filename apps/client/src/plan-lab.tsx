// Dev-only lab (plan.html): the proposed Plan mode, one planning mode on the calendar
// at four scopes, drawn with the app's real calendar (TodaySchedule, CalendarView and
// their dashed draft blocks), Sprout and tokens. ?screen=today | week | week-handover | goal
// (&from=week) | season | entry-today | entry-upcoming,
// &frame=mac-inplace | mac-overlay | phone-inplace | phone-overlay shows it inside the app.
// Nothing is wired up: no server, every action is a no-op.
import "@fontsource-variable/geist";
import "./ui/styles.css";
import "./evening-review.css";
import "./talk-lab.css";
import "./plan-lab.css";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { ArrowLeft, ArrowUp, AudioLines, MessagesSquare, PanelRight, Paperclip, Sparkles, GripVertical, LayoutList, SlidersHorizontal, BatteryFull, CalendarClock, CalendarDays, Check, ChevronDown, Inbox, Keyboard, LayoutGrid, Mic, MoonStar, PanelLeft, Plus, Search, Signal, Square, Sunrise, Volume2, Wifi, X } from "lucide-react";
import { CalendarView, DisplayOverride, TodaySchedule, type DraftBlock, type ScheduleSlots } from "./schedule-views";
import type { TaskDto } from "./tasks";
import { PlanSidebar, type PlanRowData, type PlanSlots } from "./plan-views";
import type { PlanGroup } from "./schedule";
import { defaultDisplay } from "./schedule";
import type { CalendarEventDto } from "./calendar";
import { Sprout as SproutMark } from "./sprout-face";
import { Button } from "./ui";

type Scope = "today" | "week" | "goal" | "season";
const colors = { qc: "#c0392b", run: "#3f9c5a", family: "#8b5cd6", health: "#3f9c5a" } as const;
const at = (days: number, h: number, m = 0) => { const date = new Date(); date.setDate(date.getDate() + days); date.setHours(h, m, 0, 0); return date; };
const monday = (() => { const date = at(0, 0); date.setDate(date.getDate() - ((date.getDay() + 6) % 7)); return date; })();
const onWeekday = (weekday: number, h: number, m = 0) => { const date = new Date(monday); date.setDate(date.getDate() + weekday); date.setHours(h, m, 0, 0); return date; };
const task = (id: string, title: string, projectId: keyof typeof colors | null, start: Date | null, end: Date | null = null): TaskDto => ({
  id, title, description: null, status: "todo", priority: 4, projectId, sectionId: null, parentId: null,
  dueDate: start?.toISOString() ?? null, dueDateEnd: end?.toISOString() ?? null, deadline: null,
  completedAt: null, labelIds: [], recurrence: null, updatedAt: new Date().toISOString(), horizon: null, createdAt: new Date().toISOString(),
});
const event = (id: string, title: string, start: Date, end: Date): CalendarEventDto => ({ id, title, start: start.toISOString(), end: end.toISOString(), allDay: false, htmlLink: null, color: "#7a8699" });
const draft = (itemId: string, title: string, start: Date, minutes: number, color: string | null, op: DraftBlock["op"] = "add"): DraftBlock =>
  ({ itemId, op, taskId: op === "add" ? null : itemId, title, start, end: new Date(start.getTime() + minutes * 60_000), color });
const slots = (draftBlocks: DraftBlock[]): ScheduleSlots => ({
  row: () => null, open() {}, complete() {}, remove() {}, slot() {},
  planner: { taskColor: (item) => item.projectId ? colors[item.projectId as keyof typeof colors] ?? null : null, change: async () => undefined, unschedule() {}, draft: draftBlocks },
});

// ---------- the three layers ----------

const titles: Record<Scope, string> = { today: "Plan today", week: "Plan the week", goal: "Plan a goal", season: "Plan the season" };
/** Where Plan mode is shown: inside the app (sidebar or tab bar stay) or as a full-screen overlay. */
type Frame = "" | "mac-inplace" | "mac-overlay" | "phone-inplace" | "phone-overlay";
const FrameContext = createContext<Frame>("");
function PlanMode({ scope, ritual, back, children, tray, talk }: { scope: Scope; ritual?: string; back?: string; children: ReactNode; tray?: ReactNode; talk: ReactNode }) {
  const frame = useContext(FrameContext);
  const classes = ["plan-mode", frame.endsWith("inplace") && "embedded", frame.startsWith("phone") && "phone"].filter(Boolean).join(" ");
  return <div className={classes} data-plan-scope={scope}>
    <header className="plan-top ui">
      <SproutMark size={22} still />
      <span className="plan-title">{titles[scope]}</span>
      {ritual && <span className="plan-ritual">· {ritual}</span>}
      <span className="flex-1" />
      {back && <Button type="button" variant="outline" size="sm" className="rounded-full" data-plan-back=""><ArrowLeft />Back to {back}</Button>}
      <Button type="button" variant="ghost" size="icon-sm" className="text-brand" aria-label="Sprout reads aloud" aria-pressed="true"><Volume2 /></Button>
      <Button type="button" size="sm">Done</Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Close"><X /></Button>
    </header>
    <div className="plan-canvas">
      {children}
      <div className="plan-dock ui">{tray}{talk}</div>
    </div>
  </div>;
}

/** The To-plan tray: Plan sidebar's groups as draggable chips. */
function Tray({ count, chips, dragging }: { count: number; chips: [string, keyof typeof colors | null, boolean?][]; dragging?: string }) {
  return <div className="plan-tray" aria-label="To plan">
    <span className="plan-tray-label">To plan <small>{count}</small><ChevronDown className="size-3.5 text-muted-foreground" /></span>
    <div className="plan-chips">{chips.map(([title, project, late]) =>
      <span key={title} className={`plan-chip${late ? " late" : ""}${dragging === title ? " dragging" : ""}`}><i style={{ background: project ? colors[project] : "var(--color-muted-foreground)" }} />{title}</span>)}</div>
  </div>;
}

type MicState = "idle" | "speaking" | "listening" | "thinking";
/** The Coach bar, expanded: Sprout's question, answers as chips, the voice bar and the draft's decide pill. */
function Talk({ question, hint, answers, picked, mic, caption, changes, dots }: {
  question: string; hint?: string; answers?: string[]; picked?: string; mic: MicState; caption: ReactNode; changes?: string; dots?: string[];
}) {
  return <div className="plan-talk" aria-label="Sprout">
    <div className="plan-ask"><SproutMark size={24} still /><div><p>{question}</p>{hint && <small>{hint}</small>}</div></div>
    {answers && <div className="plan-answers">{answers.map(answer => <button key={answer} type="button" className="er-chip" aria-pressed={answer === picked}>{answer === picked && <Check size={12} style={{ verticalAlign: -1, marginRight: 4 }} />}{answer}</button>)}</div>}
    <div className="plan-say">
      <button type="button" className="er-icon small" aria-label="Type instead"><Keyboard /></button>
      <button type="button" className={`er-mic ${mic === "listening" ? "on" : mic}`} aria-label={mic === "speaking" ? "Stop Sprout" : "Talk"}>
        {mic === "speaking" ? <Square /> : mic === "thinking" ? <span className="talk-dots"><i /><i /><i /></span> : <Mic />}
      </button>
      <span className="talk-caption text-sm">{mic === "speaking" && <span className="talk-wave"><i /><i /><i /><i /><i /></span>}{caption}</span>
      {changes && <span className="plan-decide"><span className="dots">{(dots ?? []).map((color, index) => <i key={index} style={{ background: color }} />)}</span>{changes}
        <button type="button" className="no" aria-label="Decline all"><X /></button><button type="button" className="yes" aria-label="Accept all"><Check /></button></span>}
    </div>
  </div>;
}

const week = (children: ReactNode) => <DisplayOverride value={{ ...defaultDisplay, layout: "calendar", calendarRange: "week", set() {} }}>{children}</DisplayOverride>;

// ---------- the four scopes ----------

const screens: Record<string, () => ReactNode> = {
  // Today, opened by the Check-in: the morning's draft forms on today's grid while Sprout asks.
  today: () => {
    const now = at(0, 7, 45);
    const tasks = [task("t1", "QC exercises 4 to 6", "qc", at(0, 13), at(0, 14, 30)), task("t2", "Lunch with Mia", null, at(0, 12), at(0, 13))];
    const blocks = [
      draft("d1", "QC exam prep: past paper 2", at(0, 8, 30), 90, colors.qc),
      draft("d2", "Call the insurance", at(0, 11), 20, null),
      draft("d3", "Easy run, 5k", at(0, 17, 30), 40, colors.run),
    ];
    return <PlanMode scope="today" ritual="Check-in"
      tray={<Tray count={9} dragging="Book dentist" chips={[["Book dentist", "health", true], ["Call the insurance", null, true], ["QC exercise 7", "qc"], ["Read chapter 5", "qc"], ["Write to Urgrosi", "family"], ["Renew passport", null], ["Plan Mia's birthday", "family"]]} />}
      talk={<Talk question="Your morning is free until lunch. Put the past paper there, while you're fresh?" hint="3 changes drafted on your day · drag from To plan to add more"
        answers={["Yes, 8:30", "Run first, then QC", "Something else…"]} picked="Yes, 8:30" mic="listening" caption={<>Listening… <q>yes, and the run after work</q></>}
        changes="3 changes" dots={[colors.qc, "#7a8699", colors.run]} />}>
      <div className="calendar flex min-h-0 flex-1 flex-col"><TodaySchedule tasks={tasks} events={[event("e1", "Team sync", at(0, 10), at(0, 10, 45))]} slots={slots(blocks)} now={now} /></div>
    </PlanMode>;
  },

  // Week, opened by the Weekly review after its ratings: runs and QC blocks drafted across the week.
  week: () => {
    return <PlanMode scope="week" ritual="Weekly review"
      tray={weekTray}
      talk={<Talk question="Both primary goals want your mornings. I gave runs Tue, Thu and Sat, and QC Wed and Fri. Does that split work?"
        hint="5 changes on your week · you can move any dashed block yourself" answers={["Looks good", "More QC", "Fewer runs", "Something else…"]}
        mic="speaking" caption="Tap to interrupt" changes="5 to add" dots={[colors.run, colors.qc]} />}>
      {weekCanvas()}
    </PlanMode>;
  },

  // The hand-over: Sprout offers to plan a goal from inside the week, and comes back after.
  "week-handover": () => <PlanMode scope="week" ritual="Weekly review"
    tray={weekTray}
    talk={<Talk question="Your half marathon has no milestone after week 4, so I can't tell if these runs are enough. Plan that goal now? Your week stays as it is, and we come back here."
      hint="Plan a goal · Run a half marathon" answers={["Yes, plan the half marathon", "Not now", "Something else…"]} picked="Yes, plan the half marathon"
      mic="thinking" caption="Opening the goal…" changes="5 to add" dots={[colors.run, colors.qc]} />}>
    {weekCanvas()}
  </PlanMode>,
};

const weekTray = <Tray count={14} chips={[["Book dentist", "health", true], ["QC exercise 7", "qc"], ["Read chapter 5", "qc"], ["Write to Urgrosi", "family"], ["Renew passport", null], ["Plan Mia's birthday", "family"], ["Tax letter", null]]} />;
function weekCanvas() {
    const tasks = [task("w1", "QC lecture", "qc", onWeekday(1, 9), onWeekday(1, 11)), task("w2", "QC lecture", "qc", onWeekday(3, 9), onWeekday(3, 11)), task("w3", "Dinner at Urgrosi", "family", onWeekday(5, 18), onWeekday(5, 20, 30))];
    const blocks = [
      draft("r1", "Easy run, 5k", onWeekday(1, 6, 30), 40, colors.run), draft("r2", "Intervals 6×400m", onWeekday(3, 6, 30), 45, colors.run), draft("r3", "Long run, 12k", onWeekday(5, 8), 75, colors.run),
      draft("q1", "Past paper 2", onWeekday(2, 8, 30), 90, colors.qc), draft("q2", "Past paper 3", onWeekday(4, 8, 30), 90, colors.qc),
    ];
    const events = [event("e1", "Team sync", onWeekday(0, 10), onWeekday(0, 10, 45)), event("e2", "Team sync", onWeekday(2, 10), onWeekday(2, 10, 45)), event("e3", "Launch review", onWeekday(3, 15), onWeekday(3, 16, 30))];
    return week(<CalendarView tasks={tasks} events={events} slots={slots(blocks)} />);
}

const moreScreens: Record<string, () => ReactNode> = {
  // Goal: the planning session in the bar; milestones on the goal's strip, tasks on the week.
  goal: () => {
    const blocks = [draft("r1", "Easy run, 5k", onWeekday(1, 6, 30), 40, colors.run), draft("r2", "Intervals 6×400m", onWeekday(3, 6, 30), 45, colors.run), draft("r3", "Long run, 12k", onWeekday(5, 8), 75, colors.run)];
    const handedOver = new URLSearchParams(location.search).get("from") === "week";
    return <PlanMode scope="goal" ritual={handedOver ? "from your week" : undefined} back={handedOver ? "the week" : undefined}
      talk={<Talk question="What should the 10k checkpoint in week 9 mean, so you know you reached it?" hint="Question 3 of up to 5 · Run a half marathon"
        answers={["Under 60 minutes", "Just finish it", "Something else…"]} mic="listening" caption={<>Listening… <q>under an hour, without walking</q></>}
        changes="3 runs · 1 milestone" dots={[colors.run]} />}>
      <div className="plan-strip">
        <div className="plan-strip-head"><span className="er-dot" style={{ background: colors.run }} /><b>Run a half marathon</b><span>Primary · season week 6 of 12 · target: finish the half on Jan 17</span></div>
        <div className="plan-track">
          <div className="line" /><div className="done" style={{ width: "45%", background: colors.run }} /><div className="now" style={{ left: "45%" }} />
          <span className="plan-mile reached" style={{ left: "14%", color: colors.run }}><i />5k non-stop</span>
          <span className="plan-mile reached" style={{ left: "32%", color: colors.run }}><i />8k long run</span>
          <span className="plan-mile draft" style={{ left: "70%" }}><i />10k under 60 min · new</span>
          <span className="plan-mile target" style={{ left: "97%", color: colors.run }}><i />Half · Jan 17</span>
        </div>
      </div>
      {week(<CalendarView tasks={[task("w1", "QC lecture", "qc", onWeekday(1, 9), onWeekday(1, 11))]} events={[event("e1", "Team sync", onWeekday(0, 10), onWeekday(0, 10, 45))]} slots={slots(blocks)} />)}
    </PlanMode>;
  },

  // Season: weeks as columns, goals as lanes; Sprout's suggestion is a dashed lane.
  season: () => {
    const lane = (name: string, tier: string, color: string, target: string, sub: string, marks: [number, "reached" | "open" | "new"][], dashed = false) =>
      <div className={`plan-lane${dashed ? " suggested" : ""}`} key={name}>
        <div className="who"><small>{tier}</small>{name}</div>
        <div className={`bar${dashed ? " dashed" : ""}`} style={{ gridColumn: "2 / 14", background: `color-mix(in oklch, ${color} 22%, transparent)`, color }}>
          {marks.map(([week, kind]) => <span key={week} className={`m ${kind}`} style={{ left: `calc(${(week - .5) / 12 * 100}% - 6px)` }} />)}
        </div>
        <div className="target">{target}<small>{sub}</small></div>
      </div>;
    return <PlanMode scope="season" ritual="Season setup"
      talk={<Talk question="Three primary goals leave little room. Should family time be secondary, so it's the first to give way in a busy week?"
        hint="Season Oct 26 – Jan 17 · 12 weeks" answers={["Yes, make it secondary", "Keep all three", "Something else…"]} mic="thinking" caption="Sprout is thinking…"
        changes="1 goal · 2 milestones" dots={[colors.health, colors.run]} />}>
      <div className="plan-season">
        <div className="plan-weeks"><span /> {Array.from({ length: 12 }, (_, index) => <span key={index} className={index === 5 ? "cur" : ""}>W{index + 1}</span>)}<span /></div>
        {lane("Pass the QC exam", "Primary", colors.qc, "Grade 5.0 or better", "exam Jan 14", [[3, "reached"], [7, "open"], [11, "open"]])}
        {lane("Run a half marathon", "Primary", colors.run, "Finish the half", "race Jan 17", [[2, "reached"], [4, "reached"], [9, "new"]])}
        {lane("Be there for family", "Primary → secondary?", colors.family, "Dinner every Sunday", "12 of 12 weeks", [[4, "reached"], [8, "open"]])}
        {lane("Sleep 7 hours", "Suggested", "#7a8699", "7 h on 5 nights a week", "Sprout: your energy ratings drop after short nights", [[6, "new"]], true)}
      </div>
    </PlanMode>;
  },
};

// ---------- the app around it ----------

/** The Mac sidebar, static, with the app's own classes (styles.css): what stays visible in place. */
function MacSidebar({ scope }: { scope: Scope }) {
  const item = (icon: ReactNode, label: string, extra?: ReactNode, active = false) =>
    <li key={label}><a className={`nav-item${active ? " active" : ""}`}>{icon}<span>{label}</span>{extra}</a></li>;
  const dot = (color: string) => <span className="lab-dot" style={{ background: color }} />;
  return <aside className="sidebar" aria-label="Sidebar">
    <div className="lab-side-top"><button type="button" className="account-trigger"><span className="lab-avatar">D</span>Devin<ChevronDown className="chevron" /></button>
      <button type="button" className="icon-button" aria-label="Toggle sidebar"><PanelLeft /></button></div>
    <div className="add-row"><button type="button" className="add-task"><Plus /><span>Add task</span></button><span className="icon-button brand"><AudioLines /></span></div>
    <nav className="sidebar-nav">
      <ul className="nav">
        {item(<Search />, "Search")}{item(<Inbox />, "Inbox", <span className="nav-badge">3</span>)}
        {item(<CalendarClock />, "Today", <span className="nav-badge">9</span>, scope === "today")}{item(<CalendarDays />, "Upcoming", undefined, scope === "week")}
      </ul>
      <section><div className="lab-side-head">Rituals</div><ul className="nav">
        {item(<Sunrise />, "Check-in", scope === "today" ? <span className="nav-badge lab-live">Planning</span> : <span className="nav-badge">Done</span>)}
        {item(<CalendarDays />, "Weekly review", scope === "week" ? <span className="nav-badge lab-live">Planning</span> : undefined)}
        {item(<MoonStar />, "Evening review")}
      </ul></section>
      <section><div className="lab-side-head">Season</div><ul className="nav">{item(<span className="lab-season">6/12</span>, "Winter season", undefined, scope === "season")}</ul></section>
      <section><div className="lab-side-head">Goals</div><ul className="nav">
        {item(dot(colors.qc), "Pass the QC exam")}{item(dot(colors.run), "Run a half marathon", undefined, scope === "goal")}{item(dot(colors.family), "Be there for family")}
      </ul></section>
      <section><div className="lab-side-head">Projects</div><ul className="nav">{item(<span className="lab-hash">#</span>, "QC")}{item(<span className="lab-hash">#</span>, "Health")}{item(<span className="lab-hash">#</span>, "Family")}</ul></section>
    </nav>
  </aside>;
}

function PhoneStatus() {
  return <div className="lab-status"><b>9:41</b><span><Signal /><Wifi /><BatteryFull /></span></div>;
}

/** The phone's tab bar from the work in progress (mobile-nav.tsx): Inbox, Today, Upcoming, Browse. */
function TabBar({ active }: { active: number }) {
  const today = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4.5" width="18" height="16.5" rx="3" /><path d="M8 2.5v4M16 2.5v4" />
    <text x="12" y="18.25" textAnchor="middle" fontSize="9" fontWeight="700" fill="currentColor" stroke="none" fontFamily="system-ui, sans-serif">{new Date().getDate()}</text></svg>;
  const tabs: [string, ReactNode][] = [["Inbox", <Inbox key="i" />], ["Today", today], ["Upcoming", <CalendarDays key="u" />], ["Browse", <LayoutGrid key="b" />]];
  return <nav className="lab-tabbar" aria-label="Tabs" style={{ "--tab-index": active } as React.CSSProperties}>
    <span className="lab-tab-indicator" aria-hidden="true" />
    {tabs.map(([label, icon], index) => <span key={label} className="lab-tab" data-active={index === active || undefined}>{icon}<span>{label}</span></span>)}
  </nav>;
}

function Framed({ frame, scope, children }: { frame: Frame; scope: Scope; children: ReactNode }) {
  const plan = <FrameContext.Provider value={frame}>{children}</FrameContext.Provider>;
  if (frame === "mac-inplace") return <div className="lab-desk"><div className="mac-window"><i className="lab-lights"><b /><b /><b /></i>
    <div className="app-shell"><MacSidebar scope={scope} /><div className="inset">{plan}</div></div></div></div>;
  if (frame === "mac-overlay") return <div className="lab-desk"><div className="mac-window overlay"><i className="lab-lights"><b /><b /><b /></i>{plan}</div></div>;
  if (frame === "phone-inplace") return <div className="lab-phone"><PhoneStatus />{plan}<TabBar active={scope === "week" ? 2 : scope === "today" ? 1 : 3} /></div>;
  if (frame === "phone-overlay") return <div className="lab-phone"><PhoneStatus />{plan}</div>;
  return plan;
}

/** The page toolbar as in the work in progress: actions on the right (Coach, layout, display), plus the Plan entry. */
function PageToolbar({ plan, open = false }: { plan: string; open?: boolean }) {
  return <div className="lab-page-top ui">
    <span className="flex-1" />
    <Button type="button" variant={open ? "secondary" : "outline"} size="sm" className="rounded-full" aria-pressed={open} data-plan-entry="">{plan}<PanelRight /></Button>
    <span className="icon-button" aria-label="Coach chat"><MessagesSquare /></span>
    <span className="icon-button" aria-label="List layout"><LayoutList /></span>
    <span className="icon-button" aria-label="Display"><SlidersHorizontal /></span>
  </div>;
}

// ---------- the way in: a quiet Plan button on the calendar pages (no ritual needed) ----------

/** A calendar page as it is today, plus the entry: "Plan today" / "Plan the week". */
function CalendarPage({ title, plan, children }: { title: string; plan: string; children: ReactNode }) {
  return <div className="lab-page">
    <PageToolbar plan={plan} />
    <h1 className="lab-page-title">{title}</h1>
    <div className="lab-page-body">{children}</div>
    <div className="lab-coachbar ui"><SproutMark size={18} still /><span>Ask the Coach…</span><span className="lab-kbd">O A</span></div>
  </div>;
}

const entryScreens: Record<string, () => ReactNode> = {
  "entry-today": () => <CalendarPage title="Today" plan="Plan today">
    <div className="calendar flex min-h-0 flex-1 flex-col"><TodaySchedule tasks={[task("t1", "QC exercises 4 to 6", "qc", at(0, 13), at(0, 14, 30)), task("t2", "Lunch with Mia", null, at(0, 12), at(0, 13))]}
      events={[event("e1", "Team sync", at(0, 10), at(0, 10, 45))]} slots={slots([])} now={at(0, 7, 45)} /></div>
  </CalendarPage>,
  "entry-upcoming": () => <CalendarPage title="Upcoming" plan="Plan the week">
    {week(<CalendarView tasks={[task("w1", "QC lecture", "qc", onWeekday(1, 9), onWeekday(1, 11)), task("w2", "QC lecture", "qc", onWeekday(3, 9), onWeekday(3, 11)), task("w3", "Dinner at Urgrosi", "family", onWeekday(5, 18), onWeekday(5, 20, 30))]}
      events={[event("e1", "Team sync", onWeekday(0, 10), onWeekday(0, 10, 45)), event("e3", "Launch review", onWeekday(3, 15), onWeekday(3, 16, 30))]} slots={slots([])} />)}
  </CalendarPage>,
};
// ---------- quick planning on the Mac: the Plan sidebar, redesigned, and tasks flying out of it ----------

interface Card { id: string; title: string; project: keyof typeof colors | null; minutes: number; late?: string; group: string;
  /** Where Sprout puts it today (hour, minute); absent: it stays in the sidebar. */ to?: [number, number]; say?: string }
const cards: Card[] = [
  { id: "c1", title: "Book dentist", project: "health", minutes: 15, late: "2 days late", group: "Overdue", to: [11, 30], say: "Booking the dentist right after the call: both are quick." },
  { id: "c2", title: "Call the insurance", project: null, minutes: 20, late: "Yesterday", group: "Overdue", to: [11, 0], say: "The insurance call fits after your sync, before lunch." },
  { id: "c3", title: "QC exam prep: past paper 2", project: "qc", minutes: 90, group: "Today", to: [8, 30], say: "Past paper 2 goes in your free morning, while you're fresh." },
  { id: "c4", title: "Read chapter 5", project: "qc", minutes: 60, group: "Now", to: [15, 0], say: "Chapter 5 after the exercises keeps QC in one afternoon block." },
  { id: "c5", title: "Easy run, 5k", project: "run", minutes: 40, group: "Now", to: [17, 30], say: "And the run after work: you said evenings are free today." },
  { id: "c6", title: "Write to Urgrosi", project: "family", minutes: 15, group: "Now" },
  { id: "c7", title: "Renew passport", project: null, minutes: 30, group: "Inbox" },
  { id: "c8", title: "Plan Mia's birthday", project: "family", minutes: 30, group: "Inbox" },
];
const order = ["c3", "c2", "c1", "c4", "c5"];
const minutesLabel = (minutes: number) => minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

function QuickPlan() {
  const [landed, setLanded] = useState<string[]>([]);
  const [flying, setFlying] = useState<string | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [say, setSay] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const playing = useRef(false);
  const left = cards.filter(card => !gone.has(card.id));
  const need = left.reduce((sum, card) => sum + card.minutes, 0);
  const blocks = cards.filter(card => card.to && (landed.includes(card.id) || card.id === flying))
    .map(card => draft(card.id, card.title, at(0, card.to![0], card.to![1]), card.minutes, card.project ? colors[card.project] : null));

  const play = async () => {
    if (playing.current) return;
    playing.current = true;
    const host = document.querySelector<HTMLElement>(".mac-window")!;
    for (const id of order) {
      const card = cards.find(item => item.id === id)!;
      setSay(card.say!); setFlying(id);
      await frames();
      const from = document.querySelector<HTMLElement>(`[data-qp-card="${id}"]`)!;
      const target = document.querySelector<HTMLElement>(`[data-draft-item="${id}"]`)!;
      target.scrollIntoView({ block: "nearest" });
      await frames();
      const box = host.getBoundingClientRect(), a = from.getBoundingClientRect(), b = target.getBoundingClientRect();
      const ghost = from.cloneNode(true) as HTMLElement;
      ghost.classList.add("qp-ghost");
      Object.assign(ghost.style, { left: `${a.left - box.left}px`, top: `${a.top - box.top}px`, width: `${a.width}px`, height: `${a.height}px` });
      host.append(ghost);
      from.style.visibility = "hidden";
      // Calm and minimal: no tilt, no bounce. One ease-in-out along a barely curved path; the
      // card keeps its shape most of the way, then eases into the block's size while it fades
      // out and the dashed block fades in underneath. The sidebar closes the gap meanwhile.
      const x0 = a.left - box.left, y0 = a.top - box.top, x1 = b.left - box.left, y1 = b.top - box.top;
      const h1 = Math.max(b.height, 28), DURATION = 720;
      const flight = ghost.animate([
        { left: `${x0}px`, top: `${y0}px`, width: `${a.width}px`, height: `${a.height}px`, boxShadow: "0 1px 2px rgb(0 0 0 / .06)", offset: 0 },
        { boxShadow: "0 12px 28px -14px rgb(0 0 0 / .28)", offset: .25 },
        { left: `${(x0 + x1) / 2}px`, top: `${(y0 + y1) / 2 - 18}px`, width: `${a.width}px`, height: `${a.height}px`, offset: .55 },
        { left: `${x1}px`, top: `${y1}px`, width: `${b.width}px`, height: `${h1}px`, boxShadow: "0 1px 2px rgb(0 0 0 / .06)", offset: 1 },
      ], { duration: DURATION, easing: "cubic-bezier(.65, 0, .35, 1)", fill: "forwards" });
      ghost.animate([{ opacity: 1 }, { opacity: 1, offset: .72 }, { opacity: 0 }], { duration: DURATION, easing: "linear", fill: "forwards" });
      void from.animate([{ height: `${a.height}px`, opacity: 0 }, { height: "0px", marginTop: "-6px", opacity: 0 }],
        { duration: 320, delay: 120, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" }).finished.then(() => setGone(current => new Set(current).add(id)));
      await wait(DURATION * .72);
      setLanded(current => [...current, id]); setFlying(null);
      await frames();
      document.querySelector<HTMLElement>(`[data-draft-item="${id}"]`)?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DURATION * .28 + 60, easing: "ease-out" });
      await flight.finished;
      ghost.remove();
      await wait(140);
    }
    setSay(null); setDone(true);
  };
  useEffect(() => { if (new URLSearchParams(location.search).get("play")) void wait(1400).then(play); }, []);

  const groups = [...new Set(left.map(card => card.group))];
  return <div className="qp-row">
    <div className="lab-page">
      <PageToolbar plan="Plan today" open />
      <h1 className="lab-page-title">Today <small>Tue 1 Dec</small></h1>
      <div className="lab-page-body">
        <style>{flying ? `[data-draft-item="${flying}"] { opacity: 0; }` : ""}</style>
        <div className="calendar flex min-h-0 flex-1 flex-col"><TodaySchedule tasks={[task("t1", "QC exercises 4 to 6", "qc", at(0, 13), at(0, 14, 30)), task("t2", "Lunch with Mia", null, at(0, 12), at(0, 13))]}
          events={[event("e1", "Team sync", at(0, 10), at(0, 10, 45))]} slots={slots(blocks)} now={at(0, 7, 45)} /></div>
      </div>
      {/* Everything Sprout says, asks and proposes lives in the Sprout bar, not in the Plan sidebar. */}
      <div className="qp-bar ui" aria-label="Sprout">
        <div className="qp-bar-main">
          <SproutMark size={26} still />
          <div className="qp-bar-text">
            {done ? <p>5 tasks on your day. Three can wait: Urgrosi fits tomorrow evening.</p>
              : say ? <p>{say}</p>
              : <><p>{left.length} tasks, about <b>{minutesLabel(need)}</b>. You have <b>4h 10m</b> free today.</p>
                <div className="qp-capacity" aria-label="Needed versus free today"><i style={{ width: `${Math.min(100, need / 250 * 100)}%` }} /></div></>}
            {say && <div className="qp-progress"><i style={{ width: `${landed.length / order.length * 100}%` }} /></div>}
          </div>
          {!say && !done && <Button type="button" size="sm" className="rounded-full" onClick={() => void play()} data-qp-play="">Plan my day</Button>}
          {say && <button type="button" className="er-mic speaking" aria-label="Stop Sprout"><Square /></button>}
          {done && <span className="plan-decide"><span className="dots">{[colors.qc, "#7a8699", colors.health, colors.run].map((color, index) => <i key={index} style={{ background: color }} />)}</span>5 changes
            <button type="button" className="no" aria-label="Decline all"><X /></button><button type="button" className="yes" aria-label="Accept all"><Check /></button></span>}
        </div>
        {done && <div className="plan-answers qp-bar-answers">{["Looks good", "Move the run earlier", "Something else…"].map(answer => <button key={answer} type="button" className="er-chip">{answer}</button>)}</div>}
        {!say && <div className="plan-say">
          <button type="button" className="er-icon small" aria-label="Type instead"><Keyboard /></button>
          <span className="talk-caption text-sm">{done ? "Say what to change, or accept" : "Or tell Sprout what matters today…"}</span>
          <button type="button" className="er-mic" aria-label="Talk"><Mic /></button>
        </div>}
      </div>
    </div>
    <aside className="qp ui" aria-label="Plan">
      <header className="qp-head"><b>Plan</b><span className="qp-count">{left.length}</span><span className="flex-1" />
        <span className="icon-button" aria-label="Search"><Search /></span><span className="icon-button" aria-label="Close"><X /></span></header>
      <div className="qp-filters">{[["All", left.length], ["Overdue", left.filter(card => card.group === "Overdue").length], ["Now", left.filter(card => card.group === "Now").length], ["Inbox", left.filter(card => card.group === "Inbox").length]].filter(([, count], index) => index === 0 || Number(count) > 0).map(([name, count], index) =>
        <button key={name} type="button" className="qp-pill" aria-pressed={index === 0}>{name}<span>{count}</span></button>)}</div>
      {groups.map(group => <section key={group} className="qp-group">
        <div className="qp-group-head">{group}<span>{left.filter(card => card.group === group).length}</span>{group === "Overdue" && <button type="button" className="qp-link">Reschedule</button>}</div>
        {left.filter(card => card.group === group).map(card =>
          <div key={card.id} className={`qp-card${card.id === "c6" && !say ? " hover" : ""}`} data-qp-card={card.id} style={{ "--goal": card.project ? colors[card.project] : "var(--color-border)" } as React.CSSProperties}>
            <span className="qp-grip"><GripVertical /></span>
            <div className="qp-title">{card.title}</div>
            <div className="qp-meta"><span className="qp-est">≈ {minutesLabel(card.minutes)}</span>
              {card.project && <span><i style={{ background: colors[card.project] }} />{card.project === "qc" ? "QC" : card.project === "run" ? "Half marathon" : card.project === "family" ? "Family" : "Health"}</span>}
              {card.late && <span className="qp-late">{card.late}</span>}</div>
          </div>)}
      </section>)}
      <button type="button" className="qp-add"><Plus />Add task</button>
    </aside>
  </div>;
}

// ---------- the real Plan sidebar (plan-views.tsx), redesigned, beside the real calendar ----------

function RealSidebar() {
  const row = (id: string, title: string, goal: { id: string; title: string; color: string } | null, extra: Partial<PlanRowData> = {}): PlanRowData => ({
    id, title, date: "", tone: null, subtasks: { done: 0, total: 0 }, comments: 0, project: null, goal: goal && { ...goal, icon: "target" }, labels: [], slot: "11:00", ...extra });
  const qc = { id: "qc", title: "Pass the QC exam", color: "red" }, run = { id: "run", title: "Run a half marathon", color: "green" }, family = { id: "family", title: "Be there for family", color: "violet" };
  const groups: Record<PlanGroup, PlanRowData[]> = {
    overdue: [row("o1", "Book dentist", null, { date: "2 days ago", tone: "overdue", project: "Health" }), row("o2", "Call the insurance", null, { date: "Yesterday", tone: "overdue" })],
    today: [row("t1", "QC exam prep: past paper 2", qc, { date: "Today", tone: "today", project: "QC", subtasks: { done: 1, total: 3 } })],
    week: [], now: [row("n1", "Read chapter 5", qc, { project: "QC", comments: 2 }), row("n2", "Easy run, 5k", run, { project: "Health" }), row("n3", "Write to Urgrosi", family, { project: "Family" })],
    next: [row("x1", "Tidy desk", null)], inbox: [row("i1", "Renew passport", null), row("i2", "Plan Mia's birthday", family, { project: "Family" })], later: [],
  };
  const slotsProxy = new Proxy({}, { get: () => () => {} }) as PlanSlots;
  return <div className="qp-row">
    <div className="lab-page">
      <PageToolbar plan="Plan today" open />
      <h1 className="lab-page-title">Today <small>Tue 1 Dec</small></h1>
      <div className="lab-page-body"><div className="calendar flex min-h-0 flex-1 flex-col"><TodaySchedule tasks={[task("t1", "QC exercises 4 to 6", "qc", at(0, 13), at(0, 14, 30)), task("t2", "Lunch with Mia", null, at(0, 12), at(0, 13))]}
        events={[event("e1", "Team sync", at(0, 10), at(0, 10, 45))]} slots={slots([])} now={at(0, 7, 45)} /></div></div>
    </div>
    <PlanSidebar groups={groups} projects={[{ id: "qc", name: "QC" }, { id: "health", name: "Health" }]} projectId={undefined} onProject={() => {}} slots={slotsProxy}
      nowLoad={{ minutes: 115, free: 600 }} remember="lab-plan-closed" />
  </div>;
}

// ---------- the phone: no sidebar. A sheet with two heights, the calendar always visible ----------

/** Full screen on the phone (the tab bar hides): close, what is planned, Done. Sprout only speaks in its bar. */
function PhonePlan({ title, context, children, bottom }: { title: string; context?: string; children: ReactNode; bottom: ReactNode }) {
  return <div className="mp">
    <header className="mp-head ui">
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Close"><X /></Button>
      <div className="mp-title"><b>{title}</b>{context && <small>{context}</small>}</div>
      <Button type="button" size="sm" className="rounded-full">Done</Button>
    </header>
    <div className="mp-canvas">{children}</div>
    <div className="mp-bottom ui">{bottom}</div>
  </div>;
}

/** "To plan" resting low: a strip of chips to drag up onto the calendar; pull it up for the full list. */
function PeekTray({ count, chips, lifted }: { count: number; chips: [string, keyof typeof colors | null, boolean?][]; lifted?: string }) {
  return <div className="mp-tray">
    <span className="mp-handle" aria-hidden="true" />
    <div className="mp-tray-row"><b>To plan</b><small>{count}</small><span className="flex-1" /><small>Pull up for all</small></div>
    <div className="plan-chips">{chips.map(([title, project, late]) =>
      <span key={title} className={`plan-chip${late ? " late" : ""}${lifted === title ? " dragging" : ""}`}><i style={{ background: project ? colors[project] : "var(--color-muted-foreground)" }} />{title}</span>)}</div>
  </div>;
}

/** The Sprout bar on the phone: what Sprout says, answer chips, talk or type, and the draft's decision. */
function PhoneBar({ text, answers, picked, mic, caption, changes, dots, action }: {
  text: ReactNode; answers?: string[]; picked?: string; mic: MicState; caption: ReactNode; changes?: string; dots?: string[]; action?: string;
}) {
  return <div className="mp-bar">
    <div className="mp-bar-top"><SproutMark size={24} still /><p>{text}</p>{action && <Button type="button" size="sm" className="rounded-full">{action}</Button>}</div>
    {answers && <div className="mp-answers">{answers.map(answer => <button key={answer} type="button" className="er-chip" aria-pressed={answer === picked}>{answer === picked && <Check size={12} style={{ verticalAlign: -1, marginRight: 4 }} />}{answer}</button>)}</div>}
    <div className="plan-say">
      <button type="button" className="er-icon small" aria-label="Type instead"><Keyboard /></button>
      <button type="button" className={`er-mic ${mic === "listening" ? "on" : mic}`} aria-label={mic === "speaking" ? "Stop Sprout" : "Talk"}>
        {mic === "speaking" ? <Square /> : mic === "thinking" ? <span className="talk-dots"><i /><i /><i /></span> : <Mic />}</button>
      <span className="talk-caption text-sm">{mic === "speaking" && <span className="talk-wave"><i /><i /><i /><i /><i /></span>}{caption}</span>
      {changes && <span className="plan-decide"><span className="dots">{(dots ?? []).map((color, index) => <i key={index} style={{ background: color }} />)}</span>{changes}
        <button type="button" className="no" aria-label="Decline all"><X /></button><button type="button" className="yes" aria-label="Accept all"><Check /></button></span>}
    </div>
  </div>;
}

const phoneDay = (now: Date, blocks: DraftBlock[], tasks: TaskDto[] = []) => <div className="calendar flex min-h-0 flex-1 flex-col">
  <TodaySchedule tasks={tasks} events={[event("e1", "Team sync", at(0, 10), at(0, 10, 45))]} slots={slots(blocks)} now={now} /></div>;

const phoneScreens: Record<string, () => ReactNode> = {
  // Plan today (quick or the Check-in): the day, the low tray, Sprout's bar. Drag a chip up, or let Sprout plan.
  "m-today": () => <PhonePlan title="Plan today" context="Check-in" bottom={<>
    <PeekTray count={9} lifted="Book dentist" chips={[["Book dentist", "health", true], ["Call the insurance", null, true], ["QC exercise 7", "qc"], ["Read chapter 5", "qc"], ["Write to Urgrosi", "family"]]} />
    <PhoneBar text={<>9 tasks, about <b>5h</b>. You have <b>4h 10m</b> free.</>} action="Plan my day" mic="idle" caption="Or tell Sprout what matters today…" />
  </>}>{phoneDay(at(0, 7, 45), [], [task("t1", "QC exercises 4 to 6", "qc", at(0, 13), at(0, 14, 30)), task("t2", "Lunch with Mia", null, at(0, 12), at(0, 13))])}</PhonePlan>,

  // After "Plan my day": the chips flew onto the day; decide in the bar.
  "m-today-planned": () => <PhonePlan title="Plan today" context="Check-in" bottom={<>
    <PeekTray count={4} chips={[["Write to Urgrosi", "family"], ["Renew passport", null], ["Plan Mia's birthday", "family"]]} />
    <PhoneBar text="5 tasks on your day. Three can wait: Urgrosi fits tomorrow evening." answers={["Looks good", "Move the run earlier", "Something else…"]}
      mic="idle" caption="Say what to change, or accept" changes="5" dots={[colors.qc, colors.run]} />
  </>}>{phoneDay(at(0, 7, 45), [
    draft("c3", "QC exam prep: past paper 2", at(0, 8, 30), 90, colors.qc), draft("c2", "Call the insurance", at(0, 11), 20, null), draft("c1", "Book dentist", at(0, 11, 30), 15, colors.health),
  ], [task("t1", "QC exercises 4 to 6", "qc", at(0, 13), at(0, 14, 30)), task("t2", "Lunch with Mia", null, at(0, 12), at(0, 13))])}</PhonePlan>,

  // The tray pulled up: the full list as cards, the day still peeking above it.
  "m-today-sheet": () => <PhonePlan title="Plan today" context="Check-in" bottom={<div className="mp-sheet">
    <span className="mp-handle" aria-hidden="true" />
    <div className="mp-tray-row"><b>To plan</b><small>9</small><span className="flex-1" /><Search className="size-4 text-muted-foreground" /></div>
    <div className="qp-filters">{[["All", 9], ["Overdue", 2], ["Now", 3], ["Inbox", 2]].map(([name, count], index) => <button key={name} type="button" className="qp-pill" aria-pressed={index === 0}>{name}<span>{count}</span></button>)}</div>
    {[["Overdue", cards.filter(card => card.group === "Overdue")], ["Today", cards.filter(card => card.group === "Today")], ["Now", cards.filter(card => card.group === "Now")]].map(([group, list]) =>
      <section key={group as string} className="qp-group"><div className="qp-group-head">{group as string}<span>{(list as Card[]).length}</span></div>
        {(list as Card[]).map(card => <div key={card.id} className="qp-card" style={{ "--goal": card.project ? colors[card.project] : "var(--color-border)" } as React.CSSProperties}>
          <div className="qp-title">{card.title}</div>
          <div className="qp-meta"><span className="qp-est">≈ {minutesLabel(card.minutes)}</span>{card.late && <span className="qp-late">{card.late}</span>}</div></div>)}</section>)}
  </div>}>{phoneDay(at(0, 7, 45), [])}</PhonePlan>,

  // Plan the week: seven columns don't fit. A week strip (how full each day is, Sprout's proposals as dots) over one day.
  "m-week": () => {
    const days = [["Mon", 30, 0, 0], ["Tue", 1, 55, 1], ["Wed", 2, 70, 1], ["Thu", 3, 45, 2], ["Fri", 4, 60, 1], ["Sat", 5, 20, 1], ["Sun", 6, 5, 0]] as const;
    return <PhonePlan title="Plan the week" context="Weekly review" bottom={
      <PhoneBar text="Both primary goals want your mornings. Runs Tue, Thu and Sat, QC Wed and Fri. Does that split work?" answers={["Looks good", "More QC", "Fewer runs", "Something else…"]}
        mic="speaking" caption="Tap to interrupt" changes="5" dots={[colors.run, colors.qc]} />}>
      <div className="mp-week">{days.map(([name, date, load, proposals], index) =>
        <div key={name} className={`mp-day${index === 3 ? " on" : ""}${index === 1 ? " today" : ""}`}>
          <small>{name}</small><b>{index === 0 ? 30 : date}</b>
          <span className="mp-load"><i style={{ height: `${load}%` }} /></span>
          <span className="mp-dots">{Array.from({ length: proposals }, (_, dot) => <i key={dot} style={{ background: index === 2 || index === 4 ? colors.qc : colors.run }} />)}</span>
        </div>)}</div>
      <div className="mp-dayhead">Thursday · 2 proposals · 3h 10m free</div>
      {phoneDay(onWeekday(3, 0, 1), [draft("r2", "Intervals 6×400m", onWeekday(3, 6, 30), 45, colors.run)], [task("w2", "QC lecture", "qc", onWeekday(3, 9), onWeekday(3, 11))])}
    </PhonePlan>;
  },

  // Plan a goal: the milestone path first, then the sessions Sprout proposes this week, as a short list.
  "m-goal": () => <PhonePlan title="Plan a goal" context="Run a half marathon" bottom={
    <PhoneBar text="What should the 10k checkpoint in week 9 mean, so you know you reached it?" answers={["Under 60 minutes", "Just finish it", "Something else…"]}
      mic="listening" caption={<>Listening… <q>under an hour</q></>} changes="3 + 1" dots={[colors.run]} />}>
    <div className="mp-goal">
      <div className="mp-goal-head"><span className="er-dot" style={{ background: colors.run }} />Primary · week 6 of 12 · finish the half on Jan 17</div>
      <div className="mp-path">
        {[["5k non-stop", "W2", "reached"], ["8k long run", "W4", "reached"], ["Now", "W6", "now"], ["10k under 60 min", "W9", "draft"], ["The half", "Jan 17", "target"]].map(([label, when, kind]) =>
          <div key={label} className={`mp-step ${kind}`}><i /><div><b>{label}</b><small>{when}{kind === "draft" ? " · new" : ""}</small></div></div>)}
      </div>
      <div className="mp-label">This week</div>
      {[["Easy run, 5k", "Tue 06:30 · 40m"], ["Intervals 6×400m", "Thu 06:30 · 45m"], ["Long run, 12k", "Sat 08:00 · 1h 15m"]].map(([title, when]) =>
        <div key={title} className="mp-proposal" style={{ "--goal": colors.run } as React.CSSProperties}><b>{title}</b><small>{when}</small></div>)}
    </div>
  </PhonePlan>,

  // Plan the season: goals as stacked cards, each with its 12-week bar and milestones; a suggestion dashed.
  "m-season": () => <PhonePlan title="Plan the season" context="Season setup" bottom={
    <PhoneBar text="Three primary goals leave little room. Make family time secondary, so it gives way first in a busy week?" answers={["Yes, secondary", "Keep all three", "Something else…"]}
      mic="thinking" caption="Sprout is thinking…" changes="2" dots={[colors.health]} />}>
    <div className="mp-season">
      <div className="mp-goal-head">Oct 26 – Jan 17 · 12 weeks · now week 6</div>
      {([["Pass the QC exam", "Primary", colors.qc, "Grade 5.0 or better", [3, 7, 11], [3]], ["Run a half marathon", "Primary", colors.run, "Finish the half", [2, 4, 9], [2, 4]], ["Be there for family", "Primary → secondary?", colors.family, "Dinner every Sunday", [4, 8], [4]],
        ["Sleep 7 hours", "Suggested by Sprout", "#7a8699", "7 h on 5 nights", [6], []]] as const).map(([name, tier, color, target, marks, reached]) =>
        <div key={name} className={`mp-goalcard${tier.startsWith("Suggested") ? " suggested" : ""}`}>
          <div className="mp-goalcard-top"><span className="er-dot" style={{ background: color }} /><b>{name}</b><small>{tier}</small></div>
          <div className="mp-weeks" style={{ "--goal": color } as React.CSSProperties}><span className="mp-now" />{(marks as readonly number[]).map(week =>
            <i key={week} className={(reached as readonly number[]).includes(week) ? "reached" : tier.startsWith("Suggested") || week === 9 ? "new" : ""} style={{ left: `${(week - .5) / 12 * 100}%` }} />)}</div>
          <small className="mp-target">{target}</small>
        </div>)}
    </div>
  </PhonePlan>,
};

// ---------- iterating on "Plan my day": tied to the Coach, not a separate button ----------

/** The real Coach bubble's look: a red drop with Sprout (the one Sprout on screen). */
const CoachBubble = ({ open = false }: { open?: boolean }) => <button type="button" className={`cb-bubble${open ? " open" : ""}`} aria-label={open ? "Close the Coach" : "Open the Coach"}>
  {open ? <X /> : <SproutMark size={26} still style={{ "--sprout-tree": "#fff", "--sprout-eye": "#202020" } as React.CSSProperties} />}</button>;

/** The real Coach bar (composer), optionally with planning chips above it. */
function CoachComposer({ chips, reply }: { chips?: [string, boolean?][]; reply?: ReactNode }) {
  return <div className="cb-stack">
    {reply && <div className="cb-reply">{reply}</div>}
    {chips && <div className="cb-chips">{chips.map(([chip, strong]) => <button key={chip} type="button" className={`cb-chip${strong ? " strong" : ""}`}>{strong && <Sparkles />}{chip}</button>)}</div>}
    <div className="cb-composer"><SproutMark size={18} still /><Paperclip className="cb-muted" /><span className="cb-placeholder">Ask the Coach or ask for a change…</span><Mic className="cb-muted" /><span className="cb-send"><ArrowUp /></span></div>
  </div>;
}

function CoachVariant({ variant }: { variant: "a" | "b" | "c" }) {
  const real = RealSidebarParts();
  return <div className="qp-row">
    <div className="lab-page">
      <PageToolbar plan="Plan today" open />
      <h1 className="lab-page-title">Today <small>Tue 1 Dec</small></h1>
      <div className="lab-page-body">
        <div className="calendar relative flex min-h-0 flex-1 flex-col">
          <TodaySchedule tasks={[task("t1", "QC exercises 4 to 6", "qc", at(0, 13), at(0, 14, 30)), task("t2", "Lunch with Mia", null, at(0, 12), at(0, 13))]}
            events={[event("e1", "Team sync", at(0, 10), at(0, 10, 45))]} slots={slots([])} now={at(0, 7, 45)} />
          {variant === "c" && <div className="cb-gap" style={{ top: "var(--gap-top)", height: "var(--gap-height)" }}><span><Sparkles />2h 15m free · Fill with the Coach</span></div>}
        </div>
      </div>
      {variant === "a" && <div className="cb-dock"><button type="button" className="cb-offer"><Sparkles />Plan my day<small>9 tasks · 4h free</small></button><CoachBubble /></div>}
      {variant === "b" && <div className="cb-dock open"><CoachComposer chips={[["Plan my day", true], ["Fit the 2 overdue"], ["Protect time for Get fit"], ["Tidy up my backlog"]]} /><CoachBubble open /></div>}
      {variant === "c" && <div className="cb-dock"><CoachBubble /></div>}
    </div>
    {real}
  </div>;
}

/** The real PlanSidebar without the Coach's draft button (the variants move it out). */
function RealSidebarParts() {
  const row = (id: string, title: string, goal: { id: string; title: string; color: string } | null, extra: Partial<PlanRowData> = {}): PlanRowData => ({
    id, title, date: "", tone: null, subtasks: { done: 0, total: 0 }, comments: 0, project: null, goal: goal && { ...goal, icon: "target" }, labels: [], slot: "11:00", ...extra });
  const qc = { id: "qc", title: "Pass the QC exam", color: "red" }, run = { id: "run", title: "Run a half marathon", color: "green" }, family = { id: "family", title: "Be there for family", color: "violet" };
  const groups: Record<PlanGroup, PlanRowData[]> = {
    overdue: [row("o1", "Book dentist", null, { date: "2 days ago", tone: "overdue", project: "Health" }), row("o2", "Call the insurance", null, { date: "Yesterday", tone: "overdue" })],
    today: [row("t1", "QC exam prep: past paper 2", qc, { date: "Today", tone: "today", project: "QC" })],
    week: [], now: [row("n1", "Read chapter 5", qc, { project: "QC" }), row("n2", "Easy run, 5k", run, { project: "Health" }), row("n3", "Write to Urgrosi", family, { project: "Family" })],
    next: [row("x1", "Tidy desk", null)], inbox: [row("i1", "Renew passport", null), row("i2", "Plan Mia's birthday", family, { project: "Family" })], later: [],
  };
  return <PlanSidebar groups={groups} projects={[{ id: "qc", name: "QC" }]} projectId={undefined} onProject={() => {}} slots={new Proxy({}, { get: () => () => {} }) as PlanSlots} remember="lab-plan-closed" />;
}

const allScreens: Record<string, () => ReactNode> = { "coach-a": () => <CoachVariant variant="a" />, "coach-b": () => <CoachVariant variant="b" />, "coach-c": () => <CoachVariant variant="c" />, ...phoneScreens, ...screens, ...moreScreens, ...entryScreens, quick: () => <QuickPlan />, "sidebar-real": () => <RealSidebar /> };
const scopeOf = (name: string): Scope => name.includes("today") || name === "quick" || name === "sidebar-real" || name.startsWith("coach-") ? "today" : name.includes("upcoming") || name.includes("week") ? "week" : name === "season" ? "season" : name === "goal" ? "goal" : "today";

const params = new URLSearchParams(location.search);
if (params.get("theme") === "dark") document.documentElement.classList.add("dark");
const screen = params.get("screen") ?? "today";
const frame = (params.get("frame") ?? "") as Frame;
createRoot(document.getElementById("root")!).render(<MemoryRouter><Framed frame={frame} scope={scopeOf(screen)}>{(allScreens[screen] ?? allScreens.today!)()}</Framed></MemoryRouter>);
