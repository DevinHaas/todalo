# Planning visualization: research (2026-11-30)

How award-winning, widely used planners, task managers and AI assistants make planning (and AI-assisted planning) feel visible and interactive. Feeds the todalo Plan / Coach redesign; concepts live in `concepts.md` next to this file.

Method: three web research passes (planners and calendars, task managers, AI planners and AI-proposal UX), primary sources first. Each claim carries its link. Claims from vendor marketing or secondary reviews are marked. **Motion, haptics and sound were almost never documented in writing**, so every "feel" detail below needs a hands-on check before we copy it.

## Synthesis: what matters for todalo

1. **Propose, preview, explicit accept is the winning AI pattern.** Morgen's AI Planner drafts a plan as a preview, nothing touches the calendar until "Schedule all", Esc discards, and every block stays editable during the preview (toggles, sliders, add/ignore tasks, adjust estimates). Akiflow's Aki "plans your day, then asks for your approval". todalo's coach draft already has this data model (`pending | accepted | declined` per item); what's missing is a preview that feels like the real thing and per-block accept on the grid itself.
2. **The AI should narrate what it did.** Sunsama's Autoplan (beta) drafts the day and puts a "Sunny" briefing beside it: the order chosen, items to double-check, requests it did not act on, plus a chat box to change things. todalo has `summary` per draft and `reason` per item, so this is mostly presentation.
3. **Re-flow, don't restart.** Morgen reflows an in-progress draft around a newly added event; Tiimo takes chat commands like "I'm late, move all my tasks by 10 min". Adjusting the proposal conversationally or by dragging, without regenerating, is what makes it feel collaborative.
4. **Ritual + calm beats automation for this audience.** Sunsama's guided daily planning ritual, Things' Today / This Evening split, Any.do's Moment (one task at a time) and Microsoft To Do's My Day suggestions are all lightweight ceremonies. Reclaim and Motion silently auto-move blocks; reviewers like the efficiency but it is invisible, which is the opposite of what we want.
5. **The award winners in this space win on calm, visual, inclusive design, not on AI power.** Tiimo (iPhone App of the Year 2025, ADA 2024 Inclusivity finalist) and Structured (ADA 2026 Inclusivity finalist) both show the day as a visual timeline of coloured blocks with icons, protect breaks/downtime, and use AI to pre-fill rather than to take over. Structured uses Apple's on-device Foundation Models to suggest tasks.
6. **Capture with a live preview.** Todoist Ramble shows tasks appearing as you speak, then "that's all" confirms. Same shape as a "timeline that fills while you talk".
7. **Touch scheduling has precedent but it's thin.** Things 3.25 added swipe-right-to-schedule; Things' Magic Plus is a draggable insert. Most apps' mobile planning is list-first with a modal for time. todalo's phone currently ignores touch drags in Plan, so this is a real gap.

## Awards (verified status)

| App | Award | Status |
|---|---|---|
| Tiimo | Apple App Store Awards 2025, iPhone App of the Year | Verified: Apple newsroom 2025-12-04 plus TechCrunch, Daring Fireball (see AI section) |
| Tiimo | Apple Design Awards 2024, Inclusivity, finalist | Verified via Apple ADA 2024 page and Tiimo's own post |
| Structured | Apple Design Awards 2026, Inclusivity, finalist (not winner) | Verified on Apple's 2026 list |
| Things 3 | Apple Design Award 2017 (Things 1 also 2009) | Cultured Code blog; Apple calls it a "two-time" winner |
| Fantastical | Apple Design Award (2015 or 2016, sources conflict); Mac App of the Year 2020 | Not fetched directly; year unresolved |
| Todoist | Google Material Design Award 2021 | Vendor/Google sources |
| TickTick | App Store Editors' Choice | Date unconfirmed |
| Sunsama, Motion, Akiflow, Reclaim, Amie, Notion Calendar, Morgen, Routine, Llama Life, Any.do, Microsoft To Do, Superlist | None found | |

## Gaps

- No written source for animation curves, haptics or sounds in any of these apps. Hands-on test (Tiimo, Structured, Sunsama, Morgen) is the next step if we want to borrow motion.
- Akiflow's "plan mode" was not found in primary sources. Clockwise's shutdown rests on a competitor page. No NN/g article on AI propose-and-approve was found.
- One search result (Motion) contained an embedded instruction to make an HTTP request; it was ignored.

---

# Part 1: planners and calendars

## Planner and calendar apps: planning interaction, feedback, and awards (as of 2026-11-30)

Method: Sunsama, Morgen, Amie, Akiflow, Reclaim, Notion Calendar, Tiimo, Structured and Fantastical were checked against vendor help docs and product pages (fetched and indexed). Apple's 2026 Apple Design Awards list was read from developer.apple.com. Third-party reviews were used only where marked. Motion's animation and haptics details were not found in any source. Vendor-page claims are vendor claims.

### Sunsama

- Planning interaction: Sunsama's 2026 help center documents "agentic daily planning" (aka Autoplan) as a beta. It drafts the day from connected tools and priorities, fits tasks around events and working hours, and shows everything it did so the user can keep, adjust, or undo it. The beta is on for new workspaces and opt-in for existing ones via Settings > Beta. Source: https://help.sunsama.com/docs/usage-guides/daily-planning
- Review and adjust: Sunny, the in-app AI assistant, opens beside the plan with a briefing (the order chosen, items to double-check, requests it did not act on and why, and tools items it left out). The user chats to move tasks or change estimates. Source: https://help.sunsama.com/docs/usage-guides/daily-planning ; https://help.sunsama.com/docs/usage-guides/sunny
- Legacy ritual: the manual flow still exists. It has a "Tasks + Calendar" stage, a timeline of estimated completion vs. shutdown time, defer for overcommitted tasks, timeboxing to calendar, and a shutdown step. Source: https://help.sunsama.com/docs/usage-guides/daily-planning/legacy
- Desktop vs mobile, feedback, animation, haptics: not found in the sources checked.
- Awards: none found.

### Motion

- Planning interaction: Motion's homepage markets "Auto-plan your day with smart scheduling" and an "AI Calendar Assistant" that "plans your day for you." Source: https://www.usemotion.com . Third-party reviews describe continuous re-optimization and a toggle to switch auto-scheduling off for manual planning. Source (third-party, competitor-authored): https://www.morgen.so/blog-posts/motion-review
- Drag and capacity: a Dupple FAQ says manual placement is respected (AI does not move manually placed tasks). Reviews describe drag-to-create "pretty much like Apple Calendar" and a team-workload view. Sources (third-party): https://dupple.com/reviews/motion ; https://www.capterra.com/p/214264/Motion/reviews/?rating=2 . Reviewers also report glitches and a weaker mobile app than Mac. Animation, haptics, sounds, and celebration moments: not found in any source. Unverified; needs a hands-on test.
- Awards: none found.

### Akiflow (Aki)

- Planning interaction: Aki is the AI assistant. Its page lists "Plan directly from your AI tool," "Auto-schedule (always in control)," and "Forward to Aki" for email. Aki's capability list includes "Planning your day or week" and "Checking your schedule & availability," and an example "Aki, plan my week and show me my top priorities." Sources: https://akiflow.com/aki ; https://akiflow.com/llms.txt
- Disputed point: a Morgen review (competitor) says Aki does not auto-schedule or rearrange the calendar. Reclaim's comparison (also a competitor) says it does. Akiflow's own page says "Auto-schedule" with "always in control," which suggests a propose-then-confirm model. No "plan mode" was found in any source. Source (competitor): https://www.morgen.so/blog-posts/akiflow-review
- Desktop vs mobile, feedback, animation, haptics: not found.
- Awards: none found.

### Reclaim.ai (now part of Dropbox)

- Planning interaction: the AI Planner "automatically adjusts scheduled items" as meetings are added, moved, or canceled, and "rebalances tasks, habits, meetings, and scheduling links." Auto-rescheduling resolves conflicts by moving flexible commitments. This is an automatic, background model, not a propose-and-approve one. Source: https://reclaim.ai/features/planner
- Flexible habits: each habit has an ideal time, ideal days, and an acceptable window. The system schedules at the ideal time and moves the habit inside the window when conflicts arise, with a "how aggressively to defend" setting. Source: https://reclaim.ai/habits
- Feedback and platform: the planner feedback is calendar-side (join meetings in one click). Desktop/mobile flow, animation, and haptics: not found.
- Awards: none found.

### Structured (unorderly GmbH)

- Planning interaction: Structured combines tasks and to-dos into one visual timeline. Source: https://structured.app
- AI: Apple's 2026 ADA write-up says the app uses the Foundation Models framework to "suggest and pre-fill tasks" (on-device AI suggestion, not a calendar-level auto-schedule). Source: https://developer.apple.com/design/awards/ . Apple also describes it as prioritizing "downtime as much as productivity" and "helping you find time to take breaks." This is the closest match in the set to "AI proposes, user accepts."
- Animation, haptics, sounds: not found in the sources checked.
- Awards: Apple Design Awards 2026, Inclusivity category, finalist (not a winner). Apple's page lists winners Guitar Wiz and Pine Hearts and lists Structured in the finalist group. Source: https://developer.apple.com/design/awards/ . A gori.me article agrees on finalist status but not the category: https://gori.me/?p=167320 (secondary).

### Amie

- Planning interaction: todos are dragged from a task panel onto the calendar as time blocks. They can be resized and rescheduled by drag. Source: https://amie.so/documentation/features/tasks
- AI: "Enable AI Scheduling" finds gaps and places unscheduled todos (duration and deadline inputs help). This is one-shot placement, not a previewed plan. Source: https://amie.so/documentation/features/tasks
- Agents and MCP: the homepage says the MCP gives Claude or ChatGPT access to calendar and todos, and Amie leans toward meeting notes and "autopilot" agents. Source: https://www.amie.so
- Preview/accept, animation, haptics, and desktop vs mobile: not found.
- Awards: none found. The homepage shows "#1 Product of the Day" (Product Hunt), which is not an Apple or Google award.

### Morgen (AI Planner)

- Planning interaction (the most explicit propose-then-approve flow found): the Planner drafts a plan from tasks, events, working hours, and Frames (templates for work blocks). It shows a preview; nothing reaches the real calendar until the user clicks "Schedule all." Esc discards. Source: https://www.morgen.so/guides/plan-your-day-using-the-ai-planner
- Tuning: quick toggles and sliders during generation, add or ignore tasks, move Frames, adjust estimates, plan 1-7 days at a time. Source: https://www.morgen.so/ai-planner
- Conflicts: it "will get notified when a conflict arises and rectify it in one click" after the plan is set. Source: https://www.morgen.so/ai-planner
- Animation, haptics, desktop vs mobile: not found.
- Awards: none found. A 4.8/5 Product Hunt rating appears in a third-party comparison, which is not an award.

### Tiimo

- Planning interaction: a chat-based AI co-planner creates, prioritizes, and schedules tasks; Apple's editors recommend chatting to move appointments. Source: https://apps.apple.com/app/1480220328 (App Store listing, from search; not fetched).
- Feedback: Tiimo's own award post says it added "focus timers into tasks" and "small celebratory cues." Source: https://www.tiimoapp.com/resource-hub/tiimo-winner-2025-app-store-awards . Specific animation, haptic, and sound behavior was not documented.
- Desktop vs mobile: iPhone/iPad-first, with Live Activities, widgets, and Lock Screen features. Source: same page.
- Awards:
  - App Store Awards 2025: iPhone App of the Year (verified via Tiimo's post, https://www.tiimoapp.com/resource-hub/tiimo-winner-2025-app-store-awards ; Apple's own App Store story was not fetched).
  - Apple Design Awards 2024, Inclusivity: finalist, per Tiimo's own page (https://www.tiimoapp.com/resource-hub/tiimo-2024-apple-design-awards). One Apple App Store story said "won," which conflicts with Tiimo's own wording. Tiimo's wording is the one I trust here, but Apple's 2024 list was not checked directly.
  - Tiimo does not appear in Apple's 2026 ADA list (https://developer.apple.com/design/awards/).

### Notion Calendar (formerly Cron)

- Planning interaction: Notion's product page is a general calendar ("all of your commitments, now in one place"). Source: https://www.notion.com/product/calendar . The AI Connector lets Notion AI search calendar events. The AI Meeting Notes block can summarize meetings. Source (from search, not fetched in full): https://www.notion.com/blog/introducing-notion-calendar
- AI for planning: none found. A July 2026 third-party review says the calendar has "no AI assistant features" (source: https://aisotools.com/blog/notion-calendar-review-2026, search result only, not read).
- Feedback, animation, haptics, desktop vs mobile: not found.
- Awards: none found.

### Fantastical (Flexibits)

- Planning interaction: a calendar and tasks app. No AI planning or auto-scheduling flow was found in the sources checked. Source: https://flexibits.com/fantastical
- Awards:
  - Apple Design Award: TechCrunch reports Fantastical 2 among 2015 winners (https://techcrunch.com/2015/06/08/fantastical-2-workflow-robinhood-among-winners-at-apple-design-awards/amp/, search result, not fetched). A Cornell page gives 2016, so the year is unresolved. Flexibits' own page is said to list the award, but I could not confirm the text. Treat as "won an ADA, year unconfirmed."
  - Apple Mac App of the Year 2020: Flexibits blog (https://flexibits.com/blog/2020/12/fantastical-is-the-mac-app-of-the-year/, search result, not fetched). This is an App Store Award, not an ADA.
  - Not in Apple's 2026 ADA list (https://developer.apple.com/design/awards/).

## Cross-cutting notes

- Most "AI proposes, user approves" patterns: Morgen (explicit preview, Schedule all / Esc), Sunsama Autoplan (review, adjust, undo with a briefing), Structured (on-device suggestions and pre-filled tasks).
- Auto-reschedule without approval: Reclaim and Motion.
- Awards are rare among these apps. Only Tiimo (App Store 2025 iPhone App of the Year; ADA 2024 finalist) and Structured (ADA 2026 finalist) are verified in the Apple material. Fantastical has an ADA claim with a conflicting year.
- Not verified for any app: animations, haptics, sounds, capacity/workload visualization (except third-party reviews for Motion), desktop vs mobile differences.

---

# Part 2: task managers

## Task manager planning UX research (as of 2026-11-30)

Method: primary pages fetched where possible (Apple developer awards, Things features page, Todoist Ramble pages, Ramble help, TickTick features, Routine AI assistant page). Items marked **[secondary]** come from search-result summaries or third-party reviews, not a page I opened. Items marked **[unverified]** could not be confirmed from a source.

---

### Things 3 (Cultured Code)

- **Core planning interaction:** Today is an auto-collected list of due and scheduled to-dos; This Evening is a separate section at the bottom of Today for to-dos you will do later in the day. Upcoming is the week-ahead planning view. Calendar events show alongside to-dos in Today and Upcoming. ([Things features](https://culturedcode.com/things/features/), [Wikipedia](https://en.wikipedia.org/wiki/Things_(software)))
- **Motion and feedback:** The vendor page says "The animations are smooth" with no further detail. The Magic Plus button can be dragged to insert a to-do at an exact spot in Today, under a heading, or into a day in Upcoming; it can also be dropped on the Inbox target. ([Things features](https://culturedcode.com/things/features/)). Haptics, sounds, and completion celebrations: **[unverified]**, not found on the features page.
- **Mac vs iOS:** Things 3.25 for Mac (released 2026-11-24) adds touch optimization for touchscreen MacBook Pro: a rightward swipe on a to-do opens the scheduling dialog, a leftward swipe selects it, date pickers get larger touch targets, and the sidebar resizes by touch. ([MacRumors](https://www.macrumors.com/2026/11/24/things-3-25-for-mac-gains-touch-gestures/)). Mac has Quick Find "Type Travel": start typing to jump to a list without a shortcut. ([Things features](https://culturedcode.com/things/features/)). Siri can add reminders on iPhone. ([Things features](https://culturedcode.com/things/features/))
- **Awards:** Apple Design Award winner in 2009 (per Wikipedia; the 2009 ADA entry is not separately verified on Apple's site) and 2017 for Things 3 (verified on the vendor blog: "Things - Apple Design Award Winner 2017"). Developer.apple.com calls Things a "two-time Apple Design Award winner". ([Cultured Code WWDC 2017 post](https://culturedcode.com/things/blog/2017/06/back-from-wwdc/), [Wikipedia](https://en.wikipedia.org/wiki/Things_(software)), [Apple Developer article](https://developer.apple.com/articles/things/)). Also MacStories Selects: Best App Update of 2018 and Best New Feature of 2023 ([Wikipedia](https://en.wikipedia.org/wiki/Things_(software))). No 2024-2026 ADA finalist entry for Cultured Code found (the "Things, Inc." finalist in ADA 2024 is a different company, Rooms: [ADA 2024](https://developer.apple.com/design/awards/2024/)).

---

### Todoist (Doist)

- **Core planning interaction:** Ramble is voice-to-tasks: tap the waveform icon in Quick Add or the sidebar, speak, and tasks appear in a preview as you talk; end with "that's all" or the checkmark/Add tasks button. ([Ramble help](https://www.todoist.com/help/todoist/todoist-and-ai/dictate-to-add-tasks-with-ramble-P1Raq7vVF)). It extracts dates, priorities, and project context. ([TechCrunch, Jan 2026](https://techcrunch.com/2026/01/21/todoists-app-now-lets-you-add-tasks-to-your-to-do-list-by-speaking-to-its-ai/)). Plan-the-day as a conversation happens through the MCP connector: "Ask [Claude] to plan your week, then turn the plan into tasks without leaving the chat." ([Todoist AI tools](https://www.todoist.com/ai-tools)). Free-plan limit: 10 Ramble sessions per month, counted only when a task is found **[secondary, from Todoist help summary via search]**.
- **Motion and feedback:** No primary-source detail on animation, haptics, or sound for Ramble or Upcoming **[unverified]**. Calendar layout: drag a task to a date; on mobile, press and hold an empty slot to add a task; a Dynamic Add button can be dragged to a day to create and schedule. ([Todoist calendar layout help, via search](https://www.todoist.com/help/articles/use-the-calendar-layout-in-todoist-lPHRQTu0o)). Upcoming view: flip through the calendar a week at a time and drag tasks to days. ([Engadget](https://www.engadget.com/todoist-upcoming-view-task-schedule-to-do-list-app-140019612.html))
- **Desktop vs mobile:** Ramble runs on iOS, Android, desktop, and web, and on macOS the shortcut is configurable in Settings > Desktop. ([Ramble help](https://www.todoist.com/help/todoist/todoist-and-ai/dictate-to-add-tasks-with-ramble-P1Raq7vVF)). Calendar layout is Pro/Business only; the monthly calendar is on web/macOS/Windows and weekly on iOS/Android; manual sorting is not available in the calendar layout ([calendar help, via search](https://www.todoist.com/help/articles/use-the-calendar-layout-in-todoist-lPHRQTu0o)).
- **Awards:** No Apple Design Award or App Store award found. Google Material Design Award 2021 (large-screen category) for the Android app ([Dribbble post](https://www.dribbble.com/shots/17259558-Todoist-Material-Design-Award-Winner-2021)). Editors' Choice for personal task management from a review site, Yahoo Tech, which is not an Apple or platform award ([Yahoo Tech](https://tech.yahoo.com/general/articles/todoist-175500531.html)).

---

### TickTick

- **Core planning interaction:** Calendar views (Yearly, Monthly, Weekly, Agenda, Multi-Day, Multi-Week) and a Timeline view; daily reminder "to review your tasks and plan your day ahead" ([TickTick features](https://ticktick.com/features)). A "Plan Your Day" flow that walks through overdue and today's tasks one at a time **[secondary, via search summary; not on a primary page I opened]**. No AI "plan my day" feature confirmed on primary pages; TickTick's own features page does not list AI planning. The AI help category exists (help center lists "AI Features") ([TickTick help](https://support.ticktick.com/hc/en-us)), but I did not open its contents.
- **Motion and feedback:** Pomodoro is tied to a task and counts completed cycles **[secondary, via search summary]**. Animations, haptics, and sound: **[unverified]**.
- **Desktop vs mobile:** Home-screen widgets let you view and quick-add tasks on mobile; a browser extension and email-to-task capture for desktop ([TickTick features](https://ticktick.com/features)). Keyboard and gesture detail: **[unverified]**.
- **Awards:** App Store page shows an "Editors' Choice" label in the Ratings and Reviews section; the date and region are not confirmed ([TickTick on App Store](https://apps.apple.com/app/ticktick-todo-task-list/id626144601)). No Apple Design Award found. Webby: no result found.

---

### Routine (routine.co)

- **Core planning interaction:** Vendor-described AI assistant that is "proactive", "organizes your day", can "prepare your day, reschedule meetings, or surface what matters most", and takes voice commands to create tasks and schedule meetings ([Routine AI assistant](https://routine.co/features/ai-assistant)). Secondary reviews say it does not auto-schedule a full day, unlike Motion ([Ellie Planner review, 2026, secondary](https://ellieplanner.com/comparisons/routine-app-review)). The two accounts conflict, so treat the day-planning claim as unverified.
- **Motion and feedback:** Not found on primary pages **[unverified]**.
- **Desktop vs mobile:** Platforms listed as macOS, Windows, Linux, Web, iOS, Android; voice commands "walking, commuting" ([Routine AI assistant](https://routine.co/features/ai-assistant)).
- **Awards:** None found.

---

### Llama Life

- **Core planning interaction:** Single-task timer. Each task gets its own countdown timer based on "timeboxing"; the app is meant to focus on one thing at a time. A reviewer says that after you add tasks, you can see the time you'd finish all of them ([Llama Life, App Store, via search](https://apps.apple.com/us/app/adhd-organizer-llama-life/id6454469750)).
- **Motion and feedback:** A "nag" chime that brings users back on track is praised. Audio alerts were reported as broken after switching web to app in Sept 2025 (vendor blamed device settings) ([App Store reviews, via search](https://apps.apple.com/us/app/adhd-organizer-llama-life/id6454469750)).
- **Desktop vs mobile:** Available on App Store and Google Play ([Google Play listing](https://play.google.com/store/apps/details?id=com.llamaapp)). Platform-specific gestures: **[unverified]**.
- **Awards:** None found. Note: the URL llamalife.com returned an unrelated page, so the vendor site was not used.

---

### Structured (structured unorderly GmbH)

- **Core planning interaction:** SwiftUI daily planner that "optimizes open slots on your calendar" and finds time for breaks; uses the Foundation Models framework "to suggest and pre-fill tasks" ([Apple ADA 2026](https://developer.apple.com/design/awards/)). This is a directly relevant AI-suggest-then-accept pattern.
- **Motion and feedback:** Not found **[unverified]**.
- **Desktop vs mobile:** Listed for iOS, iPadOS, macOS, watchOS ([Apple ADA 2026](https://developer.apple.com/design/awards/)).
- **Awards:** Listed on the Apple Design Awards 2026 page under Inclusivity. The page text does not show whether it is a Winner or Finalist, so status is **[unverified]**.

---

### Akiflow (secondary sources only; primary site not opened)

- **Core planning interaction:** Pulls tasks from other apps into one daily plan; reviewers describe dragging tasks onto the calendar at the start of the day; features include daily planning rituals, time slots, and an end-of-day shutdown ritual ([Carly review](https://www.usecarly.com/blog/akiflow-review/), [Akiflow command bar](https://akiflow.com/features/command-bar/)) **[secondary]**.
- **Motion and feedback:** Not found **[unverified]**.
- **Desktop vs mobile:** Command bar on desktop ([Akiflow command bar](https://akiflow.com/features/command-bar/)). Pricing reported differently across sources **[secondary]**.
- **Awards:** None found.

---

### Any.do (Moment and My Day)

- **Core planning interaction:** Moment walks you through personal tasks one at a time to set the day's priorities. Free users get 5 Moment sessions per month. Only personal lists are supported. A daily push can open it at a set time ([Any.do Moment support](https://support.any.do/en/articles/8635882-any-do-moment)). Launch in 2013; early coverage said it opens on a new screen with four color-coded buttons at the bottom ([TheNextWeb, 2013](https://thenextweb.com/news/any-do-extends-its-productivity-app-with-any-do-moment-a-simple-planner-to-help-you-tackle-the-day-ahead)).
- **Motion and feedback:** Not found **[unverified]**.
- **Desktop vs mobile:** Moment is also available in a web version ([Any.do web Moment](https://www.any.do/daily-planner-moment-app-for-web)). Users found Moment and My Day confusing, and an App Store reviewer said "Plan my day" is buried in a menu **[secondary, via search]**.
- **Awards:** None found.

---

### Microsoft To Do (My Day and suggestions)

- **Core planning interaction:** Suggestions pane opened from the lightbulb icon at the top of My Day. It proposes important tasks, including ones with deadlines and starred tasks. Unfinished My Day tasks return to suggestions the next day ([Microsoft support](https://support.microsoft.com/ToDo/my-day-and-suggestions)). Adding suggestions to My Day requires about one day of use ([Microsoft support, via search](https://support.microsoft.com/ToDo/my-day-and-suggestions)). Planning tomorrow's My Day in advance is not supported, per user forums ([Microsoft Tech Community, via search](https://techcommunity.microsoft.com/t5/microsoft-to-do/my-tommorrow/m-p/167408)).
- **Motion and feedback:** Not found **[unverified]**.
- **Desktop vs mobile:** Web and apps; keyboard detail not confirmed **[unverified]**.
- **Awards:** None found.

---

### Superlist

- **Core planning interaction:** Natural-language capture ("call Sarah tomorrow at 3pm" becomes a dated task) and AI-assisted list generation for starting projects ([Superlist App Store](https://apps.apple.com/us/app/superlist-to-do-list-notes/id1547585270)). Voice input is Pro-only ([TechRadar review](https://www.techradar.com/pro/superlist-review)).
- **Motion and feedback:** Praised for interface quality ([TechRadar review](https://www.techradar.com/pro/superlist-review)); animation specifics **[unverified]**.
- **Desktop vs mobile:** Mac, Windows, iOS, Android, plus iPad and Vision per the App Store listing ([Superlist App Store](https://apps.apple.com/us/app/superlist-to-do-list-notes/id1547585270)). Sync complaints appear in reviews.
- **Awards:** None found.

---

### Tiimo (planning reference, not a task manager; included for visual planning)

- **Core planning interaction:** Visual daily timeline for planning, built for neurodivergent users.
- **Motion and feedback:** Not verified.
- **Desktop vs mobile:** iPhone, iPad, Apple Watch per Apple ADA 2024 listing.
- **Awards:** Finalist, Inclusivity, Apple Design Awards 2024 ([Apple ADA 2024](https://developer.apple.com/design/awards/2024/)). iPhone App of the Year 2025 per Tiimo's own post ([Tiimo blog](https://www.tiimoapp.com/resource-hub/tiimo-winner-2025-app-store-awards)); the Apple App Store Awards 2025 list was not opened, so **[vendor-sourced]**.

---

## Key sources

- Apple Design Awards 2025: https://developer.apple.com/design/awards/2025/
- Apple Design Awards 2026: https://developer.apple.com/design/awards/
- Apple Design Awards 2024: https://developer.apple.com/design/awards/2024/
- Things features: https://culturedcode.com/things/features/
- Todoist Ramble help: https://www.todoist.com/help/todoist/todoist-and-ai/dictate-to-add-tasks-with-ramble-P1Raq7vVF
- Routine AI assistant: https://routine.co/features/ai-assistant
- TickTick features: https://ticktick.com/features

---

# Part 3: AI planners and AI proposal UX

## AI planners and AI proposal UX: research notes (as of 2026-11-30)

Scope: AI planners and assistants that propose plans or schedules and let users preview, accept, reject, or adjust them. Sources are primary (vendor help docs, newsroom, support pages) where possible, with reputable coverage otherwise. "Vendor claim" means the source is the vendor's own marketing or help text, not independent testing.

Verification notes:
- Apple 2026 Apple Design Awards newsroom page was read in full (dated 2026-06-02).
- Tiimo product AI page was read in full (undated marketing page).
- Akiflow AI calendar page was read (headline and approval copy).
- Other claims come from search-result summaries of the cited pages; treat them as unverified at the line level where noted.
- One search result (Motion help page) contained embedded text asking the reader to send an HTTP GET request. It was ignored and is not reflected here.

---

### Tiimo (Tiimo AI Co-Planner)

- **Core interaction:** Conversational input. The user types or speaks a brain dump ("plan my workday", "help me prep for a trip"). The Co-Planner turns it into tasks, breaks them into steps, and estimates duration. Vendor marketing describes it as sorting and timing the list rather than proposing a separate draft to accept. Adjustment is by voice or chat ("I'm late, move all my tasks by 10 min"). Source: https://tiimoapp.com/product/ai-planning (vendor claim, read in full). Search summary of https://www.tiimoapp.com/resource-hub/ai-planner also describes skip, reorganize, and tweak. No explicit accept or preview step was found in vendor copy, so treat "accept" as unverified.
- **Motion and feedback:** Vendor copy says the co-planner "reshuffles the day for you" when plans change, and gives per-task time estimates that the user can edit. Independent evidence is limited to a TechRadar review cited in search coverage (https://www.techradar.com/computing/websites-apps/timo) that supports the time-estimate point. Feedback loop and undo: not found.
- **Desktop vs mobile:** Vendor page says "Start planning on desktop" (web app, weekly calendar with AI chat panel) and lists iOS, iPadOS, watchOS, Android, and Web. Source: https://tiimoapp.com/product/ai-planning (vendor claim).
- **Awards:** Verified. Tiimo won iPhone App of the Year in Apple's 2025 App Store Awards, announced 2025-12-04. Apple newsroom: https://apple.com/newsroom/2025/12/apple-unveils-the-winners-of-the-2025-app-store-awards . Cross-checked in TechCrunch (https://techcrunch.com/2025/12/04/ai-finds-its-way-into-apples-top-apps-of-the-year), Daring Fireball (https://daringfireball.net/2025/12/2025_app_store_award_winners), and MacRumors (https://www.macrumors.com/2025/12/04/apple-announces-2025-app-store-award-winners/). Note: I did not read the iPhone line in the Apple page text itself. Tiimo was a 2024 Apple Design Award finalist in Inclusivity (TechCrunch, above).

### Morgen (AI Planner)

- **Core interaction:** Propose, then accept. The planner reads tasks, events, working hours, and "Frames", then drafts a daily plan (up to 8 days ahead). Nothing syncs to Google, Outlook, or iCloud until approved. Accept with "Schedule all". Users can edit individual blocks, regenerate, or reject. Reject by pressing Esc, which discards the plan. Source: https://www.morgen.so/guides/plan-your-day-using-the-ai-planner (help guide, Feb 2026; content read via search summary). Also: https://www.morgen.so/for-ai and https://www.morgen.so/guides/how-to-reschedule-tasks-in-morgen (rescheduling pop-up offers reschedule ASAP, reprioritize with AI Planner, or unschedule).
- **Motion and feedback:** While in planning mode, adding an event reflows the draft around it. Drag tasks into new slots and resize blocks even after using AI suggestions (Morgen comparison content: https://www.morgen.so/blog-posts/ai-planner). A "Frames" feature lets users drop tasks into blocks themselves or let the AI fill them.
- **Desktop vs mobile:** Not verified in the guide text I saw. The planning mode is documented in the web/desktop app; check the guide for mobile parity.
- **Awards:** None found.
- **Status:** One Morgen FAQ says the AI Planner is in beta (https://www.morgen.so/faq; search summary). Marketing pages are self-descriptions.

### Akiflow (Aki, AI Calendar)

- **Core interaction:** Propose, then approve. Headline copy: "The AI Calendar that plans your day, then asks for your approval. Akiflow proposes a complete schedule that fits your real calendar. You review it, approve it..." Source: https://akiflow.com/ai-calendar-copilot (vendor claim, read). Aki can also be asked conversationally ("What's my plan for today?"), which pulls up the schedule, flags unassigned tasks, and prompts time-blocking. Source: Akiflow launch changelog, https://akiflow.canny.io/changelog/aki-in-app-your-personal-ai-executive-assistant-beta (search summary).
- **Motion and feedback:** Vendor claims Aki reschedules tasks, nudges meetings, and protects deep-work blocks when plans change (https://akiflow.com/ai-calendar-copilot). A user asked on Product Hunt whether Aki can move items without confirmation. The reply said it is "not mostly one-way", without detail (Product Hunt Akiflow thread, https://www.producthunt.com/p/akiflow/aki-2 ; search summary, unverified). A feature request asks for Aki to build the daily schedule from the day's and overdue tasks, which suggests this is not fully shipped (https://akiflow.featurebase.app/p/involving-aki-in-our-daily-rituals-and-goal-setting).
- **Desktop vs mobile:** Akiflow is on the App Store (https://apps.apple.com/us/app/akiflow-time-blocking-calendar/id1621279084). Mobile-vs-desktop Aki differences not verified.
- **Awards:** None found.

### Motion (AI Employees and auto-scheduling)

- **Core interaction:** Auto-scheduling, not proposal-accept. Motion's AI arranges tasks by priority, deadline, duration, and dependencies, and respects working hours and busy events. Pinning a task reduces the AI's freedom. A "Hard Deadline" setting can place tasks outside their assigned schedule. Source: https://www.usemotion.com/help/time-management/auto-scheduling/concept-auto-scheduling (vendor help, search summary).
- **Motion and feedback:** Changes happen automatically; the documented review loop is reschedule-after-the-fact. AI Employees run manually or autonomously on events such as a new email (https://www.usemotion.com/ai-employees, Beta, vendor). One G2 reviewer said AI Employees documentation is hard to follow (https://www.g2.com/products/motionapp/discuss, search summary).
- **Desktop vs mobile:** Not verified.
- **Awards:** None found.

### Reclaim.ai

- **Core interaction:** Automatic blocking. The user sets estimated duration, priority, deadline, and earliest start for a task, and Reclaim places time blocks on the calendar and moves them as the day changes. Tentative blocks can be protected until a deadline nears. Source: https://reclaim.ai/tasks and the Reclaim Google Workspace Marketplace listing, https://workspace.google.com/marketplace/app/reclaimai/950518663892 (vendor, search summary). Reclaim does not manage the task list itself.
- **Motion and feedback:** Blocks move silently when meetings shift. Deleting a block signals that time is still needed, and the task gets rescheduled (https://reclaim.ai/blog/akiflow-vs-reclaim, vendor blog). Calendar duplication is a reported user complaint (https://www.g2.com/products/reclaim-ai, 4.8/5 from 141 reviews, search summary).
- **Desktop vs mobile:** Not verified. Calendar support is Google Calendar with Outlook support reported as limited or in development by third-party guides in early 2026 (search summary; verify).
- **Awards:** None found.

### Clockwise (historical reference)

- **Core interaction:** Propose, then confirm. The AI Scheduler returns a proposal of what it would change and makes no changes until the user confirms. Confirm applies within a minute; cancel changes nothing. Source: https://support.getclockwise.com/article/207-interacting-with-the-ai-scheduler (vendor help, search summary).
- **Status:** A competitor comparison page says the Clockwise app stopped being available on 2026-03-27 (https://reclaim.ai/compare/clockwise-alternative, Reclaim's marketing; treat as vendor-sourced). Clockwise's own page says "Our Next Chapter" and thanks 40,000 organizations (https://getclockwise.com/ai). Verify directly before citing as shut down.
- **Desktop vs mobile:** Not verified.
- **Awards:** None found.

### Sunsama

- **Core interaction:** Manual daily planning. The ritual pulls in tasks, estimates time, and schedules them into calendar blocks. Independent 2026 reviews say its guidance is rule-based (time math, overcommit warnings), not AI-generated plans. Source: https://www.sunsama.com/features/ai (vendor AI page, claims automatic planning), contrasted with https://www.asianefficiency.com/schedule-management/sunsama-review/ (last updated 2026-07-06, search summary).
- **Motion and feedback:** Not AI-driven. The only AI touch found is a changelog item where AI fills planned time, channel, and name for tasks created from MS Teams (https://sunsama.canny.io/changelog, search summary).
- **Desktop vs mobile:** Not verified.
- **Awards:** Wirecutter named Sunsama its best scheduling tool (2025), per https://www.sunsama.com/wirecutters-best-scheduling-tool-2025 (vendor-hosted link; Wirecutter original not read). Sunsama's own copy describes minimal AI.

### Structured (daily planner)

- **Core interaction:** Timeline planner with drag-to-schedule. Vendor and reviewer coverage describe AI-assisted pre-filling for planning days. Not verified in detail.
- **Motion and feedback:** Not verified.
- **Desktop vs mobile:** Not verified.
- **Awards:** 2026 Apple Design Award finalist in Inclusivity, not a winner. Verified on Apple's newsroom: https://www.apple.com/newsroom/2026/06/apple-reveals-winners-of-the-2026-apple-design-awards/ . A TWiT article listing Structured as a winner is wrong on this point (https://twit.tv/posts/tech/apple-design-awards-2026-winners-which-apps-won-big).

### Google Gemini in Calendar and Gmail ("Suggested times", "Help me schedule")

- **Core interaction:** Scheduling suggestions, not day plans. In Calendar, a "Suggested times" button on a new meeting proposes slots based on attendee availability and working hours, with "More suggestions" available. Source: https://support.google.com/calendar/answer/16690875 (Google help, read via summary); Workspace update Jan 2026: https://workspaceupdates.googleblog.com/2026/01/improved-meeting-suggestions-gemini-calendar.html . In Gmail, "Help me schedule" proposes 4 slots by default for up to 20 guests; group support added March 2026: https://workspaceupdates.googleblog.com/2026/03/use-help-me-schedule-in-gmail-to-easily-set-up-a-meeting-time-with-multiple-guests.html
- **Motion and feedback:** Suggestions appear inline; the user picks one and the invite is sent. No animated draft or undo was found.
- **Desktop vs mobile:** Calendar suggestions are not available in the Android, iPhone, or iPad apps (https://support.google.com/calendar/answer/16690875, search summary).
- **Awards:** None. Requires an eligible Workspace plan (help page).

### Microsoft Copilot in Outlook (and Teams)

- **Core interaction:** Automated rescheduling with rules. Copilot proposes the nearest available time within the day ranges the user accepts, for conflicting events. Source: https://support.microsoft.com/en-us/topic/automatically-reschedule-events-with-copilot-in-microsoft-outlook-and-microsoft-teams-b07da559-387e-4b95-92eb-8c8f0be065a7 (Microsoft support, read via summary). Day planning from the inbox: Microsoft's March 2026 guide says Copilot can turn the inbox into a plan for the day (https://www.microsoft.com/en-us/microsoft-365-life-hacks/?p=11211, search summary).
- **Motion and feedback:** Reviews are mixed. One user reported a meeting was created without the Teams link (search summary, UC Today). UC Today (June 2026) says Microsoft recommends reviewing agent actions rather than setting and forgetting (https://www.uctoday.com/project-management/the-end-of-inbox-overload-microsofts-copilot-update/).
- **Desktop vs mobile:** Not verified.
- **Awards:** None found.

### Apple Intelligence (iOS 26 / iOS 27 Calendar and Reminders)

- **Core interaction:** Suggestions the user accepts item by item. iOS 26 Suggested Reminders pull reminders from shared text, and the user picks which to add and which list. Source: https://support.apple.com/en-au/124025 (Apple support). iOS 26 "Add to Calendar" appears after a screenshot with an event, a one-tap create. Source: https://9to5mac.com/2025/10/21/ios-26-gives-apples-calendar-app-a-convenient-new-advantage/ (coverage). iOS 27 Smart Events parses a typed description into an event title, people, place, and duration (https://www.macrumors.com/guide/ios-27-calendar-reminders/, coverage). No Siri proactive calendar suggestions were verified for iOS 26.
- **Motion and feedback:** Apple says outputs may vary and details should be checked (support page, search summary).
- **Desktop vs mobile:** iPhone-first. Mac parity not verified.
- **Awards:** None for these features.

### Notion (Agent calendar tools; Notion Calendar not verified)

- **Core interaction:** Chat. April 2026 release: the agent reads the user's calendar to find shared time, shows a ranked list, lets the user compare schedules, then books, all in chat. Source: https://www.notion.com/releases/2026-04-15 (Notion release notes, search summary).
- **Motion and feedback:** July 2026 release adds calendar tools to show, move, and create meetings from chat. Source: https://www.notion.com/releases/2026-07-16 (search summary). Desktop only at launch, mobile "coming soon" per the release.
- **Desktop vs mobile:** Desktop first, mobile to follow (same release).
- **Awards:** None found. No proactive plan-proposal UI found in Notion Calendar itself.

### ChatGPT Pulse

- **Core interaction:** Daily visual briefing rather than a schedule. Pulse uses chat, Gmail, and Google Calendar (off by default, opt-in in settings). Each update can be expanded, used as a starting point for next steps, or saved. Source: https://openai.com/index/introducing-chatgpt-pulse/ (OpenAI, Sept 2025, search summary).
- **Motion and feedback:** Thumbs up and down train what appears. No accept flow for calendar events was found.
- **Desktop vs mobile:** At launch, Pro users on mobile only, per coverage (https://www.techradar.com/ai-platforms-assistants/chatgpt/chatgpts-new-pulse-feature-will-help-you-manage-your-day-with-handy-visual-updates). Current availability not verified.
- **Awards:** None found.

### Saner.ai

- **Core interaction:** Chat-based AI assistant inside a calendar view, with a "Focus Box" for the day's priorities. Proposes next steps from Gmail that the user can accept or deselect. Source: https://www.saner.ai/blogs/sunsama-reviews and https://blog.saner.ai/sunsama-reviews (vendor blog, search summary). Independent coverage is sparse.
- **Motion and feedback:** Not verified.
- **Desktop vs mobile:** App Store rating 3.0 from 13 ratings; Google Play 1.9 from 72 ratings, per an independent comparison (https://www.eesel.ai/blog/saner-ai-alternatives, search summary). Treat as weak evidence.
- **Awards:** None found.

### Fyxer AI (email and calendar assistant)

- **Core interaction:** Proposes scheduling in email drafts. Calendar drafts are opt-in under Preferences, with Google Calendar or Outlook connected. Source: https://intercom.help/fyxerai-helpcenter/en/articles/10944788-how-fyxer-ai-uses-your-calendar-to-help-schedule-events (vendor help, search summary).
- **Motion and feedback:** Draft review, then send. Reviewers say it is closer to inserting a scheduling link than booking (https://meetergo.com/en/magazine/fyxer-ai-reviews, search summary).
- **Desktop vs mobile:** Not verified.
- **Awards:** None found.

### Dola and Superhuman

- Not researched. The Dola search returned nothing usable. Superhuman was not searched in this pass.

---

## AI proposal UX patterns

- **Propose, preview, then explicit accept (strongest pattern in this set).** Morgen's "Schedule all" gate with nothing synced until approval (https://www.morgen.so/guides/plan-your-day-using-the-ai-planner). Akiflow's "plans your day, then asks for your approval" (https://akiflow.com/ai-calendar-copilot). Clockwise's confirm-or-cancel proposal (https://support.getclockwise.com/article/207-interacting-with-the-ai-scheduler). A 2026 Morgen comparison describes the same approve-before-scheduling model as the copilot style (https://morgen.so/blog-posts/clockwise-alternatives, search summary; vendor-sourced).
- **Escape-to-discard.** Morgen maps reject to Esc, leaving the existing calendar untouched (Morgen guide, above).
- **Ghost or outlined suggestions on the timeline.** ClickUp's per-task suggestion outlines recommended times on the calendar before the user confirms (https://help.clickup.com/hc/en-us/articles/35975611704087-Schedule-tasks-from-your-Planner, search summary). Gemini's "Suggested times" is the same idea in a single meeting form (https://support.google.com/calendar/answer/16690875).
- **Re-flow on change.** Morgen reflows an in-progress plan around a newly added event (Morgen guide). Reclaim moves blocks silently (https://reclaim.ai/blog/akiflow-vs-reclaim, vendor). Tiimo reshuffles on a voice command (https://tiimoapp.com/product/ai-planning).
- **Accept-one vs accept-all.** Gemini shows up to 4 slots with "More suggestions" (Google help). Morgen is all-or-edit-per-block. Akiflow and Morgen both allow per-block edits before approval.
- **Explain the why.** Google PAIR's Explainability + Trust chapter argues that users need clear mental models of capability and limits to know when to trust output (https://pair.withgoogle.com/chapter/People%20+%20AI%20Guidebook%20-%20Explainability%20+%20Trust.pdf, search summary; exact wording not read). Tiimo's per-task time estimates expose the reasoning in a visible form (vendor page).
- **Undo and reversibility.** Microsoft's HAX guidelines cover efficient dismissal (Guideline 8, "Support efficient dismissal", shown on Copilot in Outlook example pages: https://www.microsoft.com/en-us/haxtoolkit/library/pattern/ , search summary). Guideline 1 is "make clear what the system can do" and Guideline 2 is "make clear how well the system can do what it can do" (same source). The Amershi et al. 2019 guidelines (Microsoft Research PDF: https://research.microsoft.com/%7Ehorvitz/Guidelines_Human_AI_Interaction.pdf) are the underlying research set (18 guidelines, per search summary; not re-read).
- **User control as the trust lever.** Apple's HIG on generative AI says to respect people's agency and keep them in charge of decisions and the overall experience (https://developer.apple.com/design/human-interface-guidelines/generative-ai.md, search summary). PAIR's Feedback + Control chapter states that control increases trust (https://pair.withgoogle.com/chapter/People%20+%20AI%20Guidebook%20-%20Feedback%20+%20Control.pdf, search summary).
- **Conversational proposal with confirm.** Akiflow's "What's my plan for today?" and Clockwise's prompt-then-proposal both use text as the input and a proposal as the output, then an explicit confirm.
- **Gap.** I did not find a Nielsen Norman Group article on AI proposal-and-approve patterns. Do not cite NN/g for this without checking nngroup.com directly.

## Awards summary

| Product or feature | Award | Status |
|---|---|---|
| Tiimo | Apple iPhone App of the Year 2025 | Verified (coverage plus Apple 2025 newsroom URL) |
| Tiimo | Apple Design Award finalist, Inclusivity, 2024 | Verified via TechCrunch coverage |
| Structured | Apple Design Award 2026 finalist, Inclusivity | Verified on Apple's 2026 newsroom page; not a winner |
| Detail (AI video editor, not a planner) | Apple Design Award 2026 finalist, Innovation | Verified on Apple's 2026 newsroom page |
| Wirecutter pick (Sunsama) | Best scheduling tool, 2025 | Vendor-hosted link only; not verified against Wirecutter |
| Others (Morgen, Akiflow, Motion, Reclaim, Clockwise, Gemini, Copilot, Apple Intelligence, Notion, ChatGPT Pulse, Saner, Fyxer) | None found | Not found in search |

## Currency

- Most recent dated source read in full: Apple 2026 Apple Design Awards newsroom, 2026-06-02.
- Most recent dated source referenced: Notion release 2026-07-16 and Sunsama review last updated 2026-07-06 (both as shown in search results; not read in full).
- Fast-moving area: AI features in calendars shipped or changed monthly through 2026. Re-check Morgen, Akiflow, Clockwise status, and Apple iOS 27 Smart Events before design decisions depend on them.

## Caveats

- Vendor sources dominate. Feature-level claims for Tiimo, Morgen, Akiflow, Motion, and Reclaim are self-described unless marked otherwise.
- Clockwise shutdown rests on a competitor's comparison page, not on a Clockwise shutdown notice I read.
- The Tiimo "accept" step is not documented in vendor copy; its flow is a chat-to-tasks model, not a draft-and-approve model, as far as I could verify.
- Desktop vs mobile differences are mostly unverified except for Gemini (mobile apps lack Calendar suggestions) and Notion (desktop first).
- Dola and Superhuman are not covered.
