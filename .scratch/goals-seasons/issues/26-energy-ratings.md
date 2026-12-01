# 26: Energy ratings

**What to build:** A user rates an occurrence of a task (scheduled or not) or calendar event as Energizing or Draining with one key or tap. Recent ratings count more; the Coach uses them for patterns and planning.

**Blocked by:** 07, 24

**Status:** resolved

- [x] Rate per occurrence for tasks (including scheduled ones on the schedule) and calendar events
- [x] Optional, one key or tap
- [x] Recency-weighted aggregation
- [x] Feeds patterns and Coach drafts
- [x] Behaviour covered by tests at the API seam (route factory with in-memory fakes), following the existing route tests
- [x] Any new user action has a keyboard command in the shortcut registry

Spec: ../spec.md. Vocabulary: CONTEXT.md.

## Notes (built 2026-11-19)

- **Occurrence:** a task's due date, or its completion when it has none; a calendar event's start. The server picks it, so a rating lands on the occurrence the user sees. Only a started occurrence (or a done task) can be rated; otherwise 409. A recurring task is rated before completing it (afterwards the next, future occurrence shows).
- **Where:** the task sheet's Energy field; the right-click menu (Energy submenu on tasks, an Energy menu on calendar events); `b then e` / `b then d` on a focused task. Choosing the current rating again clears it.
- **Storage:** `energy_ratings` (migration 0048), cascading with its task or calendar event (a disconnected calendar removes its ratings).
- **Coach:** `energyProfile` (packages/server/src/energy.ts) leans per work title, project and part of day, weights halving every 30 days, last 120 days. `withEnergy` adds it to day/week drafts, chat and the planning session's draft; pattern learning gets it as `energy` in its facts.
- Browser-checked against the `app-store-screenshots` test branch (sheet, menu, keys). Calendar-event rating is covered by route tests only: the test user has no synced events there.
