import { describe, expect, it } from "vitest";
import { parseQuickAdd } from "./quick-add";

const REFERENCE = new Date(2026, 0, 14); // Wednesday
const typed = (text: string) => parseQuickAdd(text, REFERENCE, { typing: true });

describe("parseQuickAdd while typing", () => {
  it("matches a complete phrase at the end of the title without a following space", () => {
    expect(typed("Call mom 15:45").matches.map((m) => m.text)).toEqual(["15:45"]);
    expect(typed("Call mom tomorrow")).toMatchObject({ matches: [{ text: "tomorrow" }], dueDate: new Date(2026, 0, 15) });
    expect(typed("Call mom at 3pm")).toMatchObject({ matches: [{ text: "at 3pm" }], startTime: "15:00" });
    expect(typed("Call mom monday").matches.map((m) => m.text)).toEqual(["monday"]);
    expect(typed("Call mom tomorrow 15:45 for 1h").matches.map((m) => m.text)).toEqual(["tomorrow", "15:45 for 1h"]);
  });

  it("does not match an incomplete prefix at the end", () => {
    for (const text of ["Call mom 15:4", "Call mom 15", "Call mom to", "Call mom tod", "Call mom tom", "Call mom mon", "Call mom at 3", "Call mom at 3p"]) {
      expect(typed(text), text).toMatchObject({ matches: [], dueDate: null, startTime: null });
    }
  });

  it("matches the same abbreviations once something follows, and always on submit", () => {
    expect(typed("Call mom tod ").matches.map((m) => m.text)).toEqual(["tod"]);
    expect(typed("Call mom at 3 ").startTime).toBe("03:00");
    expect(parseQuickAdd("Call mom tod", REFERENCE).matches.map((m) => m.text)).toEqual(["tod"]);
  });
});
