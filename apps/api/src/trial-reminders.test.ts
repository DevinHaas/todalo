import { describe, expect, it } from "vitest";
import { reminderStage, sendTrialReminders, trialReminderEmail, type TrialToRemind } from "./trial-reminders";

const DAY = 86_400_000;
const now = new Date("2026-12-09T09:00:00Z");
const ends = (days: number) => new Date(now.getTime() + days * DAY);

describe("trial reminders", () => {
  it("is due a week before the end, then again within the last two days", () => {
    expect(reminderStage(ends(10), now)).toBe(0);
    expect(reminderStage(ends(6.5), now)).toBe(1);
    expect(reminderStage(ends(1.5), now)).toBe(2);
    expect(reminderStage(ends(-1), now)).toBe(0);
  });

  it("sends each stage once, says nothing is charged, and escapes the name", async () => {
    const trials: TrialToRemind[] = [
      { userId: "a", email: "a@example.com", name: "<b>Ada</b> Lovelace", endsAt: ends(6.5), sent: 0 },
      { userId: "b", email: "b@example.com", name: "Bo", endsAt: ends(1.5), sent: 1 },
      { userId: "c", email: "c@example.com", name: "Cy", endsAt: ends(6.5), sent: 1 },
    ];
    const claimed = new Set<string>();
    const mails: { to: string; subject: string; text: string; html: string }[] = [];
    const deps = {
      due: async () => trials, appUrl: "https://app.todalo.app", now: () => now,
      claim: async (userId: string, stage: number) => { const key = `${userId}:${stage}`; if (claimed.has(key)) return false; claimed.add(key); return true; },
      send: async (mail: typeof mails[number]) => { mails.push(mail); },
    };
    expect(await sendTrialReminders(deps)).toBe(2);
    expect(await sendTrialReminders(deps)).toBe(0);
    expect(mails.map(mail => mail.to)).toEqual(["a@example.com", "b@example.com"]);
    expect(mails[0].subject).toBe("Your todalo Pro trial ends on Tuesday 15 December");
    expect(mails[0].text).toContain("You won't be charged anything");
    expect(mails[0].html).not.toContain("<b>");
    expect(mails[0].html).toContain("&#60;b&#62;Ada");
    expect(mails[1].subject).toContain("Last days");
  });

  it("names the prices from plans.ts", () => {
    const { text } = trialReminderEmail(1, { name: "Ada", endsAt: ends(7) }, "https://app.todalo.app");
    expect(text).toContain("2.50 a month billed yearly (30 a year)");
    expect(text).toContain("https://app.todalo.app/settings/account");
  });
});
