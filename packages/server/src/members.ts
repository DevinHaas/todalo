// Membership for the member badge: which number a user is (their place in sign-up
// order) and whether they're a founding member (bought Lifetime at the founders' price). Shared by /api/v1/account and the
// landing page's badge section.
import { and, count, eq, gt, isNull, lt, lte, sql } from "drizzle-orm";
import { db } from "@todalo/db";
import { projects, user, userSettings } from "@todalo/db/schema";
import { FOUNDING_MEMBERS } from "./founders";
import { TRIAL_DAYS, effectivePlan, projectFits, type Plan } from "./plans";

export { FOUNDING_MEMBERS } from "./founders";

/**
 * `plan` (in effect: Pro during the trial) and `enforced` (whether Free's limits apply yet, PREMIUM_ENFORCED=1)
 * drive the app's paywall. `trialEndsAt`: null until the trial starts; `trialOfferAt`: when its offer last showed.
 */
export type Membership = { number: number; since: string;
  /** Founding member: one of the first FOUNDING_MEMBERS to buy Lifetime (the founders' price). */
  founding: boolean;
  /** Founders' places still open: the paywall shows the founders' Lifetime price while any are left. */
  foundersLeft: number; plan: Plan; enforced: boolean; trialEndsAt: string | null; trialOfferAt: string | null;
  /** A Stripe customer exists (a web purchase): Settings › Account shows Manage billing. */
  billing: boolean };

/** The launch switch for Free's limits: off until todalo can sell Pro. */
export const premiumEnforced = () => process.env.PREMIUM_ENFORCED === "1";

// ponytail: the number is counted from sign-up order, so a deleted account shifts later members down by one.
// Store it on the user row at sign-up if numbers must never change.
export async function membership(userId: string): Promise<Membership | null> {
  // One round trip (it is on the account read, the first request of a launch): the user's sign-up
  // time and how many signed up before or with them, as a correlated count.
  const [me] = await db.select({
    createdAt: user.createdAt,
    plan: userSettings.plan,
    trialEndsAt: userSettings.trialEndsAt,
    trialOfferAt: userSettings.trialOfferAt,
    stripeCustomerId: userSettings.stripeCustomerId,
    founder: userSettings.founder,
    founders: sql<number>`(select count(*) from user_settings as f where f.founder)`.mapWith(Number),
    n: sql<number>`(select count(*) from "user" as earlier where earlier.created_at < "user"."created_at" or (earlier.created_at = "user"."created_at" and earlier.id <= "user"."id"))`.mapWith(Number),
  }).from(user).leftJoin(userSettings, eq(userSettings.userId, user.id)).where(eq(user.id, userId));
  if (!me) return null;
  return {
    number: me.n, since: me.createdAt.toISOString(), founding: me.founder ?? false, foundersLeft: Math.max(0, FOUNDING_MEMBERS - me.founders),
    plan: effectivePlan(me.plan ?? "free", me.trialEndsAt), enforced: premiumEnforced(),
    trialEndsAt: me.trialEndsAt?.toISOString() ?? null, trialOfferAt: me.trialOfferAt?.toISOString() ?? null,
    billing: !!me.stripeCustomerId,
  };
}

/** Free holds FREE_PROJECTS active projects (archived ones don't count); always true until enforced. */
export async function projectAllowed(userId: string): Promise<boolean> {
  if (!premiumEnforced()) return true;
  const [[settings], [{ n }]] = await Promise.all([
    db.select({ plan: userSettings.plan, trialEndsAt: userSettings.trialEndsAt }).from(userSettings).where(eq(userSettings.userId, userId)),
    db.select({ n: count() }).from(projects).where(and(eq(projects.userId, userId), isNull(projects.archivedAt))),
  ]);
  return projectFits(effectivePlan(settings?.plan ?? "free", settings?.trialEndsAt ?? null), n, true);
}

/** Starts the free trial: only on Free, only once (a started trial is never restarted). False when it can't start. */
export async function startTrial(userId: string, now = new Date()): Promise<boolean> {
  await db.insert(userSettings).values({ userId }).onConflictDoNothing();
  const started = await db.update(userSettings)
    .set({ trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * 86_400_000) })
    .where(and(eq(userSettings.userId, userId), eq(userSettings.plan, "free"), isNull(userSettings.trialEndsAt)))
    .returning({ userId: userSettings.userId });
  return started.length > 0;
}

/** Records that the trial offer showed, so the weekly offer waits a week on every device. */
export async function trialOffered(userId: string, now = new Date()) {
  await db.insert(userSettings).values({ userId, trialOfferAt: now })
    .onConflictDoUpdate({ target: userSettings.userId, set: { trialOfferAt: now } });
}

/** Running trials that end within a week and still owe a reminder (still Free, so a purchase stops them). */
export async function trialsToRemind(now = new Date()) {
  return db.select({ userId: user.id, email: user.email, name: user.name, endsAt: userSettings.trialEndsAt, sent: userSettings.trialReminders })
    .from(userSettings).innerJoin(user, eq(user.id, userSettings.userId))
    .where(and(eq(userSettings.plan, "free"), gt(userSettings.trialEndsAt, now),
      lte(userSettings.trialEndsAt, new Date(now.getTime() + 7 * 86_400_000)), lt(userSettings.trialReminders, 2)));
}

/** Claims reminder `stage` before sending, so a second process or a retry can't mail it twice. */
export async function claimTrialReminder(userId: string, stage: number): Promise<boolean> {
  const claimed = await db.update(userSettings).set({ trialReminders: stage })
    .where(and(eq(userSettings.userId, userId), lt(userSettings.trialReminders, stage)))
    .returning({ userId: userSettings.userId });
  return claimed.length > 0;
}

/** Founders' places still open (the landing page's count). ponytail: counted from the webhook's founder flag, so a
 *  purchase whose webhook hasn't landed yet still shows as open; the Stripe coupon's own limit stops a 101st sale. */
export async function foundersLeft(): Promise<number> {
  const [{ n }] = await db.select({ n: count() }).from(userSettings).where(eq(userSettings.founder, true));
  return Math.max(0, FOUNDING_MEMBERS - n);
}

/** The number the next person to sign up will get. */
export async function nextMemberNumber(): Promise<number> {
  const [{ n }] = await db.select({ n: count() }).from(user);
  return n + 1;
}
