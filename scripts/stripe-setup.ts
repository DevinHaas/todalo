// Creates todalo's catalogue in Stripe from packages/server/src/plans.ts: the Pro and Lifetime products, one
// Price per plan and currency (lookup keys as billing.ts lookupKey; prices include tax), and the founders'
// coupon (Lifetime at its founders' price for the first FOUNDING_MEMBERS buyers). Safe to run again: what
// exists is skipped. Run against todalo's own Stripe account, never another business's:
//   STRIPE_SECRET_KEY=sk_test_… bun scripts/stripe-setup.ts            (sandbox first, then sk_live_…)
//   … --webhook https://api.todalo.app/api/billing/webhook            (also creates the webhook endpoint)
import { stripeClient, lookupKey, type Choice } from "../packages/server/src/billing";
import { CURRENCIES, LIFETIME_PRICE, PRO_PRICE } from "../packages/server/src/plans";
import { FOUNDING_MEMBERS } from "../packages/server/src/founders";

const key = process.env.STRIPE_SECRET_KEY;
if (!key) throw new Error("Set STRIPE_SECRET_KEY to todalo's Stripe key.");
const stripe = stripeClient(key);
const account = await stripe<{ id: string; settings?: { dashboard?: { display_name?: string } } }>("GET", "account");
console.log(`Stripe account ${account.id} (${account.settings?.dashboard?.display_name ?? "no name"}), ${key.includes("_live_") ? "LIVE" : "sandbox"}`);
// todalo's own account: a key from any other business (FindYourSuit's CLI login) stops here, before any write.
// ponytail: a sandbox of this account may report its own acct_ id; set STRIPE_ACCOUNT to that one if so.
const TODALO_ACCOUNT = process.env.STRIPE_ACCOUNT ?? "acct_1Up4X3V05quL0qTA";
if (account.id !== TODALO_ACCOUNT) throw new Error(`This key belongs to ${account.id}, not todalo's ${TODALO_ACCOUNT}. Nothing was created.`);

// SaaS for personal use (Stripe Tax's txcd_10103000).
const TAX_CODE = "txcd_10103000";
async function product(id: string, name: string) {
  const found = await stripe<{ id: string }>("GET", `products/${id}`).catch(() => null);
  if (found) return found.id;
  return (await stripe<{ id: string }>("POST", "products", { id, name, tax_code: TAX_CODE })).id;
}
const pro = await product("todalo_pro", "todalo Pro");
const lifetime = await product("todalo_lifetime", "todalo Lifetime");

const cents = (n: number) => Math.round(n * 100);
async function price(lookup: string, params: Record<string, unknown>) {
  const existing = await stripe<{ data: { id: string; unit_amount: number }[] }>("GET", "prices", { lookup_keys: [lookup], active: true });
  const old = existing.data[0];
  if (old?.unit_amount === params.unit_amount) { console.log(`= ${lookup} ${old.unit_amount}`); return; }
  // A new amount is a new Price (Stripe's prices can't change): it takes over the lookup key, the old one is archived.
  // Running subscriptions keep the old price until they are moved.
  await stripe("POST", "prices", { ...params, lookup_key: lookup, tax_behavior: "inclusive", transfer_lookup_key: !!old });
  if (old) await stripe("POST", `prices/${old.id}`, { active: false });
  console.log(`${old ? `~ ${lookup} ${old.unit_amount} →` : "+ " + lookup} ${params.unit_amount}`);
}
for (const currency of CURRENCIES) {
  const pros: [Choice, Record<string, unknown>][] = [
    ["monthly", { unit_amount: cents(PRO_PRICE.monthly), recurring: { interval: "month" } }],
    ["yearly", { unit_amount: cents(PRO_PRICE.yearly * 12), recurring: { interval: "year" } }],
  ];
  for (const [choice, params] of pros) await price(lookupKey(choice, currency), { ...params, product: pro, currency: currency.toLowerCase() });
}
// One Lifetime price, CHF first with EUR and USD options, to share the founders' coupon's default currency.
await price(lookupKey("lifetime", "CHF"), {
  product: lifetime,
  currency: "chf",
  unit_amount: cents(LIFETIME_PRICE.CHF.full),
  currency_options: Object.fromEntries(CURRENCIES.filter(c => c !== "CHF").map(c =>
    [c.toLowerCase(), { unit_amount: cents(LIFETIME_PRICE[c].full), tax_behavior: "inclusive" }])),
});

// The founders' price as an amount off per currency, so Checkout charges exactly what the paywall shows.
const coupon = await stripe<{ id: string }>("GET", "coupons/founders").catch(() => null);
if (!coupon) {
  const off = (currency: (typeof CURRENCIES)[number]) => cents(LIFETIME_PRICE[currency].full - LIFETIME_PRICE[currency].founders);
  await stripe("POST", "coupons", {
    id: "founders", name: "Founders' price", duration: "once", max_redemptions: FOUNDING_MEMBERS,
    amount_off: off("CHF"), currency: "chf",
    currency_options: Object.fromEntries(CURRENCIES.filter(c => c !== "CHF").map(c => [c.toLowerCase(), { amount_off: off(c) }])),
    applies_to: { products: [lifetime] },
  });
  console.log(`+ coupon founders (${FOUNDING_MEMBERS} redemptions)`);
} else console.log("= coupon founders");

const webhook = process.argv[process.argv.indexOf("--webhook") + 1];
if (process.argv.includes("--webhook") && webhook) {
  const endpoint = await stripe<{ id: string; secret: string }>("POST", "webhook_endpoints", {
    url: webhook,
    enabled_events: ["checkout.session.completed", "checkout.session.async_payment_succeeded", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"],
  });
  // Shown once by Stripe: it goes straight into the API's STRIPE_WEBHOOK_SECRET.
  console.log(`+ webhook ${endpoint.id}: STRIPE_WEBHOOK_SECRET=${endpoint.secret}`);
}
console.log("Set on todalo-api: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_FOUNDERS_COUPON=founders");
