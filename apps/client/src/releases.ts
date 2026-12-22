import { version } from "../package.json";
import appStore from "../src-tauri/tauri.appstore.conf.json";

/**
 * Release notes shown in What's new and the Changelog (docs/releasing.md), one entry per App Store
 * build. Newest first; releases.test.ts (bun run release:check, which every App Store build runs)
 * fails when the first entry's build is not tauri.appstore.conf.json's bundleVersion, so a build
 * can't ship without its notes.
 */
export interface Release { build: number; date: string; title?: string; highlights: string[]; changes?: string[] }

export const releases: Release[] = [
  {
    build: 48,
    date: "2026-12-22",
    title: "Sub-tasks stay together",
    highlights: [
      "Today shows all of a task's open sub-tasks when one of them is due today. Before, those without a date were missing.",
      "Upcoming shows sub-tasks without a date under their task when another sub-task is on the same day.",
    ],
    changes: [
      "Completing a sub-task in Today or Upcoming keeps the task's other sub-tasks in view.",
    ],
  },
  {
    build: 47,
    date: "2026-12-22",
    title: "Move tasks from the keyboard",
    highlights: [
      "Mac and web: press Shift+Space on a task to pick it up, move it with the arrow keys, and press Space to drop it. Escape puts it back.",
      "Mac and web: the right arrow makes the task a sub-task and the left arrow takes it out again, up to two levels deep.",
      "Mac and web: press F6 while you hold a task to drop it on a project, the Inbox or Today in the sidebar.",
      "Mac and web: press V on a task to pick its project or section from a searchable menu.",
    ],
    changes: [
      "Mac and web: select tasks with Shift+click or X. The checkboxes are gone, and Escape clears the selection.",
      "Mac and web: the bar for selected tasks sits in the middle of the list, between the sidebars.",
    ],
  },
  {
    build: 46,
    date: "2026-12-21",
    title: "Quicker projects",
    highlights: [
      "Projects you add, rename or delete change in the sidebar right away.",
      "Long projects and a long Inbox open faster.",
      "Repeating tasks move to their next date in the time zone you're in when you complete them.",
    ],
  },
  {
    build: 45,
    date: "2026-12-21",
    title: "Clearer voice setup",
    highlights: [
      "When Ramble has no voice key yet, it offers Set up so you can add your ElevenLabs key right there.",
      "The ElevenLabs card shows which permissions your key has, and Get a key opens ElevenLabs' API keys page.",
      "Pick Sprout's voice from a dropdown in Settings › Coach, with a free preview of each voice.",
      "Ramble hears you with ElevenLabs' newest speech model.",
    ],
    changes: [
      "When Ramble stops, the message says what to fix, such as a key without Speech to Text or used-up credits.",
      "Mac: sidebar icons animate only when the pointer rests on them, and more slowly.",
      "Pro yearly is now 48 a year (Save 20%).",
      "Founding member now means one of the first 100 people to buy Lifetime.",
    ],
  },
  {
    build: 44,
    date: "2026-12-21",
    title: "A new sign-in screen",
    highlights: [
      "Sign in and sign up on a new screen, with Google first and the bonsai on top.",
      "Google Calendar events show when they start and end.",
      "iPhone: tapping your streak opens your Profile in a drawer from the bottom.",
      "Drawers and sheets slide up quickly and settle softly.",
    ],
    changes: [
      "iPhone: the Sidebar section in Settings › Personalization is now called Navigation.",
      "What's new now opens after every new build, and Settings shows the build number next to the version.",
      "Drawers no longer jump when they open on iPhone.",
    ],
  },
  {
    build: 43,
    date: "2026-12-17",
    title: "One bar for everything",
    highlights: [
      "Cmd+K now finds tasks, projects, sections and every command in one bar. The sidebar's Search opens the same bar.",
      "Task results show where each task lives, and finished tasks are crossed out.",
      "A task you open from search or a link opens over the page you're on.",
      "Ticking the Check-in or Evening review task marks that ritual done.",
    ],
  },
  {
    build: 42,
    date: "2026-12-17",
    title: "Pick a project with #",
    highlights: [
      "Type # in a task's name to pick a project or one of its sections. Type a new name to create the project on the spot.",
      "Pressing Escape with unsaved changes asks before throwing them away.",
      "The Check-in plans in the view you're in instead of switching to the calendar.",
    ],
  },
  {
    build: 41,
    date: "2026-12-16",
    highlights: [
      "iPhone: every Add task row opens the add drawer, and on Today it starts with today's date.",
      "iPhone: Upcoming keeps each day's heading pinned while you scroll, with a + to add to that day.",
      "The + menu in the add form adds a description or labels.",
    ],
  },
  {
    build: 40,
    date: "2026-12-16",
    highlights: ["Mac: the sidebar icons play a short animation when you point at them."],
  },
  {
    build: 39,
    date: "2026-12-16",
    title: "Labels with @",
    highlights: [
      "Type @ in a task's name to add a label. Type a new name to create the label on the spot.",
      "Recognised dates and times are easier to read in the task name.",
      "Task rows show edit and more buttons when you point at them.",
    ],
  },
  {
    build: 38,
    date: "2026-12-16",
    highlights: [
      "The Inbox shows tasks without a project or date, and can have sections.",
      "Now, Next and Later are gone: tasks without a date sit in one No date group.",
      "Pro, trial and Lifetime include the Coach without connecting your own AI provider.",
      "Mac: the window and the task sheet behave better when you resize.",
    ],
  },
  {
    build: 2,
    date: "2026-11-09",
    title: "The first todalo",
    highlights: [
      "Tasks and projects, with sections, labels, filters and sub-tasks.",
      "A calendar that shows your Google Calendar next to your tasks.",
      "Ramble: say what's on your mind and get tasks back.",
      "Goals and seasons to steer what you work on.",
      "The AI Coach drafts your day and week, right from the Coach bar.",
      "Rituals for a daily check-in and weekly and season reviews.",
      "Now, Next and Later for tasks without a time.",
    ],
  },
];

/** Experimental features listed under Latest experiments. No flags: they are simply on. */
export const experiments: { title: string; description: string }[] = [
  { title: "AI Coach", description: "Drafts for your day and week, the Coach bar for quick questions, and documents you can attach for context." },
];

export const appVersion: string = version;
/** The App Store build (CFBundleVersion); the web shows the build it was built with. */
export const appBuild: number = Number(appStore.bundle.macOS.bundleVersion);

/**
 * What's new opens once after an update; a first-ever run (nothing seen yet) stays quiet.
 * `lastSeen` is the stored build; one stored before builds were kept ("0.1.0") reads as 0, so it opens once.
 */
export const showWhatsNew = (current: number, lastSeen: string | null) => lastSeen !== null && current > (Number.parseInt(lastSeen, 10) || 0);

export const lastSeenKey = (userId: string) => `todalo-last-seen-version:${userId}`;
