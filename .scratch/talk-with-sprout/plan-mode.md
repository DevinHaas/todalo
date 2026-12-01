# Plan mode: one way to plan, on the calendar, at four scopes

Status: proposal, 2026-12-01. Replaces "a second planning flow" (the voice planning stage in
design.md) with one integrated mode. Nothing built yet.

## What we have today (inventory, 2026-12-01)

| Surface | Scope | Container | Calendar visible | Coach proposals |
|---|---|---|---|---|
| Plan sidebar (`PlanSidebar`, "Plan: N", Shift+U) | day / week | right sidebar | yes | DraftPanel in the sidebar, dashed on the grid |
| Check-in | day | the Plan sidebar + ritual header | yes | same |
| Weekly review → "Yes, plan next week" | week | right sidebar → Upcoming + Plan sidebar | after the review | same |
| Weekly review → "Plan a goal with the Coach" | goal | modal dialog | no | DraftPanel in the dialog |
| Goal page / Season page "Plan with the Coach" | goal | modal dialog | no | same (dashed on the grid only afterwards) |
| Season setup | season | full-page wizard | no | inline goal suggestions |
| Season review | season | right sidebar (`RitualPanel`) | no | — |
| Coach recommendations "Update schedule" | week | jumps to Upcoming + Plan sidebar | yes | week draft |
| Coach bar / Coach chat | any | bottom bar + read-only right sidebar | yes | pill ✓/× in the bar |

Problems: four ways to ask the Coach for a plan with three different "decide" UIs; right-side
panels (Plan, ritual, Coach chat) stack with no coordination ("the sidebar feel"); goal
planning is the only modal and hides the calendar; the word "plan" means four things.

## The model

**Plan mode** is the calendar itself, switched into planning. One mode, four **scopes**:

| Scope | Question it answers | Canvas | Typical entry |
|---|---|---|---|
| **Today** (or tomorrow) | What do I do when? | day grid | Check-in, Evening review's "For tomorrow" |
| **Week** | What gets time this week? | week grid | Weekly review, "Update schedule" |
| **Goal** | What moves this goal, and by when? | week grid + the goal's milestone strip to the season's end | goal page, Season page |
| **Season** | Which goals, with what targets? | season timeline (weeks as columns, goals as lanes) | Season setup, Season review |

Naming: always "Plan today", "Plan the week", "Plan a goal", "Plan the season" (never a bare
"Plan"). "Scope" not "horizon": Horizon already means Now / Next / Later. `DraftPanel` already
has `scope="week"`, so the code word exists.

In Plan mode there are three layers, and none of them is a right sidebar:

```
┌──────────────────────────────────────────────────────────────┐
│ Plan the week · Today  Week  Goal ▾  Season        Done  ×   │ ← scope switch (segmented)
├──────────────────────────────────────────────────────────────┤
│                                                              │
│   THE CALENDAR at that scope                                 │
│   real blocks solid, the Coach's draft dashed, live          │
│   (drag, resize, ✓ / × per dashed block, as today)           │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│ To plan ▸ [Book dentist] [QC ex. 7] [Call insurance] … 12    │ ← tray: drag chips onto the grid
├──────────────────────────────────────────────────────────────┤
│ (Sprout) "Which goal needs your mornings this week?"         │ ← the Coach bar, expanded:
│   [Half marathon] [QC exam] [Something else…]                │   question card + chips
│ ⌨  ((🎤)) "the half, mornings before work"   Accept 4 · ✓ ×  │   + voice bar + decide
└──────────────────────────────────────────────────────────────┘
```

1. **The calendar** stays the main thing. Drafts appear dashed **while you talk**, not at
   the end: each Coach turn can return a revised draft, so the plan visibly forms.
2. **The To-plan tray** replaces the Plan sidebar: the same groups (Overdue, Today, Now,
   Next, Inbox), as a collapsible strip of draggable chips above the bar. Expand it into a
   bottom sheet for the full list. On the phone it is the bottom sheet.
3. **The Coach bar** (already at the bottom of every view) becomes the conversation: Sprout,
   the current question with answer chips, the voice bar (mic states from the mockups), and
   the draft's decide controls (Accept N / ✓ / ×). Typing and talking are the same bar.

The Coach chat sidebar becomes the bar's history (expand the bar upwards), not a panel.

## Mockups

Dev-only lab `apps/client/plan.html` (`src/plan-lab.tsx`, `src/plan-lab.css`), drawn with the
real `TodaySchedule` / `CalendarView` and their dashed draft blocks:
`?screen=today | week | goal | season` (`&theme=dark`). Shots: `shots/plan-*.png`.

Seen in the mockups, to solve in the real build: the dock (tray + Sprout) covers the
calendar's bottom third. Either reserve that space (the grid ends above the dock) or let the
dock shrink to a one-line bar while you drag or scroll, expanding when Sprout speaks.

## Inside the app: in place or full screen

Lab frames: `&frame=mac-inplace | mac-overlay | phone-inplace | phone-overlay`
(shots `shots/frame-*.png`; the phone tab bar is the one from the uncommitted `mobile-nav.tsx`).

- **Mac, in place (proposal)**: the sidebar stays; Plan mode replaces the page's toolbar and
  content. Today (or Upcoming, Season, the goal) stays lit, and the ritual shows "Planning".
  It reads as a mode of the calendar, not a separate place: you can still jump elsewhere.
- **Mac, full screen**: everything but the plan disappears (like the Evening review). Calmer,
  but it is the "modal you click through" feeling again; keep it for the Evening review only.
- **Phone, in place**: the tab bar plus the dock leave about five hours of calendar visible.
  Too tight to drag tasks onto.
- **Phone, full screen (proposal)**: the tab bar hides, as the work in progress already does
  for the Plan, rituals and Coach chat (`body:has(#plan-slot > *)`). Done / × leave it.

So: **in place on the Mac, full screen on the phone**, same Plan mode in both.

## The phone (no sidebar)

Lab: `plan.html?screen=m-today | m-today-planned | m-today-sheet | m-week | m-goal | m-season&frame=phone-overlay`
(shots `phone-*.png`, strips `phone-today-strip.png`, `phone-scopes-strip.png`).

Every plan is full screen on the phone (the tab bar hides, as the Plan sheet already does):
close · what is planned (+ the ritual or goal) · Done, then the canvas, then the bottom stack.

- **Plan today**: the real day grid. "To plan" rests low as a strip of chips (drag one up
  onto the day; pull the sheet up for the full card list, the day still peeking above).
  Today's Plan sheet covers and dims the calendar; this one never hides it.
  The Sprout bar under it: capacity + "Plan my day"; after it, the chips fly up into the
  day and the bar shows the summary, answers and accept/decline.
- **Plan the week**: seven columns don't fit. A week strip (each day's load as a small bar,
  Sprout's proposals as goal-coloured dots) over **one** day's grid; tap or swipe days.
- **Plan a goal**: the milestone path as a vertical line (reached, now, the new dashed one,
  the target), then this week's proposed sessions as dashed rows with day and time.
- **Plan the season**: goals as stacked cards, each with its 12-week bar, milestones and
  target; Sprout's suggestion is a dashed card.
- The Sprout bar is the same everywhere: what Sprout says, answer chips (scroll
  sideways), talk or type, and the draft's count with ✕ / ✓.

Decided (2026-12-01): Coach proposals (calendar blocks, list rows, the task sheet) carry a
small sparkle instead of Sprout's face (`CoachMark` in pending-changes.tsx).

## How today's surfaces map

- **Check-in** = Plan mode, scope Today, opened by the ritual (Skip / Done in the scope bar).
- **Weekly review**: the reflection (goal ratings) stays a short step; then it **becomes**
  Plan mode, scope Week, instead of navigating away. "Plan a goal with the Coach" goes away:
  in Week, Sprout asks which goal needs time, and the Goal scope is one tap.
- **Goal planning dialog** → Plan mode, scope Goal. The ramble and the questions run in the
  bar; tasks appear dashed on the week, milestones on the goal's strip.
- **Season setup / review** → Plan mode, scope Season (timeline). The 5-step wizard's content
  becomes Sprout's questions in the bar; goals and targets appear as lanes as you answer.
- **Coach recommendations "Update schedule"** → Plan mode, scope Week, with the draft loaded.
- **Evening review** stays its own full-window wind-down (it is reflection, not planning);
  "For tomorrow" hands off to Plan mode, scope Today (tomorrow).

## Voice in this model

The voice work so far carries over unchanged: the voice bar is the Coach bar's input; Sprout
reads each question and the draft summary; the conversation layer (`talk.ts`) is shared
with the Evening review. The full-window "talk it through" stage is no longer needed for
planning: Plan mode is the stage, with the calendar instead of a big Sprout.

## Backend fit

- Day and week drafts, goal plans and chat drafts are already one Draft model (kinds `day`,
  `week`, `plan`, `chat`) drawn by one grid. Plan mode needs **one** conversational endpoint
  shape per scope that returns `{ say, question?, draft? }` each turn (the planning endpoint
  already does question-or-draft; day/week drafting is one-shot today).
- Season scope needs a timeline canvas (new) and a draft of goals/targets (new kind, or
  reuse season setup's suggestions).

## Decisions (2026-12-01)

1. **No scope switcher.** Each place opens Plan mode at its own scope; the header says what
   you are planning ("Plan the week · Weekly review").
   - Plan today: the Today page's "Plan today" button, and the **Check-in** (the Check-in *is*
     day planning).
   - Plan the week: Upcoming's "Plan the week" button, and the Weekly review.
   - Plan a goal: the goal page, and each goal on the Season page.
   - Plan the season: the Season page (setup and review) only.
2. **Reachable without the rituals**: rituals are opt-in, so Today and Upcoming keep a quiet
   Plan button (it replaces today's "Plan: N" toolbar button).
3. **Sprout may hand over between sessions**: e.g. from the week, "Your half marathon has no
   milestone after week 4. Plan that goal now?" opens Plan a goal with "Back to the week";
   finishing it returns to the week with its draft intact.
4. Framing (proposal, not yet confirmed): in place on the Mac (sidebar stays), full screen on
   the phone (tab bar hides).

5. **Rituals full screen, quick planning in place (confirmed)**. On the Mac, quick planning
   keeps a right **Plan sidebar**, redesigned (lab `screen=quick&frame=mac-inplace`, shots
   `quick-*.png`, video `quick-plan.webm`): filter pills instead of the project select and
   tasks as clean cards (no colour stripe: the checkbox ring carries the goal's colour), an estimate chip and lateness. **The sidebar holds
   tasks only**: everything Sprout says, asks and proposes (needed-vs-free capacity,
   "Plan my day", the narration, the answer chips, accept / decline) lives in the
   **Sprout bar** at the bottom of the page. When Sprout plans, each card lifts out of the
   sidebar, flies in an arc to its slot, lands as the dashed block with a small settle,
   and the sidebar closes the gap; Sprout narrates each placement. The page toolbar follows
   the work-in-progress one (actions on the right), no invented view switcher.

6. **Sprout only on the Coach button** (2026-12-01): the floating Coach button is the one
   Sprout. "Plan today", "Draft my day" and the toolbar's chat-history button use plain
   text or ordinary icons (Sparkles, MessagesSquare), not Sprout's face.

Lab screens: `entry-today`, `entry-upcoming`, `week-handover`, `goal&from=week`
(shots `shots/v2-*.png`).

Still open: tray at the bottom vs a left rail; Weekly review's ratings before planning;
season timeline last; shrink the dock vs end the calendar above it.

## Build order (proposal)

1. Plan mode shell on the existing calendar: scope switch, tray (from PlanSidebar's groups),
   Coach bar expanded with decide controls. Check-in and Week move into it.
2. Goal scope: the planning conversation in the bar + the milestone strip; remove the modal.
3. Voice in the bar (the conversation layer and voice bar already designed).
4. Weekly review hand-off; recommendations hand-off.
5. Season scope (timeline) last.
