// todalo's plans and prices, as the landing page's Pricing declares them (apps/web
// components/landing/pricing.tsx) and the app's paywall sells them. No database import:
// client code (landing, app) uses it too.
export type Plan = "free" | "pro" | "lifetime";
export type Currency = "CHF" | "EUR" | "USD";

export const CURRENCIES: Currency[] = ["CHF", "EUR", "USD"];
export const CURRENCY_SYMBOL: Record<Currency, string> = { CHF: "CHF", EUR: "€", USD: "$" };
// ponytail: EUR/USD mirror the CHF numbers (brief §3) until the Stripe Prices exist; Lifetime from the founder offer.
/** Pro per month; yearly is billed 48 at once, monthly 72 a year → "Save 33%". */
export const PRO_PRICE = { monthly: 6, yearly: 4 } as const;
export const LIFETIME_PRICE: Record<Currency, { full: number; founders: number }> = {
  CHF: { full: 149, founders: 75 },
  EUR: { full: 159, founders: 79 },
  USD: { full: 179, founders: 89 },
};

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
