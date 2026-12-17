import { describe, expect, it } from "vitest";
import { initialSyncState, syncQuickAddFields } from "@todalo/ramble/quick-add-sync";
import { composerFields, dueDateLabel, fromDateValue, labelMention, labelTokens, parseTitle, quickAddTask, quickDateOptions, retoken, stripLabels, syncLabels, withMention, withoutMention, quickDates, fitOnScreen, rejectPhrase, repeatPresetsFor, savedPhrases, snapToGuides, titlePhrases,
  type RejectedPhrases } from "./quick-add";

const now = new Date(2026, 9, 15, 10); // Thursday 15 Oct 2026
const local = (day: number, hours = 0, minutes = 0) => new Date(2026, 9, day, hours, minutes).toISOString();
const none: RejectedPhrases = new Map();
const submit = (title: string, state = initialSyncState, rejected = none, enabled = true) =>
  quickAddTask(title, state, parseTitle(title, enabled, rejected, now), now);

describe("smart quick add", () => {
  it("strips detected date, time range and repeat from the title like the legacy composer", () => {
    expect(submit("Call mom tomorrow at 4pm")).toEqual({ title: "Call mom", dueDate: local(16, 16), dueDateEnd: null, recurrence: null });
    expect(submit("Standup every week 9am for 30min")).toMatchObject({
      title: "Standup", dueDate: local(15, 9), dueDateEnd: local(15, 9, 30), recurrence: { n: 1, unit: "week", basedOn: "scheduled", until: null },
    });
  });

  it("keeps the title as typed when date recognition is off or a phrase was rejected", () => {
    expect(submit("Call mom tomorrow", initialSyncState, none, false)).toEqual({ title: "Call mom tomorrow", dueDate: null, dueDateEnd: null, recurrence: null });
    expect(submit("Read Next week's notes tomorrow", initialSyncState, new Map([["next week", Infinity]]))).toMatchObject({ dueDate: local(16) });
    expect(parseTitle("Call mom tomorrow", true, new Map([["tomorrow", Infinity]]), now).matches).toEqual([]);
  });

  it("keeps a manual date for an unchanged phrase and the composer's seed date without one", () => {
    const parsed = parseTitle("Pay rent tomorrow", true, none, now);
    const synced = syncQuickAddFields(initialSyncState, { type: "parse", parsed });
    const manual = syncQuickAddFields(synced, { type: "manualDate", date: fromDateValue("2026-10-20"), matchText: "tomorrow" });
    expect(quickAddTask("Pay rent tomorrow", manual, parsed, now)).toMatchObject({ title: "Pay rent", dueDate: local(20) });
    const seeded = syncQuickAddFields(initialSyncState, { type: "seed", date: new Date(2026, 9, 15), time: "" });
    expect(submit("Water plants", seeded)).toMatchObject({ dueDate: local(15) });
    // A time with no date means today.
    const timed = syncQuickAddFields(initialSyncState, { type: "manualTime", time: "08:15", matchText: null });
    expect(submit("Water plants", timed)).toMatchObject({ dueDate: local(15, 8, 15) });
  });

  it("labels and offers the legacy picker dates", () => {
    expect([dueDateLabel(undefined, now), dueDateLabel(new Date(2026, 9, 15, 9), now), dueDateLabel(new Date(2026, 9, 16), now), dueDateLabel(new Date(2026, 9, 31), now)])
      .toEqual(["No Date", "Today", "Tomorrow", "31 Oct"]);
    expect(quickDateOptions(now).map(({ label, day, date }) => [label, day, date.getDate()])).toEqual([
      ["Tomorrow", "Fri", 16], ["Later this week", "Sat", 17], ["This weekend", "Sat", 17], ["Next week", "19 Oct", 19],
    ]);
    expect(quickDateOptions(new Date(2026, 9, 17)).find(option => option.label === "This weekend")?.date.getDate()).toBe(24);
    expect(repeatPresetsFor(new Date(2026, 9, 22)).map(preset => preset.label)).toEqual(["Every day", "Every week on Thursday", "Every month on the 22nd"]);
  });
});

describe("composer metadata and destination", () => {
  const blank = { priority: 4, deadline: "", labelIds: [] };
  it("omits the legacy defaults (Inbox, priority 4, no deadline or labels)", () => {
    expect(composerFields(blank, null, { projectId: null, sectionId: null })).toEqual({});
  });
  it("sends the Additional actions and the composer's project, section and placement", () => {
    expect(composerFields({ priority: 1, deadline: "2026-10-20", labelIds: ["design"] }, "work", { projectId: "work", sectionId: "doing", placement: { edge: "below", anchorId: "a" } })).toEqual({
      projectId: "work", sectionId: "doing", priority: 1, deadline: new Date(2026, 9, 20).toISOString(), labelIds: ["design"], placement: { edge: "below", anchorId: "a" },
    });
  });
  it("drops the section and position when the project picker moves the task elsewhere", () => {
    expect(composerFields(blank, "errands", { projectId: "work", sectionId: "doing", placement: { edge: "top" } })).toEqual({ projectId: "errands" });
    expect(composerFields(blank, null, { projectId: "work", sectionId: "doing", placement: { edge: "bottom" } })).toEqual({});
  });
  it("sends a section picked with #, and keeps the position only in the composer's own section", () => {
    expect(composerFields(blank, "errands", { projectId: "work", sectionId: "doing", placement: { edge: "top" } }, "shops")).toEqual({ projectId: "errands", sectionId: "shops" });
    expect(composerFields(blank, "work", { projectId: "work", sectionId: "doing", placement: { edge: "top" } }, "later")).toEqual({ projectId: "work", sectionId: "later" });
  });
});

describe("date popover quick dates", () => {
  it("lists Today first, then the legacy quick dates", () => {
    const [first, ...rest] = quickDates(now);
    expect(first).toEqual({ label: "Today", day: "Thu", date: new Date(2026, 9, 15) });
    expect(rest).toEqual(quickDateOptions(now));
  });
  it("lengthens a calendar slot's time with a duration alone, and restores the slot when the phrase goes", () => {
    const base = { start: "17:45", end: "18:00" };
    const slot = syncQuickAddFields(initialSyncState, { type: "seed", date: new Date(2026, 9, 15), time: base.start, endTime: base.end });
    const parse = (title: string) => parseTitle(title, true, none, now, base);
    expect(quickAddTask("Working on Todalo for 1h", slot, parse("Working on Todalo for 1h"), now))
      .toEqual({ title: "Working on Todalo", dueDate: local(15, 17, 45), dueDateEnd: local(15, 18, 45), recurrence: null });
    expect(submit("Call mom for 30m")).toMatchObject({ title: "Call mom for 30m", dueDate: null });
    const lengthened = syncQuickAddFields(slot, { type: "parse", parsed: parse("Working for 30m") });
    expect(quickAddTask("Working", lengthened, parse("Working"), now)).toMatchObject({ dueDate: local(15, 17, 45), dueDateEnd: local(15, 18) });
  });
  it("reads compound and decimal durations", () => {
    const end = (title: string) => parseTitle(title, true, none, now, { start: "17:15", end: "18:15" }).endTime;
    expect(end("Finish Todalo for 1h 30min")).toBe("18:45");
    expect(end("x for 1h30")).toBe("18:45");
    expect(end("x for 1.5 hours")).toBe("18:45");
    expect(end("x for 2 hours and 15 minutes")).toBe("19:30");
    expect(end("x for 1 hour")).toBe("18:15");
    expect(parseTitle("x for 1h 3 people", true, none, now).matches.map(match => match.text)).toEqual([]);
    expect(parseTitle("x 17:00 for 1h 30min", true, none, now)).toMatchObject({ startTime: "17:00", endTime: "18:30" });
  });
});

describe("#project mentions", () => {
  it("finds the #word at the caret and takes it out of the title", () => {
    expect(labelMention("Buy milk #Er", 12, "#")).toEqual({ start: 9, query: "Er" });
    expect(labelMention("Buy milk @Er", 12, "#")).toBeNull();
    expect(withoutMention("Buy milk #Er", { start: 9 }, 12)).toEqual({ title: "Buy milk ", caret: 9 });
    expect(withoutMention("Buy #Er milk", { start: 4 }, 7)).toEqual({ title: "Buy milk", caret: 4 });
    expect(withoutMention("#Er milk", { start: 0 }, 3)).toEqual({ title: "milk", caret: 0 });
  });
});

describe("@label mentions", () => {
  it("finds the @word at the caret only at a word start", () => {
    expect(labelMention("@", 1)).toEqual({ start: 0, query: "" });
    expect(labelMention("Buy milk @Gr", 12)).toEqual({ start: 9, query: "Gr" });
    expect(labelMention("Buy @Gr milk", 7)).toEqual({ start: 4, query: "Gr" });
    expect(labelMention("mail me@work", 12)).toBeNull();
    expect(labelMention("@Gym done", 9)).toBeNull();
  });
  it("turns a picked mention into the label's token without doubling spaces", () => {
    expect(withMention("Buy @Gr milk", { start: 4 }, 7, "Groceries")).toEqual({ title: "Buy @Groceries milk", caret: 15 });
    expect(withMention("Buy milk @Gr", { start: 9 }, 12, "Groceries")).toEqual({ title: "Buy milk @Groceries ", caret: 20 });
  });
  const labels = [{ id: "a", name: "Admin" }, { id: "d", name: "Deep Work" }, { id: "w", name: "Work" }];
  it("finds label tokens, longest name first, only as whole words", () => {
    expect(labelTokens("Call @admin and @Deep Work now", labels)).toEqual([{ start: 5, end: 11, id: "a" }, { start: 16, end: 26, id: "d" }]);
    expect(labelTokens("me@Work @Workshop @Wor", labels)).toEqual([]);
  });
  it("strips tokens for the saved title and keeps the rest of the text as typed", () => {
    expect(stripLabels("Call @Admin", labels)).toBe("Call");
    expect(stripLabels("@Admin Call  mum @Work now", labels)).toBe("Call  mum now");
    expect(stripLabels("Call @Admin @Work", labels, ["w"])).toBe("Call @Work");
  });
  it("shows a token for exactly the task's labels", () => {
    expect(syncLabels("Call", labels, ["a", "w"])).toBe("Call @Admin @Work");
    expect(syncLabels("Call @Admin @Work", labels, ["w"])).toBe("Call @Work");
    expect(syncLabels("Call @Work", labels, ["w"])).toBe("Call @Work");
    expect(syncLabels("", labels, ["a"])).toBe("@Admin");
  });
  it("follows the tokens as the title is edited", () => {
    const ids = ["a"];
    expect(retoken("Call @Admin", "Call @Admin now", labels, ids)).toBe(ids);
    expect(retoken("Call @Admin", "Call @Admi", labels, ids)).toEqual([]);
    expect(retoken("Call @Admin @Wor", "Call @Admin @Work", labels, ids)).toEqual(["a", "w"]);
    // A label without a token (labels still loading when the title was seeded) is left alone.
    expect(retoken("Call", "Call me", labels, ids)).toBe(ids);
  });
});

describe("drag snapping", () => {
  const viewport = { width: 1000, height: 800 };
  const home = { left: 250, top: 320, width: 500, height: 120 }; // centred, 40% down
  it("snaps onto the centred and default-top guides within 12px and reports them", () => {
    expect(snapToGuides({ x: 11, y: 200 }, home, viewport)).toEqual({ x: 0, y: 200, vertical: true, horizontal: false });
    expect(snapToGuides({ x: -150, y: -12 }, home, viewport)).toEqual({ x: -150, y: 0, vertical: false, horizontal: true });
    expect(snapToGuides({ x: 13, y: 13 }, home, viewport)).toEqual({ x: 13, y: 13, vertical: false, horizontal: false });
  });
  it("centres on the viewport even when the default spot is off-centre", () => {
    expect(snapToGuides({ x: 95, y: 50 }, { ...home, left: 160 }, viewport)).toMatchObject({ x: 90, vertical: true });
  });
  it("keeps the whole card on screen", () => {
    expect(snapToGuides({ x: -400, y: 900 }, home, viewport)).toMatchObject({ x: -250, y: 360 });
    expect(fitOnScreen({ x: 300, y: -400 }, home, viewport)).toEqual({ x: 250, y: -320 });
    expect(fitOnScreen({ x: 20, y: 30 }, home, viewport)).toEqual({ x: 20, y: 30 });
  });
});

describe("editing a saved title", () => {
  const task = { dueDate: null, dueDateEnd: null, recurrence: null };

  it("keeps the task's own phrases as text and detects newly typed ones, by occurrence", () => {
    const saved = savedPhrases("Meeting today", true);
    expect(parseTitle("Meeting today", true, saved, now).matches).toEqual([]);
    // A second "today" typed into it is new; the first stays text.
    expect(parseTitle("Meeting today, prep today", true, saved, now).matches).toMatchObject([{ text: "today", start: 20 }]);
    expect(titlePhrases("Meeting today tomorrow at 3pm", true, saved, task, now)).toEqual({ title: "Meeting today", dueDate: local(16, 15), dueDateEnd: null, recurrence: null });
    expect(titlePhrases("Meeting today", true, saved, task, now)).toBeNull();
  });

  it("rejects every occurrence of a clicked phrase", () => {
    expect(parseTitle("today and today", true, rejectPhrase(none, "Today"), now).matches).toEqual([]);
  });

  it("lengthens the task's own time with a lone duration and keeps its repeat", () => {
    const timed = { dueDate: local(15, 9), dueDateEnd: null, recurrence: { n: 1, unit: "week" as const, basedOn: "scheduled" as const, until: null } };
    expect(titlePhrases("Standup for 30min", true, none, timed, now)).toMatchObject({ title: "Standup", dueDate: local(15, 9), dueDateEnd: local(15, 9, 30), recurrence: { unit: "week" } });
  });

  it("holds a phrase still being typed in a live parse, never on save", () => {
    expect(parseTitle("Call mom tod", true, none, now, undefined, true).matches).toEqual([]);
    expect(parseTitle("Call mom 15:45", true, none, now, undefined, true).matches.map(match => match.text)).toEqual(["15:45"]);
    expect(submit("Call mom tod")).toMatchObject({ title: "Call mom", dueDate: local(15) });
  });
});
