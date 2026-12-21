// todalo's plans and prices, as the landing page's Pricing declares them (apps/web
// components/landing/pricing.tsx) and the app's paywall sells them. No database import:
// client code (landing, app) uses it too.
export type Plan = "free" | "pro" | "lifetime";
export type Currency = "CHF" | "EUR" | "USD";

export const CURRENCIES: Currency[] = ["CHF", "EUR", "USD"];
export const CURRENCY_SYMBOL: Record<Currency, string> = { CHF: "CHF", EUR: "€", USD: "$" };
// ponytail: EUR/USD mirror the CHF numbers (brief §3) until the Stripe Prices exist; Lifetime from the founder offer.
/** Pro per month; yearly is billed 48 at once, monthly 60 a year → "Save 20%" (70%+ margin after App Store and VAT, 2026-12-21). */
export const PRO_PRICE = { monthly: 5, yearly: 4 } as const;
/** Yearly's saving against monthly, in percent. */
export const PRO_SAVING = Math.round((1 - PRO_PRICE.yearly / PRO_PRICE.monthly) * 100);
/** A price as shown: whole numbers bare, others with cents (2.5 → "2.50"). */
export const amount = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(2);
export const LIFETIME_PRICE: Record<Currency, { full: number; founders: number }> = {
  CHF: { full: 149, founders: 75 },
  EUR: { full: 159, founders: 79 },
  USD: { full: 179, founders: 89 },
};

/** The free trial: Pro for this many days, once per account, no card. */
export const TRIAL_DAYS = 30;
/** The plan in effect: a Free account is Pro while its trial runs. */
export const effectivePlan = (plan: Plan, trialEndsAt: Date | null, now = new Date()): Plan =>
  plan === "free" && trialEndsAt && trialEndsAt > now ? "pro" : plan;
/** The trial can still start: Free (effective plan, from the account's membership) and never started. */
export const trialEligible = (member?: { plan?: Plan; trialEndsAt?: string | null } | null) =>
  !!member && (member.plan ?? "free") === "free" && !member.trialEndsAt;

/** Free's project cap; Pro and Lifetime are unlimited. */
export const FREE_PROJECTS = 5;
export const isPaid = (plan: Plan) => plan !== "free";
/** Whether one more active project fits the plan (always, until limits are enforced). */
export const projectFits = (plan: Plan, activeProjects: number, enforced: boolean) => !enforced || isPaid(plan) || activeProjects < FREE_PROJECTS;

const EURO = new Set("AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" "));
/** The visitor's currency from their locale's region, CHF otherwise. */
export function localCurrency(language = (globalThis as unknown as { navigator?: { language?: string } }).navigator?.language ?? ""): Currency {
  try {
    const region = new Intl.Locale(language).maximize().region ?? "";
    if (EURO.has(region)) return "EUR";
    if (region === "US") return "USD";
  } catch {}
  return "CHF";
}
