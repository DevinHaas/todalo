# Planning with the Coach: direction (round 2, 2026-11-30)

Builds on `concepts.md` (round 1) and `research.md`. Prototype: `mobile-week.html` (open in a browser; `?speed=2` plays faster).

## Decisions so far (from Devin)

1. **Two ways to plan, one engine.**
   - **Planning ritual**: plan the day the evening before or in the morning, and the week in the weekly review. **Full screen** and immersive.
   - **Quick plan**: mid-day, without starting a ritual. "I have these new tasks, fit them in today." The Coach estimates how long each one takes and schedules it right there in the current day view.
2. **The Coach can move blocks, and I can remove them.** Both sides edit the same proposal.
3. **Chat and voice** are both first-class ways to talk to the Coach.
4. **Duration estimates: yes.** The Coach proposes an estimate per task, and the user can edit it.
5. **Blocks fly into the calendar** as the Coach plans (concept C's "deal-out", over the ghost blocks from A).
6. **Week planning moves blocks across the week** the way the landing page's coach-plan clip does. The open problem is fitting that onto a phone screen.

## The shared engine: one "proposal" on the grid

Both modes produce the same thing: a coach draft (`DraftDto`) whose items show as **ghost blocks** on the real calendar.

| Action | macOS | iOS |
|---|---|---|
| Coach adds | Block flies from the chat/voice bubble into its slot, dashed, with an `≈ 45m` estimate chip | Same, plus a light `taskStaged` haptic as each block lands |
| Coach moves | Block slides from old to new slot; a dashed trail fades at the old spot | Same; across days it slides off the side and in on the new day |
| I remove | Hover → ×, or `⌫` on a focused block; drag a block off the grid | Swipe the block left, or long-press → Remove |
| I adjust | Drag the block, drag its bottom edge to change the estimate | Long-press to lift and drag (new: touch drag on the grid); pinch the block to resize |
| Why? | Hover shows the Coach's `reason` | Tap shows it in the Coach bubble |
| Commit | `Enter` = Keep all, `Esc` = discard, or ✓ per block | "Keep all" pill, or Keep/Skip per block |
| Talk | Command bar + hold-to-talk hotkey | Composer with hold-the-mic (reuse Ramble capture) |

Everything stays a proposal until it's kept, so it's safe to let the Coach move things freely.

## Mode 1: Quick plan (inline, no ritual)

- Entry: the existing command bar / composer ("fit these in today", or a voice note), or select tasks in Plan → "Fit in today".
- Stays on the current Today/day view. No mode switch, no full screen.
- The Coach replies in one line ("3 tasks, ≈2h 15m. Put them in the gaps after lunch") and the blocks fly into the gaps. A "3 changes · Keep" pill appears.
- Overflow: if it doesn't fit, the overflow tasks go into a "Tomorrow?" chip instead of overbooking the day.

## Mode 2: Planning ritual (full screen)

- Entry: the morning check-in, an evening "Plan tomorrow", the weekly review, or the Plan button.
- **macOS:** the window becomes the session. The Coach conversation sits on the left (~320px) and the day or week grid fills the rest. Sidebars are hidden; Plan groups (overdue, inbox, …) appear as a collapsible tray the Coach pulls from. It ends with a "Your day" summary and Start day.
- **iOS:** a full-screen modal. The calendar is the hero and the Coach dock sits at the bottom (bubble + composer + mic). The beats (look back → choose → shape) are short Coach turns, not separate pages.

## The week on a phone: three candidates (see `mobile-week.html`)

All three play the same Coach plan: 4 adds with estimates, 2 moves (one across days), 1 removal.

- **A · Week ribbon + day.** Seven mini columns on top (coloured slivers, plus a load bar per day that turns amber when the day is over); the full day below follows wherever the Coach is working. Moves slide across the ribbon while the day view swipes.
  - Gives you the whole week and one readable day at once, and the ribbon doubles as a day picker.
  - The ribbon is too small to read titles, so you look at two places at once.
- **B · Week as rows.** Each day is a row and time runs left to right, so all 7 days fit in portrait and a move between days is a short vertical hop.
  - Most like the landing clip: you see the whole week reshuffle at once.
  - Blocks are narrow, so titles get cut off. You'd need tap-to-peek or landscape for detail.
- **C · Change reel.** One change at a time, story-style: the pager swipes to the day, plays the change, and you Keep or Skip it.
  - Best readability and the most deliberate review; works for any number of changes.
  - You never see the week as a whole, and it's slow when there are 15+ changes.

**My lean:** **A as the default canvas, with C as its review mode.** The ribbon shows the week moving; tapping "Review 7 changes" steps through them on the big day view (C), with Keep/Skip and haptics. B is the most "wow" in the overview, but its tiny blocks hurt on a 390pt-wide screen.

## Data and API implications (no work yet)

- **Duration estimate on tasks**: a new nullable `estimateMinutes` column (and coach-draft items carry a proposed estimate). This needs a migration. Test it on a Neon branch, never the main DB.
- **Removal by the user** = decline an item, or a user-side `remove` op on an existing block; `DraftItemDto.op` already has `remove`.
- **Fly-in** can use the existing one-shot drafts: animate the items in sequence after the response. Streaming draft items is optional and can come later.
- **Touch drag on the grid** is new on iOS (today Plan ignores touch drags).

## Open questions

1. Phone week canvas: A, B, C, or A + C?
2. Quick plan on the phone: inline in Today (bottom dock grows), or does it also go full screen?
3. macOS ritual: Coach on the left with the grid on the right, or the Coach as a floating dock over a full-width grid (like the landing clip)?
4. Should the Coach's estimate be shown everywhere (task rows, Plan list), or only while planning?

---

# Round 3 (2026-11-30): canvas A picked, energy review

## Canvas A, tightened
- The ribbon now sits in its own tinted band, with day labels above the columns, 20px top and 14px bottom padding, and a divider.
- Between the ribbon and the timeline there's a day header row ("Sunday 15 · 2h 15m booked"), so the two no longer touch. Updated in `mobile-week.html`.

## Energy review: the same canvas, a different lens
Planning and reviewing use the **same ribbon + day canvas**. Planning shows ghost blocks; review shows energy. Prototype: `energy-review.html`.

**Visual language**
- **Energizing ↑**: a warm amber glow ring and badge.
- **Draining ↓**: the block desaturates, with a cool slate ring and badge.
- The goal colour always stays visible underneath.
- Ribbon slivers take the same warm or cool tint; unrated ones stay grey. Over a week, the ribbon becomes an energy heat strip.

**Capture: three iterations**
1. **Say it.** In the evening review you talk about your day.
   - Each phrase is underlined warm or cool as it's matched, and a dot flies from the phrase to its block, which then takes the rating.
   - One phrase can rate several blocks ("the admin stuff after lunch" → Invoices + Email triage).
   - Anything left unrated gets a follow-up: "And the 1:1 with Sam?" with ↑ / ↓ / Skip chips.
2. **Flick it.** One thumb: flick a block up for energizing or down for draining. Edge hints show which way is which, with a haptic tick on each.
   - On macOS this is right-click → Energy (exists today) plus `↑` / `↓` on a focused block.
3. **Mixed (recommended).** Say it first, then flick whatever is left.
   - The Coach's follow-up question and the flick gesture both work on the leftovers, so you're never forced to talk.

**Patterns: the weekly review**
- The week ribbon tinted by energy.
- Diverging bars (draining ← | → energizing) by **label**, by **time of day**, and later by project and goal.
- A Coach insight that quotes your own words as evidence: "you said the design review *'totally drained me'*".
- One action that feeds planning, e.g. "Keep afternoons meeting-light".
- Tap a row and its blocks light up in the week ribbon.

**macOS**
- The Coach column holds the transcript; hovering a phrase highlights its block and vice versa.
- The week grid replaces the ribbon. Patterns show in the right column of the weekly review.

## What this needs (no work yet)
- **Speech → ratings** endpoint: a transcript plus the day's occurrences go in; `{phrase, taskId|eventId, occurrence, rating, confidence}[]` comes out. Low-confidence matches become the follow-up question instead of a silent rating.
- **Keep the quote**: an optional `note` on `energy_ratings` (the matched phrase) so the Coach can cite it. This needs a migration (Neon test branch only).
- **Labels in the energy profile**: `energyProfile` leans per work title, project and part of day today. Add a per-label lean, since tasks already have `task_labels`.
- Ratings stay binary. "Not rated" is the neutral state.

## Open questions (round 3)
1. Capture: Say it, Flick it, or Mixed?
2. Does the energy review live inside the existing **Evening review** (with goal progress), or is it its own short step before it?
3. Should the Coach ever **infer** a rating without you saying it (e.g. from a skipped or overrun block)? That would show as a dashed "guess" you confirm.
4. Which pattern dimensions matter most: labels, time of day, project, goal, or meeting vs solo?

---

# Round 4 (2026-11-30): energy review v2, design-system pass

Feedback on v1: the yellow and slate tints were too loud and broke the design system. Talking normally should be the main path. Prototype: `energy-review.html` (v1 kept as `energy-review-v1.html`).

**Rules applied**
- Colours: only `ui/theme.css` tokens and the existing goal colours. Brand red appears only on the Coach mark (`Sparkles`), the mic and the primary button, as in the app today.
- Icons: Lucide only, and the ones the app already uses: `Zap` (Energizing) and `BatteryLow` (Draining) from `energy-screens.tsx`, plus `Sparkles`, `Mic`, `Check` and `Undo2`.
- Radii and shadows from the tokens: 5px buttons, 10px popovers and cards, `shadow-popover`.

**Rated state**
- A rated block gets a 12px `Zap` or `BatteryLow` icon in its top-right corner, ink at 60%. Nothing else changes; the goal colour stays.
- When a block is matched while you talk, it gets a one-off 1.5px ink outline that fades out over about 0.9s.
- The day header shows "6 of 7 rated".
- In the week strip, a dot under each day: filled means all rated, a ring means some are rated.

**Flow**
1. **Just talk.** The evening review opens on "How did today go? Just talk…" and a large mic.
   - The transcript streams in; phrases the Coach matched get a dotted grey underline.
   - Blocks get their icon as each phrase lands. Filler like "Honestly pretty good day" is ignored.
   - Anything left over gets one question, with outline `Zap` / `BatteryLow` buttons (the same style as the task sheet's Energy toggle).
2. **Check or fix.** Tap a block to open the same Energy menu as right-click on macOS. It shows the quote the rating came from, Energizing / Draining with a check on the current one, and Clear rating.
3. **Weekly pattern.** Monochrome diverging bars: Energizing in ink, Draining in light grey, labelled with the icons. The Coach's note quotes you, and it ends with one primary action.

**Dropped:** "Flick it" (swipe up or down). It competes with talking, and tap-to-fix covers corrections.

---

# Round 5 (2026-11-30): talk to the Coach to add, with Ramble merged in

Prototype: `coach-add.html` (iPhone Today + macOS Upcoming, playing the same session in sync).

**The merge:** the Coach dock *is* the Ramble panel.
- Same card anatomy as `ramble-stage.tsx`: checkbox, title, date pill, project pill, ✕, a skeleton shimmer while it's being worked out, and Add (ArrowUp) / Discard (✕) in the footer.
- Same staging rule: nothing is saved until Add or "that's all".
- What the Coach adds on top of Ramble:
  - an **≈ estimate** pill (`Hourglass`) on every task;
  - a **→ destination** once it has placed the task (14:00 / Thu 9:30 / Inbox);
  - **spoken edits** ("move the gym to the evening") as a change row with `ArrowRight` instead of a checkbox;
  - one summary line at the end explaining its choices.

**Where each task goes, and what you see**
- **Today with a time** → the card morphs into a dashed block in the free slot (its height comes from the estimate).
- **Another day** → on iPhone it flies to that day in the week strip and a dashed sliver appears; on macOS it morphs straight into that day's column.
- **No date** → it flies to the Inbox chip in the header, and the count bumps from 4 to 5.
- **Edit** → the existing block slides to its new time and leaves a fading dashed trail.
- **Add** → dashed outlines turn solid one by one, and the cards lift away (Ramble's existing exit). The done state reads "3 added · 1 moved" with Undo.

**iPhone space:** once a card is placed it collapses to one line ("Call the dentist → Thu 9:30") and the list scrolls, so the dock stays at about 270pt.

**Implications**
- Ramble's `interpretSegment` stays the capture seam. The Coach call runs on the staged list, not on each segment: it adds estimates and placements and understands edits.
- Out of scope for Ramble's v1 (ADR 0003, no LLM editing) but in scope here: "Actually, I meant…" editing, since an LLM is now involved.
- Entry points: the existing Ramble shortcut and waveform button open the Coach dock in capture mode. One surface instead of two.

---

# Round 6 (2026-11-30): talking to the Coach vs Ramble

Feedback:
- The Coach also needs a normal conversation, with an input field you can toggle.
- **Speaking to prompt** and **Ramble** must be clearly different, in the visuals and in where they sit.
- On desktop, drop the side column and keep the existing Coach bar: bottom centre, opened from the Sparkles button (`coach-bar.tsx`, `LiquidCoach`).

Prototype: `coach-voice.html`. Three variants, each on macOS and iPhone, each switchable between Chat, Speak to prompt and Ramble.

**Shared rules**
- Two icons, never mixed: `Mic` means dictate a message to the Coach; `AudioLines` means Ramble (the icon it already uses in the sidebar and quick add).
- Two kinds of result:
  - Speaking to prompt puts editable text in the Coach field, the sent message is marked "Spoken", and the Coach answers in a bubble. Any change it proposes is an action chip ("Block 14:00–16:00") that shows a ghost block on the grid.
  - Ramble produces task cards with an Add button (the Ramble anatomy, plus the Coach's ≈ estimate and → placement).
- While dictating, the Mic turns solid ink (not brand red) and a hint reads "Dictating a message to the Coach. Edit it, then send." Brand red stays reserved for Ramble's listening state and the send / Add actions.

**Variants**
- **A · Two doors.**
  - The Coach bar stays at the bottom with a Mic in its field.
  - Ramble stays with adding: the AudioLines next to Add task in the sidebar, plus a Ramble button in the toolbar that opens a capture popover at the top right. On iPhone, Ramble opens full screen from the header (and from quick add, as today).
  - *Clearest separation and the smallest change.*
- **B · One bar, two modes.** A segmented Ask | Ramble switch inside the Coach bar. *Everything in one place, but it's open to mode errors.*
- **C · Mic inside the field, Ramble beside it.** A round AudioLines button sits next to the Coach bar or Coach button and turns the same spot into the capture panel. *Same corner, told apart by container: in the field means typing, a separate button means a tool.*

**Recommendation: A.** "Add" things live where you add (Add task, quick add, toolbar); "talk" lives with the Coach. On iPhone, Ramble stays reachable from the quick-add composer's AudioLines button (as today) plus the header icon, so it's never more than one tap away. C is the fallback if you want one corner for everything.

---

# Round 7 (2026-11-30): one Coach, no modes; Ramble stays add-only

Decision (Devin): don't make the user choose between "prompt" and "Ramble" inside the Coach. **Everything said to the Coach is printed as your message first**, then the model works out what you meant: answer a question, make a change, or create tasks, any mix of them. **Ramble remains a separate, add-only tool** (AudioLines next to Add task / in quick add) that never talks back.

Prototype: `coach-chat.html` (macOS + iPhone in sync).

**Flow**
1. You speak (or type). Your words stream into your own message bubble, marked "Spoken".
2. A **"Read as"** line appears under your message: "Reading…" first, then tags like `a question` or `1 change · 2 new tasks`. This is what replaces modes: you can see how the Coach understood you before it acts.
3. The Coach answers.
   - **Changes** are chips ("Block 14:00–16:00") whose dashed block morphs onto the calendar. They turn into "✓ Blocked" once you agree, by voice ("Yes, do that") or by tapping.
   - **New tasks** are Ramble-style cards inside the reply: checkbox, title, date, project, ≈ estimate, → placement. The proposal ends with "2 tasks · nothing saved yet" and `Add 2`.
4. Add turns the dashed blocks solid and collapses the cards to "✓ 2 tasks added · Thursday and Inbox · Undo".

**macOS:** the existing Coach bar at the bottom centre, with a Mic inside the field. The conversation floats above the bar (as replies do today). While a block is being placed, the conversation fades to about 12% so you can see the calendar, then comes back.

**iPhone:** the Coach sheet opens **voice first**, with a big mic and "Tap to talk". A **keyboard toggle** to its left switches to the text field (which keeps a mic). The calendar stays visible above the sheet, so placements are seen directly.

**Ramble vs Coach, now**

| | Coach | Ramble |
|---|---|---|
| Icon / place | Sparkles, Coach bar / sheet | AudioLines, next to Add task and in quick add |
| What you get | Answers, changes, tasks (as a proposal) | Task cards only |
| Talks back | Yes | Never |
| Saves | On Add / accept | On Add / "that's all" |

**Implications**
- The Coach chat endpoint needs a structured reply: `{ text, changes: DraftItem[], tasks: StagedTask[] }`. Chat drafts (`kind: "chat"`) already cover the changes; new tasks could be `op: "add"` items with no time plus an estimate.
- The "Read as" tags come straight from that structure (counts by type), so no extra model call.
- Ramble's `interpretSegment` stays as is for the Ramble tool. The Coach doesn't use segment commands ("scratch that"); it works on the whole message.

## Round 8: full-screen talk, step aside for changes

Prototype: `coach-focus.html`. The idea came from the user's girlfriend.

- **Expand icon** (Lucide `Maximize2` / `Minimize2`) in the Coach's top-right corner. It opens the Coach full screen, like a normal chat. On macOS it covers the main area and leaves the sidebar. On iPhone the sheet goes to the top.
- **Two states, switched by the Coach:**
  - **Talking:** the reply has no changes, so the chat stays.
  - **Acting:** the reply has changes. A "Placing them in your week" chip appears, the chat folds into a review bar ("3 changes this week · Discard · Approve 3", mic, ⌃ to reopen the chat), and the calendar takes the screen with dashed blocks. Moved blocks leave a faded outline where they were.
- **Follow-up while reviewing:** speaking in the review bar opens a short slice of the chat. The Coach answers, the slice folds away, and the block moves.
- **Approve** makes the blocks solid and shows "✓ 3 changes applied · Undo". It then returns you to where you started (full-screen chat), and the chip in the thread becomes the receipt.
- **Implication:** the switch is just "does this reply carry draft items?" (`changes.length > 0` in the structured reply from Round 7). No extra classifier call is needed.

## Round 9: a character for the Coach

Prototype: `coach-character.html`. The Coach becomes a character drawn in the logo's language: horizontal strokes with round ends, at the logo's thin stroke-to-spacing ratio. The strokes slide into a new shape for each state (idle, listening, thinking, talking, changing your plan, done). That keeps the liquid button's "transformative" feel without it looking like a button.

- **A · Sprout:** a young bonsai with eyes in the canopy. Leaves fall while it thinks, and it grows a leaf when you finish something.
- **B · Dash:** a round face of strokes. Eyes and mouth are gaps in the lines.
- **C · Wisp:** six faceless strokes that form a waveform, an orbit, an arrow and a check.
- **Closed, it rests in the corner of the main column** and watches the pointer. Clicking hops it into the Coach header, where it replaces Sparkles. Each state maps directly to chat events, so no new data is needed.

## Round 10: Sprout at small sizes

Prototype: `coach-sprout.html`. The user picked Sprout. The problem: below 28px the gap-only eyes and mouth disappear.

- **Recommended: ink pupils + optical size.**
  - **Ink pupils:** a dark pupil (`--fg`) sits in each eye gap, so the gap reads as the white of the eye. The pupils carry the expression: they look up while thinking and follow the pointer. Blinking and the happy "done" face turn them into closed lids (– –). The mouth is a dark stroke.
  - **Optical size:** below 40px the canopy gets bigger, the eyes are larger and span two rows, and the trunk is shorter.
  - **Dark mode:** the pupils use the light ink, so it needs no special case. Define `--being` and `--ink` on the element that switches theme, not on `:root`, or they keep the light values.
- **Finer grain alone** (more, thinner lines) works on Retina but turns to mush on 1× screens.
- **The page magnifies the 20px icon at 1× and 2×,** so you can judge the real pixels.

## Round 11: Sprout inside the liquid button

Prototype: `coach-drop.html`. The user wants to keep the liquid button with the bonsai inside it.

- **A · Inside the red drop:** the tree is drawn in white with ink pupils, like the logo on a red app icon. When the Coach opens, the tree rides the liquid's leading edge into the bar. It turns red as the liquid turns white and lands in the bar's left slot, where Sparkles is today.
- **B · Glass drop:** the drop becomes clear with a faint red rim and a silver glint, and the approved red tree sits inside.
- **C · Planted:** the red drop is the soil, with the trunk in the liquid. When the Coach opens, the tree rides on top of the liquid and perches on whichever Coach surface is on top: the bar, or the conversation card once it appears.
- In all three, the drop's states drive both the liquid and the tree:
  - listening ripples the surface;
  - changing your plan stretches it toward the calendar;
  - done gives an overdamped bounce.
  The tree lags the drop's lean, so they read as one body.
- **Build note:** draw the tree as SVG lines over the WebGL canvas, following the sim body (position, jiggle). The shader needs no change.

## Round 12: built into the app (A · inside the red drop)

- `apps/client/src/sprout-strokes.ts` (+ test): the pure stroke geometry. `sprout.tsx`: the `<Sprout>` component, coloured by `--sprout-tree` and `--sprout-eye`.
- `liquid-coach.tsx`: `ride()` carries the face each frame. It sits in the drop when closed, on the liquid's leading edge while it flows, and in the composer's `CoachSproutSlot` when open, turning white → red with the liquid's mix. Without WebGL or with reduced motion, the blob and the slot draw the face themselves.
- `coach-bar.tsx`: `mood` is "think" while sending; "speak" or "act" for a moment when a reply or draft lands; "done" after accepting; "listen" while typing; otherwise "idle".
- `mobile-nav.tsx`: the face replaces Sparkles on the + slide (it fades in as the + slides left) and at the end of the rail.
- The liquid lab (`liquid.html`) has a mood picker.
