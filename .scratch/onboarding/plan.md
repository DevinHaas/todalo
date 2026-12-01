# Onboarding — plan

Research: docs/research/onboarding-best-practices.md

## Principles (from the research)
- Short path to the aha moment, defined as the first task completed in Today. Measure 7-day activation, not tour completion.
- Every choice previews live (the app behind the sheet re-themes as you pick).
- Each step is skippable, with a visible progress bar and about a minute in total.
- Ask for the microphone in context: the step is "try Ramble now", not a bare permission ask. Never reward granting it.
- Teach by doing: real starter tasks in the real UI, some of which complete themselves when you perform the action.
- Celebrations are short and non-blocking, with distinct haptics for step, success and error.

## Part 1: Setup sheet (full screen on iPhone, centred sheet on Mac), ~5 steps
0. Welcome: "Let's make todalo yours. About a minute."
1. Your day: when do you usually start and wrap up? Two time chips. They seed the Check-in and Evening review times.
2. Look and feel: mode, accent swatches, and four curated backdrops (colour washes, plus your own photo). The live app re-themes behind the sheet. Saves via personalization.
3. Rituals: Morning check-in, Evening review and Weekly review cards, each with a toggle and time, plus the Today timeline previewing your day. Turning any on asks for notification permission, using the existing logic.
4. Speak your tasks (Ramble): a primer with the purpose stated plainly, then "Try it". The native mic request runs, then a mini Ramble records one or two tasks into the Inbox, rewarded with the tasks appearing. If denied: the Open Settings button. If skipped: fine.
5. Coming from Todoist? This replaces today's separate post-sign-up import dialog.
6. Reveal: "Your todalo is ready", a summary of your choices, a success haptic and a short bloom, then you land in Today.

## Part 2: Getting started (in the real app)
- A "Getting started" project is seeded on finish. A Today card shows its progress, e.g. 2/7.
  - ✓ Set up todalo (pre-checked: endowed progress)
  - Check off this task
  - Add "Call mom tomorrow 6pm" (natural-language dates)
  - Peek at Upcoming
  - Slide + to the left to meet your Coach (phone) / open the Coach (Mac)
  - Do your first Morning check-in
  - Explore Browse (phone) / the sidebar (Mac)
- Action tasks auto-complete when you do the action, with a small celebration. The card disappears once all are done or it is dismissed.

## Platform / plumbing
- Mic fix (Mac + iOS):
  - `on_permission_request` grants Microphone at the WebKit level. This removes WebKit's extra per-launch prompt, so only the OS prompt remains.
  - A native `microphone_access` command (AVCaptureDevice status and request) feeds onboarding and Ramble.
- State: migration 0052 adds `user_settings.onboarded_at`, backfilled for existing users so only new accounts see the flow. `POST /api/v1/onboarding` marks it done and seeds starter tasks idempotently. Settings › General gets "Replay onboarding".
- Tests: step logic, seed idempotency, auto-complete matcher.

## As built (2026-11-24)
- The user chose a Today card only: no "Getting started" project and no seeded tasks. Its progress lives in localStorage (`todalo.getting-started`).
- There is no migration. Setup reuses the post-sign-up `importPromptSeenAt` flag, so it shows for new accounts under a day old, and the Todoist step replaces the old import dialog.
- Steps: welcome, look, rituals, ramble, import, ready. "Your day" was folded into the ritual times.
- Replay: Settings › General › Onboarding › Replay.
- Microphone: `on_permission_request` allows WebKit's request, and the native `microphone_access` command (AVCaptureDevice) does the rest. AVFoundation was added to the iOS Xcode project.
