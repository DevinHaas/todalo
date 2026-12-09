// Reminder emails for the card-free 30-day Pro trial: "a week left", then "ends in a day or two".
// Nothing is ever charged (no card on file), and the emails say so. One run a day at 09:00 UTC,
// so the database wakes once a day for this, and Neon can sleep in between.
import { PRO_PRICE, TRIAL_DAYS, amount } from "@todalo/server/plans";

const DAY = 86_400_000;
const RUN_AT_UTC_HOUR = 9;

export interface TrialToRemind { userId: string; email: string; name: string; endsAt: Date | null; sent: number }
export interface TrialReminderDeps {
  due(now: Date): Promise<TrialToRemind[]>;
  /** Marks the stage sent; false when it already was (another run got there first). */
  claim(userId: string, stage: number): Promise<boolean>;
  send(message: { to: string; subject: string; text: string; html: string }): Promise<void>;
  appUrl: string;
  now?: () => Date;
}

/** The reminder a trial ending at `endsAt` is due: 2 within two days, 1 within a week, else 0. */
export function reminderStage(endsAt: Date, now: Date): 0 | 1 | 2 {
  const left = endsAt.getTime() - now.getTime();
  if (left <= 0) return 0;
  return left <= 2 * DAY ? 2 : left <= 7 * DAY ? 1 : 0;
}

const escape = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

export function trialReminderEmail(stage: 1 | 2, person: { name: string; endsAt: Date }, appUrl: string) {
  const date = person.endsAt.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const first = person.name.trim().split(/\s+/)[0] || "there";
  const link = `${appUrl}/settings/account`;
  const yearly = amount(PRO_PRICE.yearly), yearTotal = amount(PRO_PRICE.yearly * 12), monthly = amount(PRO_PRICE.monthly);
  const subject = stage === 1 ? `Your todalo Pro trial ends on ${date}` : `Last days of your todalo Pro trial: it ends on ${date}`;
  const paragraphs = [
    `Hi ${first},`,
    stage === 1
      ? `a quick heads-up: your free ${TRIAL_DAYS}-day Pro trial ends on ${date}. After that your account goes back to Free on its own.`
      : `your free Pro trial ends on ${date}. From then on your account is on Free again.`,
    "You won't be charged anything. There's no card on your account, so there's nothing to cancel either. Everything you made stays yours; only the Pro features lock again.",
    `Want to keep Pro? It's ${yearly} a month billed yearly (${yearTotal} a year), or ${monthly} month to month, in CHF, EUR or USD.`,
  ];
  const text = `${paragraphs.join("\n\n")}\n\nKeep Pro: ${link}\n\nThe todalo team`;
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;font-size:15px;line-height:1.55;color:#121211;max-width:480px">
${paragraphs.map(paragraph => `<p style="margin:0 0 14px">${escape(paragraph)}</p>`).join("\n")}
<p style="margin:22px 0"><a href="${link}" style="display:inline-block;padding:11px 20px;border-radius:999px;background:#121211;color:#f5f4f1;text-decoration:none;font-weight:600">Keep Pro</a></p>
<p style="margin:0;color:#6b6a66">The todalo team</p>
</div>`;
  return { subject, text, html };
}

/** Sends every reminder due now. Claimed before sending, so a failed send is logged and not retried. */
export async function sendTrialReminders(deps: TrialReminderDeps) {
  const now = (deps.now ?? (() => new Date()))();
  let sent = 0;
  for (const trial of await deps.due(now)) {
    if (!trial.endsAt) continue;
    const stage = reminderStage(trial.endsAt, now);
    if (stage <= trial.sent || !(await deps.claim(trial.userId, stage))) continue;
    try {
      await deps.send({ to: trial.email, ...trialReminderEmail(stage as 1 | 2, { name: trial.name, endsAt: trial.endsAt }, deps.appUrl) });
      sent++;
    } catch (error) {
      console.error("Trial reminder failed", trial.userId, String(error instanceof Error ? error.message : error).slice(0, 200));
    }
  }
  return sent;
}

/**
 * Runs once a day at 09:00 UTC.
 * ponytail: one in-process timer for a single API instance; claim() keeps a second instance from double-sending.
 */
export function startTrialReminders(deps: TrialReminderDeps) {
  let timer: ReturnType<typeof setTimeout>;
  const arm = () => {
    const now = new Date();
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), RUN_AT_UTC_HOUR));
    if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
    timer = setTimeout(() => {
      void sendTrialReminders(deps).catch(error => console.error("Trial reminders failed", String(error).slice(0, 200))).finally(arm);
    }, next.getTime() - now.getTime());
  };
  arm();
  return () => clearTimeout(timer);
}
