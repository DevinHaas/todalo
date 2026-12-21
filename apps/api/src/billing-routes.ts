import { Elysia } from "elysia";
import { CHOICES, planChange, verifySignature, type Choice, type PlanChange, type StripeEvent } from "@todalo/server/billing";
import { CURRENCIES, isPaid, type Currency, type Plan } from "@todalo/server/plans";
import { writeUser } from "./project-routes";

export interface BillingStore {
  verify(headers: Headers): Promise<string | null>;
  allowedOrigins: ReadonlySet<string>;
  /** Null while Stripe isn't configured (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET): the routes answer 503. */
  stripe: null | {
    webhookSecret: string;
    account(userId: string): Promise<{ email: string; plan: Plan; customerId: string | null } | null>;
    checkout(input: { userId: string; email: string; customerId: string | null; choice: Choice; currency: Currency }): Promise<string>;
    portal(customerId: string): Promise<string>;
    /** The subscription as Stripe has it now (events can arrive out of order). */
    subscription(id: string): Promise<Record<string, unknown>>;
    apply(change: PlanChange): Promise<string | null>;
  };
  /** The plan changed: forget the account's cached membership so the app shows it at once. */
  changed(userId: string): void;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;
const INVALID = { code: "INVALID_INPUT", message: "Check your entry and try again." } as const;
const UNAVAILABLE = { code: "BILLING_UNAVAILABLE", message: "Purchases open very soon." } as const;
const ALREADY_PAID = { code: "ALREADY_PAID", message: "This account already has todalo Pro." } as const;
const NO_BILLING = { code: "NO_BILLING", message: "There's no purchase on this account yet." } as const;

/** Web purchases through Stripe (billing.ts): Checkout, the billing portal and Stripe's webhook. */
export function createBillingRoutes(store: BillingStore) {
  const api = new Elysia({ prefix: "/api/v1/billing" })
    .onBeforeHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .onError(({ code, status }) => code === "PARSE" ? status(400, INVALID) : undefined)
    // { choice, currency } → { url } of Stripe's hosted Checkout; the app sends the browser there.
    .post("/checkout", async ({ request, body, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const { choice, currency } = (body ?? {}) as { choice?: Choice; currency?: Currency };
      if (!choice || !CHOICES.includes(choice) || !currency || !CURRENCIES.includes(currency)) return status(400, INVALID);
      if (!store.stripe) return status(503, UNAVAILABLE);
      const account = await store.stripe.account(userId);
      if (!account) return status(401, UNAUTHENTICATED);
      // Pro can still move up to Lifetime; nothing else sells twice. (The trial is plan "free" here.)
      if (account.plan === "lifetime" || (isPaid(account.plan) && choice !== "lifetime")) return status(409, ALREADY_PAID);
      return { url: await store.stripe.checkout({ userId, email: account.email, customerId: account.customerId, choice, currency }) };
    })
    // → { url } of Stripe's billing portal for this account's customer.
    .post("/portal", async ({ request, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      if (!store.stripe) return status(503, UNAVAILABLE);
      const customerId = (await store.stripe.account(userId))?.customerId;
      if (!customerId) return status(404, NO_BILLING);
      return { url: await store.stripe.portal(customerId) };
    });

  // Stripe's webhook: outside /api/v1 (no session, no origin), trusted only by its signature over the raw body.
  return new Elysia().use(api).post("/api/billing/webhook", async ({ request, status }) => {
    if (!store.stripe) return status(503, UNAVAILABLE);
    const payload = await request.text();
    if (!verifySignature(payload, request.headers.get("stripe-signature"), store.stripe.webhookSecret)) return status(400, INVALID);
    const event = JSON.parse(payload) as StripeEvent;
    if (event.type.startsWith("customer.subscription.")) {
      event.data.object = await store.stripe.subscription(String(event.data.object.id));
    }
    // A failure throws: Stripe retries the delivery, and every change is safe to apply twice.
    const userId = await store.stripe.apply(planChange(event));
    if (userId) store.changed(userId);
    return { received: true };
  }, { parse: "none" });
}
