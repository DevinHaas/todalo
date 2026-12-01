# Planning with the Coach: concepts (draft 1, 2026-11-30)

Research behind these: `research.md` in this folder. Goal: make planning with the Coach **visible, interactive and nice** on macOS (mouse, keyboard, big screen) and iOS (touch, haptics, small screen).

## What we have to build on (from the code)

- **Draft model is already "propose then approve".** `DraftDto { kind: day|week|chat|plan, summary, items[], overflow? }`; each `DraftItemDto` has `op` (add, move, remove, keep, …), `start/end`, `goalId`, a `reason` string and `state: pending|accepted|declined` (packages/server/src/drafts.ts:43-64). Accept/decline take optional `itemIds` (apps/api/src/draft-routes.ts:174-183). Overflow items carry `{title, minutes, reason}`.
- **But the grid is passive.** Draft blocks are dashed, goal-coloured and `pointer-events-none` (schedule-views.tsx:410-441). Accepting happens in a list (`DraftPanel`, draft-views.tsx:80) far from the block it changes.
- **Phone can't drag.** Plan rows ignore touch drags (plan-views.tsx:41). Plan on the phone is a bottom sheet over the schedule (page.tsx:68-131).
- **Signals:** free minutes (`freeMinutesLeft`, schedule.ts:267), next free slot, weekly goal capacity (`CapacityDto`), energy ratings with a part-of-day lean (energy.ts), goal colour/icon, priority, horizon. **No duration estimate field**; tasks default to 30 min (schedule.ts:318).
- **Tools:** gsap installed, hand-rolled pointer drag on the grid, `dnd-kit` elsewhere, iOS haptics via `feedback.ts` (`taskStaged`, `slideStep`, `morph`, `release`, …). Labs are standalone dev pages (`liquid.html` + `liquid-lab.tsx`, which already mocks the shell, calendar column and Plan sidebar).

---

## A. Ghost Day: the proposal lives on the grid

The Coach's draft shows as translucent "ghost" blocks on the real day grid. You accept by touching the block itself, not a list.

- **macOS:** Hover a ghost → it lifts, shows its `reason` as a one-line caption and ✓ / × buttons. Click ✓ (or press `Y`) and it "solidifies": dashed border fills in, goal colour saturates, small settle bounce. Drag a ghost to adjust before accepting. `Tab` walks ghosts in time order, `Enter` accept all, `Esc` discard all (Morgen's model). Moves draw a thin curved arrow from the task's old slot to the new one.
- **iOS:** Tap a ghost → it expands inline with the reason and Accept / Skip. Swipe a ghost right to accept (haptic `taskStaged`), left to skip (it fades to the overflow tray). Long-press to pick up and move (needs touch drag on the grid). A floating pill at the bottom: "4 of 6 accepted · Accept rest".
- **Novel:** Move arrows make *rearrangement* visible, not just additions. Accept-on-the-object is rare: Morgen and Akiflow approve in bulk.
- **Tradeoffs:** Cheapest big win (data model exists). Busy days get cluttered; small ghost blocks are hard to tap on the phone (needs a min height or a "focus mode" zoom). Doesn't by itself make planning feel like a *conversation*.

## B. Planning Session: a short ceremony with the Coach

A dedicated mode (morning check-in, weekly review, or "Plan" button) that takes over the screen for 1–3 minutes in three beats: **Look back** (yesterday's leftovers, overdue), **Choose** (what matters today, capacity bar filling), **Shape** (Coach lays it onto the timeline, you adjust).

- **macOS:** Sidebars collapse, the day grid slides to center-right, a Coach column on the left narrates each beat (Sunsama's "Sunny" briefing). Fully keyboard-driven: `J/K` move, `Space` pick, `→` next beat. Ends with a calm "Your day" summary card and a single "Start day".
- **iOS:** Full-screen paged flow, one beat per page, swipe up to advance with a `slideStep` haptic. The last page is the timeline with ghost blocks (concept A).
- **Novel:** Ties the existing check-in ritual, Plan list and Coach draft into one story instead of three panels. A clear "done" moment, which today's sidebar never has.
- **Tradeoffs:** Most product change. Risk of feeling like a chore; must be skippable at every beat and fast for people who just want the draft. Overlaps with the existing check-in UI, which would be replaced, not added to.

## C. Talk-to-timeline: the day fills as you talk

A split view: conversation on one side, the day timeline on the other. As the Coach answers, blocks fly out of its message and land in their slots. You reply "move gym to the evening" or "I'm late, push everything 20 min" and the blocks reflow live (Tiimo, Morgen reflow).

- **macOS:** Chat left, timeline right, both always visible. Hover a block → the sentence that created it highlights in the chat, and vice versa. You can also just drag a block; the Coach acknowledges in one line ("Moved deep work to 9; I'll keep lunch free").
- **iOS:** Timeline fills the top two-thirds, a compact composer with voice (reuses Ramble capture) at the bottom. Messages collapse to a single line above the composer; the timeline is the hero. Blocks land with a light haptic each.
- **Novel:** Message ↔ block linking makes the AI's reasoning spatial. Nobody in the research set streams a plan *onto* the timeline; they all return a finished proposal.
- **Tradeoffs:** Biggest wow, most engineering. Drafts are one-shot today; streaming needs either a streamed draft API or a fake "deal out" animation over a finished draft (the cheap version, honestly 90% of the feel). LLM latency must be masked. Chat on the phone competes with the timeline for space.

## D. Capacity and energy you can see

The timeline gets a backdrop: an **energy curve** (from your energizing/draining ratings by part of day) and a **capacity gauge** that fills as tasks are accepted. Draining tasks placed in a low-energy window show a soft warning; overflow visibly spills into a "Tomorrow" tray instead of silently overbooking.

- **macOS:** Faint gradient band behind the grid (warm = high energy). Capacity as a thin vertical meter beside the day header, ticking up per accept; over capacity turns the meter amber and the Coach offers to move the overflow.
- **iOS:** Capacity as a ring around the date/"Plan" pill; energy as a tinted edge on the timeline. Overflow tray peeks at the bottom; drag a task into it to defer (haptic `release`).
- **Novel:** Makes *why* the Coach placed things where it did legible without reading text. Tiimo and Structured protect downtime; none show energy.
- **Tradeoffs:** Honesty problem: no duration field, so capacity = 30 min × tasks. Needs estimates (Coach-suggested, user-editable, as Tiimo does) to be trustworthy. Best as a layer on A/B/C rather than a standalone concept.

## E. Swipe deck: triage the proposal one card at a time (iOS-first)

The Coach's proposals (and leftover tasks) arrive as a card stack. Right = accept into the slot shown on a mini timeline above the deck, left = skip, up = "later this week", down = drop. Like Any.do's Moment, but each card shows where it will land.

- **macOS:** Same flow in a compact popover over the grid, driven by arrow keys; the ghost on the real grid highlights as each card is focused.
- **iOS:** Full-width cards, rubber-band physics, a `slideStep` tick as you cross the threshold and `taskStaged` on commit. The mini timeline at the top fills as you go.
- **Novel:** One-thumb planning in 20 seconds; the "fill-up" mini timeline keeps the day in view.
- **Tradeoffs:** Great for 5–10 items, tedious for 30. Decontextualised from the rest of the day. Easy to feel gimmicky; good as the phone's *entry* into A rather than the whole experience.

## F. Before / after: see what the Coach changed

The Coach's plan as a diff of your day: "+3 added, ~2 moved, −1 removed". Compare instead of trust.

- **macOS:** A wipe slider across the day column (drag to reveal "now" vs "Coach's version"), or a side-by-side two-column view in the week grid area. Change list styled like a diff with goal-colour gutters.
- **iOS:** Press and hold anywhere on the timeline to peek at the original day, release to see the Coach's version (Photos "compare edit" gesture), with a light haptic on press and release.
- **Novel:** Hold-to-compare is native-feeling and cheap; nobody in the set does it.
- **Tradeoffs:** Mostly valuable for *rearranging* an existing day; adds little when the day starts empty. Best as a feature of A, not a mode.

## G. (Push past) Rehearse the day

Before you commit, the Coach plays your day in ~8 seconds: a now-line sweeps from start to end, blocks light up in turn, transitions and pinch-points get called out ("back-to-back 1–4", "no lunch", "gym right after a draining call"). Scrub it with a dial.

- **macOS:** `Space` to play, trackpad scrolls to scrub. Callouts appear as small flags on the grid.
- **iOS:** Play button in the plan pill; scrub by dragging the now-line with `slideStep` ticks per hour. Optional Live Activity with "next up" once you start the day.
- **Novel:** Simulation turns an abstract list into a felt day, and surfaces problems a static grid hides.
- **Tradeoffs:** Novelty decays; most people will run it once a week. Callouts need rule-based checks (gaps, back-to-back, energy mismatch) that partly overlap D.

---

## How they fit together

They aren't mutually exclusive. A coherent v1 could be:

- **Core:** **A (Ghost Day)** everywhere the schedule shows, with **F (hold/wipe to compare)** and **D's capacity meter** as layers.
- **Entry:** **B-lite**: the check-in ritual becomes a short session whose last beat is the ghost day; on the phone, **E** is the fast path through the proposals.
- **Ambition:** **C** later, starting with the cheap "deal-out" animation over a finished draft before any streaming API work.

My lean: **A + F + D-meter first**; it's the shortest path from today's code to "planning is visible", and it's the foundation C and B both need.

## Questions to narrow down

1. Is planning a **daily ritual** (B) or an **ambient layer** on the schedule (A)? This is the biggest fork.
2. How conversational should it be? Chat-first (C) or direct manipulation with a Coach caption (A)?
3. Are we willing to add a **duration estimate** to tasks? Without it, capacity and energy views (D, G) stay approximate.
4. Phone: is the bottom sheet staying, or should planning on iOS be a full-screen mode?

## Prototype plan once a direction is picked

A `plan-lab.tsx` + `plan.html` dev page in apps/client, modelled on `liquid-lab.tsx` (mock shell + calendar, no API). Fake draft JSON in the real `DraftDto` shape so the prototype code can graduate. gsap for the solidify/deal-out motion, phone width via the `max-md` breakpoint.
