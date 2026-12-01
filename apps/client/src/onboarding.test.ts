import { describe, expect, it } from "vitest";
import { CHECKLIST, currentStep, finished, freshlyDone, nextStep, noAnswers, previousStep, readChecklist, setupProgress, setupSteps, startChecklist, tick, visibleChecklist } from "./onboarding";

describe("setup steps", () => {
  const fromTodoist = { ...noAnswers, previous: "todoist" };
  it("moves forward and back within bounds", () => {
    expect(nextStep("welcome")).toBe("source");
    expect(nextStep("ready")).toBe("ready");
    expect(previousStep("welcome")).toBe("welcome");
    expect(previousStep("look")).toBe("goals");
  });

  it("offers the Todoist import only to people coming from Todoist", () => {
    expect(nextStep("ramble")).toBe("ready");
    expect(nextStep("ramble", fromTodoist)).toBe("import");
    expect(previousStep("ready", fromTodoist)).toBe("import");
    expect(setupSteps(noAnswers)).not.toContain("import");
  });

  it("shows the widget step only where todalo has widgets", () => {
    expect(setupSteps(noAnswers)).not.toContain("widget");
    expect(nextStep("ramble", noAnswers, { widgets: true })).toBe("widget");
    expect(nextStep("widget", fromTodoist, { widgets: true })).toBe("import");
  });

  it("reports progress over the steps between welcome and ready", () => {
    expect(setupProgress("welcome")).toBe(0);
    expect(setupProgress("source")).toBe(0);
    expect(setupProgress("look")).toBe(0.5);
    expect(setupProgress("look", fromTodoist)).toBeCloseTo(3 / 7);
    expect(setupProgress("ready")).toBe(1);
  });
});

describe("getting started checklist", () => {
  it("starts with setup ticked (endowed progress)", () => {
    expect(startChecklist("u1").done).toEqual(["setup"]);
  });

  it("ticks once, in checklist order", () => {
    const list = tick(tick(startChecklist("u1"), "upcoming"), "add");
    expect(list.done).toEqual(["setup", "add", "upcoming"]);
    expect(tick(list, "add")).toBe(list);
  });

  it("ignores ticks once dismissed", () => {
    const list = { ...startChecklist("u1"), dismissed: true };
    expect(tick(list, "add")).toBe(list);
  });

  it("finishes when every item is done", () => {
    const all = CHECKLIST.reduce(tick, startChecklist("u1"));
    expect(finished(all)).toBe(true);
    expect(finished(startChecklist("u1"))).toBe(false);
  });

  it("shows only the signed-in account's, undismissed checklist", () => {
    const list = startChecklist("u1");
    expect(visibleChecklist(list, "u1")).toBe(list);
    expect(visibleChecklist(list, "u2")).toBeNull();
    expect(visibleChecklist({ ...list, dismissed: true }, "u1")).toBeNull();
    expect(visibleChecklist(null, "u1")).toBeNull();
  });

  it("reads only well-formed stored checklists", () => {
    const store = (value: string | null) => ({ getItem: () => value });
    expect(readChecklist(store(JSON.stringify(startChecklist("u1"))))?.userId).toBe("u1");
    expect(readChecklist(store("{oops"))).toBeNull();
    expect(readChecklist(store(JSON.stringify({ done: [] })))).toBeNull();
    expect(readChecklist(store(null))).toBeNull();
  });
});

describe("getting started card", () => {
  it("shows the first open step, none once all are done", () => {
    expect(currentStep(startChecklist("u"))).toBe("add");
    expect(currentStep({ userId: "u", done: [...CHECKLIST], dismissed: false })).toBeNull();
  });

  it("celebrates the latest step done since the card last showed", () => {
    expect(freshlyDone(["setup"], ["setup"])).toBeNull();
    expect(freshlyDone(["setup"], ["setup", "add"])).toBe("add");
    expect(freshlyDone(["setup"], ["setup", "add", "upcoming"])).toBe("upcoming");
  });
});
