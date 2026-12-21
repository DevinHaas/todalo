// Stripe purchases written to user_settings (plan, stripe_customer_id, stripe_subscription_id): the
// webhook's plan changes (billing.ts planChange) and the customer each checkout reuses.
import { and, eq, sql } from "drizzle-orm";
import { db } from "@todalo/db";
import { user, userSettings } from "@todalo/db/schema";
import type { PlanChange } from "./billing";
import type { Plan } from "./plans";

/** The account as checkout needs it: email, stored plan (not the trial's), Stripe customer and Pro subscription. */
export async function billingAccount(userId: string): Promise<{ email: string; plan: Plan; customerId: string | null; subscriptionId: string | null } | null> {
  const [row] = await db.select({ email: user.email, plan: userSettings.plan, customerId: userSettings.stripeCustomerId, subscriptionId: userSettings.stripeSubscriptionId })
    .from(user).leftJoin(userSettings, eq(userSettings.userId, user.id)).where(eq(user.id, userId));
  return row ? { email: row.email, plan: row.plan ?? "free", customerId: row.customerId ?? null, subscriptionId: row.subscriptionId ?? null } : null;
}

/** Applies one webhook plan change; answers the account it changed (to forget its cached membership), or null. */
export async function applyPlanChange(change: PlanChange): Promise<string | null> {
  if (!change) return null;
  if (change.kind === "lifetime") {
    // Lifetime outranks everything (the API cancels a running Pro subscription first, index.ts billingStripe).
    await db.insert(userSettings).values({ userId: change.userId, plan: "lifetime", stripeCustomerId: change.customerId, founder: change.founder })
      .onConflictDoUpdate({ target: userSettings.userId, set: { plan: "lifetime", founder: sql`${userSettings.founder} or excluded.founder`,
        stripeCustomerId: sql`coalesce(${userSettings.stripeCustomerId}, excluded.stripe_customer_id)` } });
    return change.userId;
  }
  if (change.kind === "pro") {
    // The subscription's metadata names the account; the customer finds it otherwise (subscribed in the portal).
    const userId = change.userId ?? (await db.select({ userId: userSettings.userId }).from(userSettings)
      .where(eq(userSettings.stripeCustomerId, change.customerId)))[0]?.userId;
    if (!userId) return null;
    await db.insert(userSettings).values({ userId, plan: "pro", stripeCustomerId: change.customerId, stripeSubscriptionId: change.subscriptionId })
      .onConflictDoUpdate({ target: userSettings.userId, set: {
        // Never down from Lifetime.
        plan: sql`case when ${userSettings.plan} = 'lifetime' then 'lifetime' else 'pro' end`,
        stripeCustomerId: change.customerId,
        stripeSubscriptionId: change.subscriptionId,
      } });
    return userId;
  }
  // Ended: only the subscription that made the account Pro takes Pro away (not Lifetime, not an older one).
  const [ended] = await db.update(userSettings).set({ plan: "free", stripeSubscriptionId: null })
    .where(and(eq(userSettings.stripeSubscriptionId, change.subscriptionId), eq(userSettings.plan, "pro")))
    .returning({ userId: userSettings.userId });
  return ended?.userId ?? null;
}
