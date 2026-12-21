import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import type { PlanChange } from "@todalo/server/billing";
import type { Plan } from "@todalo/server/plans";
import { createBillingRoutes, type BillingStore } from "./billing-routes";

let plans: Map<string, Plan>;
let applied: PlanChange[];
let changed: string[];
let subscriptionNow: Record<string, unknown>;
beforeEach(() => { plans = new Map([["bob", "free"], ["pat", "pro"], ["liz", "lifetime"]]); applied = []; changed = []; subscriptionNow = {}; });

const stripe: NonNullable<BillingStore["stripe"]> = {
  webhookSecret: "whsec_test",
  account: async (userId) => plans.has(userId) ? { email: `${userId}@x.y`, plan: plans.get(userId)!, customerId: userId === "pat" ? "cus_pat" : null } : null,
  checkout: async ({ choice, currency }) => `https://checkout.stripe.com/${choice}-${currency}`,
  portal: async (customerId) => `https://billing.stripe.com/${customerId}`,
  subscription: async () => subscriptionNow,
  apply: async (change) => { applied.push(change); return change && "userId" in change ? change.userId : null; },
};
const routes = (configured = true) => createBillingRoutes({
  verify: async (headers) => headers.get("authorization")?.replace("Bearer ", "") ?? null,
  allowedOrigins: new Set(["https://app.todalo.app"]),
  stripe: configured ? stripe : null,
  changed: (userId) => changed.push(userId),
});
const post = (path: string, init: { user?: string; origin?: string; body?: unknown; configured?: boolean } = {}) => {
  const headers = new Headers({ "content-type": "application/json" });
  if (init.user) headers.set("authorization", `Bearer ${init.user}`);
  if (init.origin) headers.set("origin", init.origin);
  return routes(init.configured).handle(new Request(`http://localhost/api/v1/billing/${path}`, { method: "POST", headers, body: JSON.stringify(init.body ?? {}) }));
};
const webhook = (body: string, signature?: string) => routes().handle(new Request("http://localhost/api/billing/webhook", {
  method: "POST",
  headers: { "content-type": "application/json", ...(signature ? { "stripe-signature": signature } : {}) },
  body,
}));
const signed = (body: string) => {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${createHmac("sha256", "whsec_test").update(`${t}.${body}`).digest("hex")}`;
};

describe("billing API", () => {
  it("opens Checkout for the signed-in account", async () => {
    const res = await post("checkout", { user: "bob", body: { choice: "yearly", currency: "CHF" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.com/yearly-CHF" });
  });

  it("refuses unknown plans, other sites and double purchases", async () => {
    expect((await post("checkout", { user: "bob", body: { choice: "weekly", currency: "CHF" } })).status).toBe(400);
    expect((await post("checkout", { user: "bob", body: { choice: "yearly", currency: "GBP" } })).status).toBe(400);
    expect((await post("checkout", { body: { choice: "yearly", currency: "CHF" } })).status).toBe(403);
    expect((await post("checkout", { origin: "https://evil.example", body: { choice: "yearly", currency: "CHF" } })).status).toBe(403);
    expect((await post("checkout", { user: "pat", body: { choice: "monthly", currency: "CHF" } })).status).toBe(409);
    expect((await post("checkout", { user: "pat", body: { choice: "lifetime", currency: "CHF" } })).status).toBe(200);
    expect((await post("checkout", { user: "liz", body: { choice: "lifetime", currency: "CHF" } })).status).toBe(409);
  });

  it("answers 503 until Stripe is configured", async () => {
    expect((await post("checkout", { user: "bob", body: { choice: "yearly", currency: "CHF" }, configured: false })).status).toBe(503);
  });

  it("opens the portal only for an account with a Stripe customer", async () => {
    expect(await (await post("portal", { user: "pat" })).json()).toEqual({ url: "https://billing.stripe.com/cus_pat" });
    expect((await post("portal", { user: "bob" })).status).toBe(404);
  });

  it("rejects a webhook without Stripe's signature and changes nothing", async () => {
    const body = JSON.stringify({ id: "evt", type: "checkout.session.completed", data: { object: { mode: "payment", payment_status: "paid", client_reference_id: "bob" } } });
    expect((await webhook(body)).status).toBe(400);
    expect((await webhook(body, signed(`${body} `))).status).toBe(400);
    expect(applied).toEqual([]);
  });

  it("applies a signed Lifetime purchase and forgets the cached membership", async () => {
    const body = JSON.stringify({ id: "evt", type: "checkout.session.completed", data: { object: { mode: "payment", payment_status: "paid", client_reference_id: "bob", customer: "cus_bob" } } });
    const res = await webhook(body, signed(body));
    expect(res.status).toBe(200);
    expect(applied).toEqual([{ kind: "lifetime", userId: "bob", customerId: "cus_bob", founder: false }]);
    expect(changed).toEqual(["bob"]);
  });

  it("reads a subscription as Stripe has it now, not as a late event says", async () => {
    subscriptionNow = { id: "sub_1", customer: "cus_pat", status: "canceled" };
    const body = JSON.stringify({ id: "evt", type: "customer.subscription.updated", data: { object: { id: "sub_1", customer: "cus_pat", status: "active" } } });
    expect((await webhook(body, signed(body))).status).toBe(200);
    expect(applied).toEqual([{ kind: "ended", customerId: "cus_pat", subscriptionId: "sub_1" }]);
  });
});
