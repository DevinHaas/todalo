# 27: Accountability notifications

**What to build:** Habito notifies the user when a goal drops to Adjust or Off track, a scheduled primary-goal task's time passes without it being completed, or a Check-in is missed — at most two a day, outside quiet hours, each trigger toggleable — via native notifications on Mac and iPhone and browser notifications on web. Today and the week view show a banner when no primary-goal time is planned.

**Blocked by:** 15, 11

**Status:** resolved

- [x] Three triggers, each toggleable
- [x] Daily cap of two and quiet hours
- [x] Native notifications on Mac and iPhone, browser notifications on web
- [x] Banner in Today and week view when no primary-goal time is planned
- [x] Behaviour covered by tests at the API seam (route factory with in-memory fakes), following the existing route tests
- [x] Any new user action has a keyboard command in the shortcut registry

Spec: ../spec.md. Vocabulary: CONTEXT.md.

## Notes (built 2026-11-19)

- **Triggers** (packages/server/src/nudges.ts): a season goal whose band is worse than at the end of last season week and now Adjust or Off track (once per goal, week and band; primary goals first); a primary-goal task scheduled today whose end passed undone (ritual items excluded); today's Check-in neither done nor skipped two hours after its time.
- **Delivery:** `POST /api/v1/nudges?timeZone=` evaluates toggles, quiet hours and the cap of two a day, records what it hands out in `nudge_log` (unique per user and key) and returns it; the client asks on start and every 5 minutes (RitualHost) and shows them with the ritual notifications' code (tauri-plugin-notification on Mac and iPhone, the Notification API on web). A device without notification permission claims none. Clicking opens the goal, the task or the Check-in.
- **Limit:** works while todalo is open, like the ritual notifications. Nothing arrives while it is closed; that needs push (APNs for Mac/iPhone, Web Push for the browser).
- **Settings:** Settings › Rituals › Accountability (three switches, quiet hours, default 22:00–07:00, all on). Stored on `ritual_settings` (migration 0049); `nudges` is optional in the settings input so app builds from before this ticket keep working.
- **Banner:** Today (today) and Upcoming (next 7 days) while the current season runs and no primary-goal task has a time of day in that range; hidden with Goals.
- **Keyboard:** no new action needs one: the settings are form controls (like the ritual switches) and the banner has no button.
- Browser-checked against the `app-store-screenshots` test branch (two nudges claimed and shown, none again after reload, banner in Today and Upcoming, a switch saved). Not checked on a Mac or iPhone build.
