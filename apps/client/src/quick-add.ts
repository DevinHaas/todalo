// Smart quick add for the shared composer (ticket 12). Parsing, highlighting
// and last-touch-wins field sync are the legacy modules in @todalo/ramble
// (apps/web uses the same ones); this file only adapts their Date values to the
// client's ISO DTOs and native date/time inputs.
import { parseQuickAddOrPlain, type ParseQuickAddResult } from "@todalo/ramble/quick-add";
import { initialSyncState, syncQuickAddFields, type QuickAddSyncState } from "@todalo/ramble/quick-add-sync";
import type { Recurrence } from "@todalo/ramble/recurrence";
import { dateInputValue, localInstant, timeInputValue, type NewTask, type Placement, type RecurrenceDto, type TaskDto } from "./tasks";

/**
 * Phrases kept as text, lower-cased, with how many of their occurrences (from the
 * start of the title) stay plain: Infinity for a click-to-reject (the whole draft,
 * as legacy), the saved count for an edited task's own phrases. So an edited
 * "Meeting today" keeps its "today", while a second "today" typed into it is new.
 */
export type RejectedPhrases = ReadonlyMap<string, number>;

/** `typing`: a live parse, which holds back a phrase still being typed at the end ("tod", "at 3"). */
export function parseTitle(title: string, enabled: boolean, rejected: RejectedPhrases, now?: Date, baseTime?: { start: string; end: string | null }, typing = false): ParseQuickAddResult {
  const seen = new Map<string, number>();
  return parseQuickAddOrPlain(title, enabled, now, { baseTime, typing, isRejected: (match) => {
    // Called once per match, in title order.
    const key = match.text.toLowerCase(), index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    return index < (rejected.get(key) ?? 0);
  } });
}

/** An edited task's own phrases, kept as text (RejectedPhrases). */
export function savedPhrases(title: string, enabled: boolean): RejectedPhrases {
  const counts = new Map<string, number>();
  for (const { text } of parseTitle(title, enabled, new Map()).matches) counts.set(text.toLowerCase(), (counts.get(text.toLowerCase()) ?? 0) + 1);
  return counts;
}

/** Click-to-reject: every occurrence of the phrase stays text for the rest of the draft. */
export const rejectPhrase = (rejected: RejectedPhrases, text: string): RejectedPhrases => new Map(rejected).set(text.toLowerCase(), Infinity);

/** The quick add's sync state seeded from a task's (or slot's) due date and end. */
export function seedState(dueDate: string | null, dueDateEnd: string | null, recurrence?: RecurrenceDto | null): QuickAddSyncState {
  const start = dueDate ? new Date(dueDate) : undefined;
  const date = start && new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const state = syncQuickAddFields(initialSyncState, { type: "seed", date, time: timeInputValue(dueDate), endTime: dueDate ? timeInputValue(dueDateEnd, false) : "" });
  return recurrence ? syncQuickAddFields(state, { type: "manualRecurrence", recurrence: fromRecurrenceDto(recurrence), matchText: null }) : state;
}

/**
 * Saving an edited title outside the composer (the task sheet): new phrases apply
 * to the task and leave the title exactly as quick add's, from the task's current
 * schedule; null when the title has none.
 */
export function titlePhrases(title: string, enabled: boolean, rejected: RejectedPhrases, task: Pick<TaskDto, "dueDate" | "dueDateEnd" | "recurrence">, now = new Date()) {
  const start = timeInputValue(task.dueDate);
  const base = task.dueDate && start ? { start, end: timeInputValue(task.dueDateEnd, false) || null } : undefined;
  const parsed = parseTitle(title, enabled, rejected, now, base);
  return parsed.matches.length ? quickAddTask(title, seedState(task.dueDate, task.dueDateEnd, task.recurrence), parsed, now) : null;
}

const startOfDay = (now: Date) => { const day = new Date(now); day.setHours(0, 0, 0, 0); return day; };

/** The schedule shown in the composer: a time with no date means today (legacy). */
export function scheduleOf(state: QuickAddSyncState, now = new Date()) {
  return {
    date: state.date.value ?? (state.time.value ? startOfDay(now) : undefined),
    start: state.time.value, end: state.endTime.value, recurrence: state.recurrence.value,
  };
}

/**
 * The fields to create, exactly as the legacy TaskComposer submitted them: the
 * latest title is flushed through the sync rules first (so a manual choice for
 * an unchanged phrase is kept), the matched phrases are stripped from the
 * title, and the time is combined with the date in the viewer's zone.
 */
export function quickAddTask(title: string, state: QuickAddSyncState, parsed: ParseQuickAddResult, now = new Date()) {
  const { date, start, end, recurrence } = scheduleOf(syncQuickAddFields(state, { type: "parse", parsed }), now);
  const day = date && dateInputValue(date.toISOString());
  return {
    title: parsed.strippedTitle || title.trim(),
    dueDate: day ? localInstant(day, start) : null,
    dueDateEnd: day && start && end ? localInstant(day, end) : null,
    recurrence: recurrence ? toRecurrenceDto(recurrence) : null,
  };
}

/** The legacy composer's Additional actions as the draft holds them (deadline is a date input value). */
export interface ComposerMetadata { priority: number; deadline: string; labelIds: string[] }
/** Where a composer was opened: its project view section and, for inserts, the position. */
export interface ComposerOrigin { projectId: string | null; sectionId: string | null; placement?: Placement }

/**
 * The create fields beyond the schedule. Defaults are omitted (as the legacy
 * composer's createTask did), and the section and position only apply in the
 * project the composer was opened in — the picker moving the task elsewhere drops them.
 */
export function composerFields(metadata: ComposerMetadata, projectId: string | null, origin: ComposerOrigin,
  /** A section picked with `#` (default: the origin's, in its project). */
  sectionId = projectId === origin.projectId ? origin.sectionId : null): Partial<NewTask> {
  const home = projectId === origin.projectId && sectionId === origin.sectionId;
  return {
    ...(projectId && { projectId }),
    ...(sectionId && { sectionId }),
    ...(metadata.priority !== 4 && { priority: metadata.priority }),
    ...(metadata.deadline && { deadline: localInstant(metadata.deadline) }),
    ...(metadata.labelIds.length > 0 && { labelIds: metadata.labelIds }),
    ...(home && origin.placement && { placement: origin.placement }),
  };
}

export const toRecurrenceDto = ({ n, unit, basedOn, until }: Recurrence): RecurrenceDto =>
  ({ n, unit, basedOn, until: until ? until.toISOString() : null });
export const fromRecurrenceDto = ({ n, unit, basedOn, until }: RecurrenceDto): Recurrence =>
  ({ n, unit, basedOn, until: until ? new Date(until) : null });

/** `<input type="date">` value ↔ local-midnight Date. */
export const dateValue = (date: Date | undefined) => date ? dateInputValue(date.toISOString()) : "";
export const fromDateValue = (value: string) => value ? new Date(localInstant(value)) : undefined;

const month = new Intl.DateTimeFormat("en-US", { month: "short" });
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** Legacy composer date pill: "No Date", "Today", "Tomorrow" or "16 Oct". */
export function dueDateLabel(date: Date | undefined, now = new Date()) {
  if (!date) return "No Date";
  const today = startOfDay(now);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  if (sameDay(date, today)) return "Today";
  if (sameDay(date, tomorrow)) return "Tomorrow";
  return `${date.getDate()} ${month.format(date)}`;
}

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short" });
const addDays = (date: Date, days: number) => { const next = new Date(date); next.setDate(date.getDate() + days); return next; };
// ponytail: same simple heuristics as the legacy picker (quickDateOptions), not a date engine.
export function quickDateOptions(now = new Date()) {
  const today = startOfDay(now);
  const saturday = addDays(today, ((6 - today.getDay() + 7) % 7) || 7);
  const monday = addDays(today, 7 - ((today.getDay() + 6) % 7));
  return [
    { label: "Tomorrow", day: weekday.format(addDays(today, 1)), date: addDays(today, 1) },
    { label: "Later this week", day: weekday.format(addDays(today, 2)), date: addDays(today, 2) },
    { label: "This weekend", day: weekday.format(saturday), date: saturday },
    { label: "Next week", day: `${monday.getDate()} ${month.format(monday)}`, date: monday },
  ];
}

/** The date popovers' list: Today first, then the legacy quick dates. */
export function quickDates(now = new Date()) {
  const today = startOfDay(now);
  return [{ label: "Today", day: weekday.format(today), date: today }, ...quickDateOptions(now)];
}

const ordinal = (n: number) => {
  const suffixes = ["th", "st", "nd", "rd"]; const v = n % 100;
  return `${n}${suffixes[(v - 20) % 10] ?? suffixes[v] ?? suffixes[0]}`;
};
/** Legacy picker presets, anchored to the picked date (or today). */
export function repeatPresetsFor(anchor: Date): { label: string; recurrence: Recurrence }[] {
  return [
    { label: "Every day", recurrence: { n: 1, unit: "day", basedOn: "scheduled" } },
    { label: `Every week on ${new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(anchor)}`, recurrence: { n: 1, unit: "week", basedOn: "scheduled" } },
    { label: `Every month on the ${ordinal(anchor.getDate())}`, recurrence: { n: 1, unit: "month", basedOn: "scheduled" } },
  ];
}

/** The `@label` being typed at the caret: `@` at the start or after a space, then no spaces. */
export function labelMention(title: string, caret: number, sigil: "@" | "#" = "@"): { start: number; query: string } | null {
  const match = new RegExp(`(?:^|\\s)${sigil}([^\\s${sigil}]*)$`).exec(title.slice(0, caret));
  return match ? { start: caret - match[1]!.length - 1, query: match[1]! } : null;
}

/** The title once the `#query` being typed is taken out (a picked project shows on its chip instead), and the caret there. */
export function withoutMention(title: string, mention: { start: number }, caret: number) {
  const before = title.slice(0, mention.start), after = title.slice(caret);
  return { title: before + (!before || before.endsWith(" ") ? after.replace(/^\s+/, "") : after), caret: before.length };
}

/** The title once the mention being typed becomes the picked label's `@name `, and the caret after it. */
export function withMention(title: string, mention: { start: number }, caret: number, name: string) {
  const before = `${title.slice(0, mention.start)}@${name} `;
  return { title: before + title.slice(caret).replace(/^\s+/, ""), caret: before.length };
}

/*
 * A title field shows the task's labels as `@name` tokens (as Todoist): typed or picked there,
 * kept while editing, and taken out of the title that is saved. The label ids stay the truth.
 */
type NamedLabel = { id: string; name: string };
export interface LabelToken { start: number; end: number; id: string }

/** Each `@name` of a known label: at the start or after a space, and ending at a space or the end. */
export function labelTokens(title: string, labels: readonly NamedLabel[]): LabelToken[] {
  // ponytail: assumes lower-casing keeps string length (true outside a few letters such as İ).
  const lower = title.toLowerCase();
  const longestFirst = [...labels].sort((a, b) => b.name.length - a.name.length);
  const tokens: LabelToken[] = [];
  for (let at = lower.indexOf("@"); at !== -1; at = lower.indexOf("@", at + 1)) {
    if (at > 0 && !/\s/.test(title[at - 1]!)) continue;
    const label = longestFirst.find(({ name }) => name && lower.startsWith(name.toLowerCase(), at + 1) && /^(\s|$)/.test(title.slice(at + 1 + name.length)));
    if (label) tokens.push({ start: at, end: at + 1 + label.name.length, id: label.id });
  }
  return tokens;
}

/** The title without its label tokens (each with one space beside it), except those of `keep`. */
export function stripLabels(title: string, labels: readonly NamedLabel[], keep: readonly string[] = []) {
  // By name, so two labels of one name behave as one token.
  const kept = new Set(labels.filter(label => keep.includes(label.id)).map(label => label.name.toLowerCase()));
  let out = "", cursor = 0;
  for (const token of labelTokens(title, labels)) {
    if (kept.has(title.slice(token.start + 1, token.end).toLowerCase())) continue;
    out += title.slice(cursor, token.start); cursor = token.end;
    if (/\s$/.test(out)) out = out.slice(0, -1); else if (cursor < title.length) cursor += 1;
  }
  return out + title.slice(cursor);
}

/** The title with a token for exactly the labels of `ids`: others' tokens removed, missing ones added at the end. */
export function syncLabels(title: string, labels: readonly NamedLabel[], ids: readonly string[]) {
  const kept = stripLabels(title, labels, ids);
  const present = new Set(labelTokens(kept, labels).map(token => kept.slice(token.start + 1, token.end).toLowerCase()));
  const missing: string[] = [];
  for (const { id, name } of labels) if (name && ids.includes(id) && !present.has(name.toLowerCase())) { present.add(name.toLowerCase()); missing.push(`@${name}`); }
  return missing.length ? [kept.trimEnd(), ...missing].filter(Boolean).join(" ") : kept;
}

/** The label ids after the title was edited: a token typed adds its label, a token removed or broken drops it. Same array when unchanged. */
export function retoken(before: string, after: string, labels: readonly NamedLabel[], ids: string[]) {
  const was = new Set(labelTokens(before, labels).map(token => token.id));
  const now = new Set(labelTokens(after, labels).map(token => token.id));
  const next = [...ids.filter(id => !was.has(id) || now.has(id)), ...[...now].filter(id => !ids.includes(id))];
  return next.length === ids.length && next.every((id, index) => id === ids[index]) ? ids : next;
}

/** How close (px) a dragged card must come to a guide to snap onto it. */
export const SNAP_PX = 12;
type Point = { x: number; y: number };
/** Where a card sits at its default spot (offset 0). */
export type Box = { left: number; top: number; width: number; height: number };
type Viewport = { width: number; height: number };

/** Keeps a card moved `offset` px from its default spot fully on screen; too big to fit, its top-left stays visible. */
export function fitOnScreen(offset: Point, home: Box, viewport: Viewport): Point {
  const fit = (value: number, start: number, size: number, room: number) => Math.max(-start, Math.min(value, room - start - size));
  return { x: fit(offset.x, home.left, home.width, viewport.width), y: fit(offset.y, home.top, home.height, viewport.height) };
}

/**
 * Snaps a ⌘-dragged card's offset (px from its default spot) onto its guides, Raycast-style:
 * horizontally centred in the viewport (`vertical`: the two edge guides) and back at its default top
 * (`horizontal`). Within SNAP_PX it lands exactly on the guide; it always stays on screen.
 */
export function snapToGuides(offset: Point, home: Box, viewport: Viewport) {
  const fitted = fitOnScreen(offset, home, viewport);
  const centred = viewport.width / 2 - home.left - home.width / 2;
  const vertical = Math.abs(fitted.x - centred) <= SNAP_PX, horizontal = Math.abs(fitted.y) <= SNAP_PX;
  return { x: vertical ? centred : fitted.x, y: horizontal ? 0 : fitted.y, vertical, horizontal };
}
