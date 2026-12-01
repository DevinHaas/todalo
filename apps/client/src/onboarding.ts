// Onboarding (.scratch/onboarding/plan.md): a short setup flow for new accounts, then
// a "Getting started" checklist on Today that ticks itself off as the user does each
// thing for real (adds a task, opens Upcoming, meets the Coach...).
//
// ponytail: the checklist lives in this device's storage (one account at a time), so
// it appears on the device where setup ran. Server state when it should follow the user.

export const SETUP_STEPS = ["welcome", "source", "previous", "goals", "look", "rituals", "ramble", "widget", "import", "ready"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** The survey (sent to analytics, never shown back): where they heard of todalo, what they used, what they want. */
export interface SetupAnswers { source: string | null; previous: string | null; goals: string[] }
export const noAnswers: SetupAnswers = { source: null, previous: null, goals: [] };

/** Where setup runs: the widget step only where todalo has widgets (iOS). */
export interface SetupPlatform { widgets: boolean }
const noWidgets: SetupPlatform = { widgets: false };

/** The steps this user walks: the Todoist import only for people coming from Todoist. */
export const setupSteps = (answers: SetupAnswers, platform: SetupPlatform = noWidgets): SetupStep[] =>
  SETUP_STEPS.filter(step => (step !== "import" || answers.previous === "todoist") && (step !== "widget" || platform.widgets));

/** How far along (0..1) over the steps between welcome and ready. */
export function setupProgress(step: SetupStep, answers: SetupAnswers = noAnswers, platform: SetupPlatform = noWidgets): number {
  if (step === "ready") return 1;
  const counted = setupSteps(answers, platform).slice(1, -1);
  const index = counted.indexOf(step);
  return index < 0 ? 0 : index / counted.length;
}

export function nextStep(step: SetupStep, answers: SetupAnswers = noAnswers, platform: SetupPlatform = noWidgets): SetupStep {
  const steps = setupSteps(answers, platform);
  return steps[Math.min(steps.indexOf(step) + 1, steps.length - 1)]!;
}
export function previousStep(step: SetupStep, answers: SetupAnswers = noAnswers, platform: SetupPlatform = noWidgets): SetupStep {
  const steps = setupSteps(answers, platform);
  return steps[Math.max(steps.indexOf(step) - 1, 0)]!;
}

export const CHECKLIST = ["setup", "add", "complete", "upcoming", "ramble", "coach", "checkIn"] as const;
export type ChecklistItem = (typeof CHECKLIST)[number];

export interface Checklist { userId: string; done: ChecklistItem[]; dismissed: boolean }


/** A new checklist: "Set up todalo" starts ticked, so the first step is already behind you. */
export const startChecklist = (userId: string): Checklist => ({ userId, done: ["setup"], dismissed: false });

/** Ticks `item` (once); a dismissed or finished checklist doesn't change. */
export function tick(list: Checklist, item: ChecklistItem): Checklist {
  if (list.dismissed || list.done.includes(item)) return list;
  return { ...list, done: CHECKLIST.filter(each => each === item || list.done.includes(each)) };
}

export const finished = (list: Checklist) => CHECKLIST.every(item => list.done.includes(item));

/** The step the card shows: the first one still open (null once all are done). */
export const currentStep = (list: Checklist): ChecklistItem | null => CHECKLIST.find(item => !list.done.includes(item)) ?? null;

/**
 * The step to celebrate: the last one done since the card last showed (`seen`), so a step
 * ticked on another screen still gets its moment when Today comes back.
 */
export const freshlyDone = (seen: readonly ChecklistItem[], done: readonly ChecklistItem[]): ChecklistItem | null =>
  [...CHECKLIST].reverse().find(item => done.includes(item) && !seen.includes(item)) ?? null;

/** The Today card: this account's checklist, until it is dismissed. */
export const visibleChecklist = (list: Checklist | null, userId: string) => list && list.userId === userId && !list.dismissed ? list : null;

// --- this device's checklist ----------------------------------------------------------

const KEY = "todalo.getting-started";
const CHANGED = "todalo:getting-started";
const OPEN_SETUP = "todalo:onboarding";

export function readChecklist(store: Pick<Storage, "getItem"> = localStorage): Checklist | null {
  try {
    const value = JSON.parse(store.getItem(KEY) ?? "null") as Checklist | null;
    return value && typeof value.userId === "string" && Array.isArray(value.done) ? value : null;
  } catch { return null; }
}

let cached: { raw: string | null; list: Checklist | null } | null = null;
/** For useSyncExternalStore: the same object until storage changes. */
export function checklistSnapshot() {
  const raw = localStorage.getItem(KEY);
  if (cached?.raw !== raw) cached = { raw, list: readChecklist() };
  return cached.list;
}

export function subscribeChecklist(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => { window.removeEventListener(CHANGED, onChange); window.removeEventListener("storage", onChange); };
}

export function saveChecklist(list: Checklist | null) {
  if (list) localStorage.setItem(KEY, JSON.stringify(list)); else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(CHANGED));
}

const SEEN = "todalo.getting-started.seen";
/** The steps the Today card has already celebrated (null: never shown on this device). */
export function readSeen(): ChecklistItem[] | null {
  try { const value = JSON.parse(localStorage.getItem(SEEN) ?? "null"); return Array.isArray(value) ? value : null; } catch { return null; }
}
export function saveSeen(done: readonly ChecklistItem[]) { try { localStorage.setItem(SEEN, JSON.stringify(done)); } catch { /* not persisted */ } }

/** Called where each thing happens (task writes, Upcoming, Coach, Ramble, Check-in); a no-op without a checklist. */
export function markStep(item: ChecklistItem) {
  if (typeof localStorage === "undefined") return;
  const list = readChecklist();
  if (!list) return;
  const next = tick(list, item);
  if (next !== list) saveChecklist(next);
}

/** Settings › General › "Replay onboarding". */
export const openSetup = () => window.dispatchEvent(new Event(OPEN_SETUP));
export function onOpenSetup(listener: () => void) {
  window.addEventListener(OPEN_SETUP, listener);
  return () => window.removeEventListener(OPEN_SETUP, listener);
}
