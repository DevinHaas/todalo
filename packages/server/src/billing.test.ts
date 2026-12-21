import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createCheckout, form, lookupKey, planChange, stripeClient, verifySignature, type StripeEvent } from "./billing";

const sign = (payload: string, secret: string, t: number) =>
  `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")},v0=ignored`;
const event = (type: string, object: Record<string, unknown>): StripeEvent => ({ id: "evt_1", type, data: { object } });

describe("billing", () => {
  it("names prices by plan and currency", () => {
    expect(lookupKey("monthly", "CHF")).toBe("pro_monthly_chf");
    expect(lookupKey("yearly", "EUR")).toBe("pro_yearly_eur");
    expect(lookupKey("lifetime", "USD")).toBe("lifetime");
  });

  it("form-encodes nested params the way Stripe reads them", () => {
    expect(decodeURIComponent(form({ line_items: [{ price: "p", quantity: 1 }], automatic_tax: { enabled: true }, skip: undefined }).toString()))
      .toBe("line_items[0][price]=p&line_items[0][quantity]=1&automatic_tax[enabled]=true");
  });

  it("accepts only a fresh signature from the endpoint's secret over the exact body", () => {
    const body = '{"id":"evt_1"}';
    const now = 1_800_000_000_000;
    const t = now / 1000;
    expect(verifySignature(body, sign(body, "whsec_a", t), "whsec_a", now)).toBe(true);
    expect(verifySignature(body, sign(body, "whsec_b", t), "whsec_a", now)).toBe(false);
    expect(verifySignature(`${body} `, sign(body, "whsec_a", t), "whsec_a", now)).toBe(false);
    expect(verifySignature(body, sign(body, "whsec_a", t - 301), "whsec_a", now)).toBe(false);
    expect(verifySignature(body, null, "whsec_a", now)).toBe(false);
    expect(verifySignature(body, "t=abc,v1=00", "whsec_a", now)).toBe(false);
  });

  it("turns a paid Lifetime checkout into Lifetime, and waits for a bank debit to clear", () => {
    const paid = { mode: "payment", payment_status: "paid", client_reference_id: "u1", customer: "cus_1" };
    expect(planChange(event("checkout.session.completed", paid))).toEqual({ kind: "lifetime", userId: "u1", customerId: "cus_1", founder: false });
    expect(planChange(event("checkout.session.completed", { ...paid, payment_status: "unpaid" }))).toBeNull();
    expect(planChange(event("checkout.session.async_payment_succeeded", paid))).toEqual({ kind: "lifetime", userId: "u1", customerId: "cus_1", founder: false });
  });

  it("makes a founders'-price Lifetime buyer a founding member", () => {
    const founders = { mode: "payment", payment_status: "paid", client_reference_id: "u1", customer: "cus_1", total_details: { amount_discount: 7400 } };
    expect(planChange(event("checkout.session.completed", founders))).toEqual({ kind: "lifetime", userId: "u1", customerId: "cus_1", founder: true });
  });

  it("makes a subscription Pro while it's live (past_due too) and ends it otherwise", () => {
    const sub = { id: "sub_1", customer: "cus_1", metadata: { userId: "u1" } };
    expect(planChange(event("checkout.session.completed", { mode: "subscription", payment_status: "paid", client_reference_id: "u1", customer: "cus_1", subscription: "sub_1" })))
      .toEqual({ kind: "pro", userId: "u1", customerId: "cus_1", subscriptionId: "sub_1" });
    for (const status of ["active", "trialing", "past_due"])
      expect(planChange(event("customer.subscription.updated", { ...sub, status }))).toEqual({ kind: "pro", userId: "u1", customerId: "cus_1", subscriptionId: "sub_1" });
    for (const status of ["canceled", "unpaid", "incomplete_expired"])
      expect(planChange(event("customer.subscription.updated", { ...sub, status }))).toEqual({ kind: "ended", customerId: "cus_1", subscriptionId: "sub_1" });
    expect(planChange(event("customer.subscription.created", { ...sub, status: "incomplete" }))).toBeNull();
    expect(planChange(event("invoice.paid", {}))).toBeNull();
  });

  it("opens Checkout with the plan's price, Stripe Tax, the account and the founders' coupon", async () => {
    const calls: { url: string; body?: string }[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body as string | undefined });
      const json = url.includes("/prices") ? { data: [{ id: "price_life" }] } : url.includes("/coupons/") ? { valid: true } : { url: "https://checkout.stripe.com/s" };
      return new Response(JSON.stringify(json), { status: 200 });
    }) as typeof fetch;
    const url = await createCheckout(stripeClient("sk_test", fake), { userId: "u1", email: "a@b.c", customerId: null, choice: "lifetime", currency: "EUR", appUrl: "https://app.todalo.app", foundersCoupon: "founders" });
    expect(url).toBe("https://checkout.stripe.com/s");
    expect(decodeURIComponent(calls[0].url)).toContain("lookup_keys[0]=lifetime");
    const body = new URLSearchParams(calls[2].body);
    expect(body.get("mode")).toBe("payment");
    expect(body.get("line_items[0][price]")).toBe("price_life");
    expect(body.get("currency")).toBe("eur");
    expect(body.get("client_reference_id")).toBe("u1");
    expect(body.get("automatic_tax[enabled]")).toBe("true");
    expect(body.get("customer_email")).toBe("a@b.c");
    expect(body.get("customer_creation")).toBe("always");
    expect(body.get("discounts[0][coupon]")).toBe("founders");
    expect(body.get("subscription_data[metadata][userId]")).toBeNull();
  });

  it("reuses the customer for a subscription and throws Stripe's error", async () => {
    let body = "";
    const fake = (async (url: string, init?: RequestInit) => {
      if (url.includes("/prices")) return new Response(JSON.stringify({ data: [{ id: "price_m" }] }));
      body = init?.body as string;
      return new Response(JSON.stringify({ error: { message: "Tax isn't set up" } }), { status: 400 });
    }) as typeof fetch;
    await expect(createCheckout(stripeClient("sk_test", fake), { userId: "u1", email: "a@b.c", customerId: "cus_1", choice: "monthly", currency: "CHF", appUrl: "https://app.todalo.app", foundersCoupon: "founders" }))
      .rejects.toThrow("Tax isn't set up");
    const sent = new URLSearchParams(body);
    expect(sent.get("mode")).toBe("subscription");
    expect(sent.get("customer")).toBe("cus_1");
    expect(sent.get("customer_update[address]")).toBe("auto");
    expect(sent.get("subscription_data[metadata][userId]")).toBe("u1");
    expect(sent.get("discounts[0][coupon]")).toBeNull();
  });
});
