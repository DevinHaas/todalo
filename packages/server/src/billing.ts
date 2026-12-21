// todalo's web purchases: Stripe Checkout for Pro (monthly, yearly) and Lifetime, the billing portal,
// and how Stripe's webhook events become a plan. No SDK: Stripe's REST API with form bodies, as
// apps/web/lib/founders.ts reads the founders' coupon. No database import (billing-store.ts writes).
// iOS and Mac buy through the App Store instead (StoreKit), never here.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Currency } from "./plans";

export type Choice = "monthly" | "yearly" | "lifetime";
export const CHOICES: readonly Choice[] = ["monthly", "yearly", "lifetime"];

/** A Price's lookup key, as scripts/stripe-setup.ts creates them: pro_monthly_chf, pro_yearly_eur, and one
 *  `lifetime` price in CHF with EUR and USD options, because Checkout needs a price and its coupon to share
 *  one default currency, and the founders' coupon is one (CHF first) so its 100 seats count across currencies. */
export const lookupKey = (choice: Choice, currency: Currency) =>
  choice === "lifetime" ? "lifetime" : `pro_${choice}_${currency.toLowerCase()}`;

/** Stripe's form encoding: nested objects and arrays as a[b][0]=…; undefined is left out. */
export function form(params: Record<string, unknown>, prefix = "", out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (value !== null && typeof value === "object") form(value as Record<string, unknown>, name, out);
    else out.append(name, String(value));
  }
  return out;
}

export type Stripe = <T>(method: "GET" | "POST", path: string, params?: Record<string, unknown>) => Promise<T>;

/** A Stripe API caller for one secret key; a Stripe error throws with its message. */
export function stripeClient(key: string, request: typeof fetch = fetch): Stripe {
  return async (method, path, params = {}) => {
    const query = form(params).toString();
    const res = await request(`https://api.stripe.com/v1/${path}${method === "GET" && query ? `?${query}` : ""}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: method === "POST" ? query : undefined,
    });
    const json = await res.json() as { error?: { message?: string } };
    if (!res.ok) throw new Error(`Stripe ${method} ${path}: ${json.error?.message ?? res.status}`);
    return json as never;
  };
}

export type CheckoutInput = {
  userId: string;
  email: string;
  /** The account's Stripe customer from an earlier purchase; a new one is made otherwise. */
  customerId: string | null;
  choice: Choice;
  currency: Currency;
  /** Where Stripe sends the buyer back: the app (app.todalo.app). */
  appUrl: string;
  /** The founders' coupon id (STRIPE_FOUNDERS_COUPON): Lifetime takes it while it has seats left. */
  foundersCoupon?: string;
};

/** A hosted Checkout page for one plan; Stripe Tax adds the buyer's VAT or sales tax (prices include it). */
export async function createCheckout(stripe: Stripe, input: CheckoutInput): Promise<string> {
  const key = lookupKey(input.choice, input.currency);
  const prices = await stripe<{ data: { id: string }[] }>("GET", "prices", { lookup_keys: [key], active: true });
  const price = prices.data[0]?.id;
  if (!price) throw new Error(`Stripe has no active price ${key}: run scripts/stripe-setup.ts`);
  const lifetime = input.choice === "lifetime";
  const coupon = lifetime && input.foundersCoupon
    ? await stripe<{ valid: boolean }>("GET", `coupons/${encodeURIComponent(input.foundersCoupon)}`).then(c => c.valid ? input.foundersCoupon : undefined, () => undefined)
    : undefined;
  const session = await stripe<{ url: string }>("POST", "checkout/sessions", {
    mode: lifetime ? "payment" : "subscription",
    line_items: [{ price, quantity: 1 }],
    // The paywall's currency, not Checkout's guess from the IP: Lifetime's EUR/USD come from its currency options.
    currency: input.currency.toLowerCase(),
    // The webhook finds the account from these, whichever event comes first.
    client_reference_id: input.userId,
    metadata: { userId: input.userId, choice: input.choice },
    subscription_data: lifetime ? undefined : { metadata: { userId: input.userId } },
    ...(input.customerId
      ? { customer: input.customerId, customer_update: { address: "auto" } }
      : { customer_email: input.email, customer_creation: lifetime ? "always" : undefined }),
    automatic_tax: { enabled: true },
    // Lifetime is one payment: an invoice keeps it on record for the buyer and for VAT.
    invoice_creation: lifetime ? { enabled: true } : undefined,
    discounts: coupon ? [{ coupon }] : undefined,
    success_url: `${input.appUrl}/?checkout=success`,
    cancel_url: `${input.appUrl}/?checkout=cancel`,
  });
  return session.url;
}

/** Stripe's hosted billing portal: change card, switch monthly/yearly, cancel, download invoices. */
export async function createPortal(stripe: Stripe, customerId: string, returnUrl: string): Promise<string> {
  const session = await stripe<{ url: string }>("POST", "billing_portal/sessions", { customer: customerId, return_url: returnUrl });
  return session.url;
}

/**
 * Checks the Stripe-Signature header (t=…,v1=…) against the raw body: HMAC-SHA256 of "t.body" with the
 * endpoint's signing secret, and the timestamp within 5 minutes so an old delivery can't be replayed.
 */
export function verifySignature(payload: string, header: string | null, secret: string, now = Date.now()): boolean {
  if (!header) return false;
  const parts = header.split(",").map(part => part.split("=") as [string, string]);
  const timestamp = Number(parts.find(([k]) => k === "t")?.[1]);
  if (!Number.isFinite(timestamp) || Math.abs(now / 1000 - timestamp) > 300) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex"));
  return parts.some(([k, v]) => k === "v1" && v?.length === expected.length && timingSafeEqual(Buffer.from(v), expected));
}

export type StripeEvent = { id: string; type: string; data: { object: Record<string, unknown> } };
type Subscription = { id: string; status: string; customer: string; metadata?: { userId?: string } };

/** What an event does to an account's plan; null for events that change nothing. */
export type PlanChange =
  | { kind: "lifetime"; userId: string; customerId: string | null; /** Paid the founders' price: a founding member. */ founder: boolean }
  | { kind: "pro"; userId: string | null; customerId: string; subscriptionId: string }
  | { kind: "ended"; customerId: string; subscriptionId: string }
  | null;

/** Statuses that keep Pro: past_due too, while Stripe retries the card (Smart Retries). */
const LIVE = new Set(["active", "trialing", "past_due"]);
const ENDED = new Set(["canceled", "unpaid", "incomplete_expired", "paused"]);

/**
 * The plan change one event means. Subscription events should carry the subscription as Stripe has it now
 * (the route refetches it), so a late "updated" can't bring back a subscription that already ended.
 */
export function planChange(event: StripeEvent): PlanChange {
  const object = event.data.object;
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = object as { mode?: string; payment_status?: string; client_reference_id?: string | null; customer?: string | null; subscription?: string | null; metadata?: { userId?: string }; total_details?: { amount_discount?: number } };
    const userId = session.client_reference_id ?? session.metadata?.userId;
    // A bank debit can complete the page before the money arrives: wait for async_payment_succeeded.
    if (!userId || session.payment_status !== "paid") return null;
    // The founders' coupon is Lifetime's only discount, so a discount means a founders' seat.
    if (session.mode === "payment") return { kind: "lifetime", userId, customerId: session.customer ?? null, founder: (session.total_details?.amount_discount ?? 0) > 0 };
    if (session.mode === "subscription" && session.customer && session.subscription)
      return { kind: "pro", userId, customerId: session.customer, subscriptionId: session.subscription };
    return null;
  }
  if (event.type.startsWith("customer.subscription.")) {
    const subscription = object as unknown as Subscription;
    if (LIVE.has(subscription.status))
      return { kind: "pro", userId: subscription.metadata?.userId ?? null, customerId: subscription.customer, subscriptionId: subscription.id };
    if (ENDED.has(subscription.status) || event.type === "customer.subscription.deleted")
      return { kind: "ended", customerId: subscription.customer, subscriptionId: subscription.id };
  }
  return null;
}
