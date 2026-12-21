// todalo Pro's paywall in the onboarding's look (paper, ink, todalo red, Sanela, the footer shader's fog), the
// landing page's plans and prices (packages/server/src/plans.ts), and what Pro adds.
// Shown after onboarding, from Settings › Account, and when a Pro feature is tapped
// while Free's limits are enforced (Membership.enforced, PREMIUM_ENFORCED on the API).
// The web buys through Stripe Checkout (openStripe); iOS and Mac will buy through the App Store
// (StoreKit) and until then the button says purchases open soon.
// While the 30-day trial is unused, the trial offer (trial-offer.tsx) comes first.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { footerShaderDefaults, mountFooterShader } from "../../web/components/landing/footer-shader";
import { CalendarDays, FolderOpen, Infinity as Forever, Sparkles, X } from "lucide-react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Account } from "./session";
import { TrialSheet, useWeeklyTrialOffer } from "./trial-offer";
import { nativeFeedback } from "./feedback";
import { Sprout, onBrand } from "./sprout-face";
import { Button } from "./ui";
import { track } from "./monitoring";
import { CURRENCY_SYMBOL, FREE_PROJECTS, LIFETIME_PRICE, PRO_PRICE, PRO_SAVING, TRIAL_DAYS, amount, isPaid, trialEligible, localCurrency, type Plan } from "../../../packages/server/src/plans";

export type PaywallReason = "onboarding" | "settings" | "projects" | "calendar" | "voice" | "weekly";
const OPEN = "todalo:paywall";

// The signed-in account's plan, for gates outside React (display.set, project dialogs).
let current: { plan: Plan; enforced: boolean; trial: boolean } = { plan: "free", enforced: false, trial: false };
/** True when Free's limits apply to this account: the gate opens the paywall instead. */
export const proLocked = () => current.enforced && !isPaid(current.plan);
/** The same, from the account itself: for render-time reads (a saved calendar layout), which run before Paywall sets `current`. */
export const planLocked = (member: Account["member"]) => (member?.enforced ?? false) && !isPaid(member?.plan ?? "free");
/** The 30-day trial is still open to this account (Free, never started). */
export const trialAvailable = () => current.trial;
/**
 * Web: sends this tab to Stripe (Checkout, or the billing portal) through the API. False on iOS and Mac
 * (ponytail: they buy through the App Store, StoreKit, not wired yet) and while purchases aren't open (503).
 */
export async function openStripe(path: "checkout" | "portal", body: { choice?: Choice; currency?: string } = {}): Promise<boolean> {
  if (isTauri()) return false;
  try {
    const response = await fetch(`/api/v1/billing/${path}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) return false;
    window.location.assign(((await response.json()) as { url: string }).url);
    return true;
  } catch { return false; }
}
export const openPaywall = (reason: PaywallReason) => window.dispatchEvent(new CustomEvent(OPEN, { detail: reason }));
/** A Pro feature was tapped: shows the paywall and answers true when the action must stop. */
export function blockedByPlan(reason: PaywallReason) {
  if (!proLocked()) return false;
  openPaywall(reason);
  return true;
}
/** A Free account's reminder, where it would otherwise bring its own AI keys: Pro runs the Coach and Sprout's voice on todalo's. */
export function ProAiNudge({ reason, title, children }: { reason: PaywallReason; title: string; children: string }) {
  if (isPaid(current.plan)) return null;
  return <section className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-popover" data-pro-ai-nudge="">
    <span className="grid size-12 shrink-0 place-items-center rounded-full bg-brand" aria-hidden><Sprout size={30} style={onBrand} /></span>
    <div className="min-w-48 flex-1">
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs-plus text-muted-foreground">{children}</p>
    </div>
    <Button type="button" size="sm" onClick={() => openPaywall(reason)}>{current.trial ? `Try Pro free for ${TRIAL_DAYS} days` : "Upgrade to Pro"}</Button>
  </section>;
}
export const projectLimitReached = (activeProjects: number) => proLocked() && activeProjects >= FREE_PROJECTS;

/** Bold line, then the thin one: the onboarding's two-weight Sanela titles. */
const headlines: Record<PaywallReason, [string, string]> = {
  onboarding: ["Plan every hour,", "not just the list"],
  settings: ["Upgrade to", "todalo Pro"],
  projects: [`Free holds ${FREE_PROJECTS} projects.`, "Pro holds them all."],
  calendar: ["The calendar", "is part of Pro"],
  voice: ["Sprout's voice", "is part of Pro"],
  weekly: ["Upgrade to", "todalo Pro"],
};
type Choice = "yearly" | "monthly" | "lifetime";
/** Native: Rust opens the fixed page in the browser (help.rs open_legal). */
const openLegal = (page: "terms" | "privacy") => isTauri() ? void invoke("open_legal", { page }) : void window.open(`https://todalo.app/${page}`, "_blank", "noopener");

/** Mounted once beside Onboarding: keeps the plan for the gates and shows the paywall when asked. */
export function Paywall({ account }: { account: Account }) {
  const plan = account.member?.plan ?? "free";
  const enforced = account.member?.enforced ?? false;
  const trial = trialEligible(account.member);
  current = { plan, enforced, trial };
  const [reason, setReason] = useState<PaywallReason | null>(null);
  // Settings' Upgrade shows the plans, every other reason the trial; each sheet links to the other.
  const [view, setView] = useState<"plans" | "trial" | null>(null);
  useWeeklyTrialOffer(account.member, () => setReason("weekly"));
  useEffect(() => {
    const open = (event: Event) => setReason((event as CustomEvent<PaywallReason>).detail);
    window.addEventListener(OPEN, open);
    return () => window.removeEventListener(OPEN, open);
  }, []);
  // Pro already: nothing to sell (Settings shows the plan instead).
  if (!reason || isPaid(plan)) return null;
  const close = (outcome: string) => { track("paywall_closed", { reason, outcome }); setReason(null); setView(null); };
  if (trial && (view ?? (reason === "settings" ? "plans" : "trial")) === "trial") return <TrialSheet account={account} reason={reason} onClose={close} onPlans={() => setView("plans")} />;
  if (reason === "weekly") return null;
  return <PaywallSheet account={account} reason={reason} onClose={close} onTrial={trial ? () => setView("trial") : undefined} />;
}

function PaywallSheet({ account, reason, onClose, onTrial }: { account: Account; reason: PaywallReason; onClose: (outcome: string) => void; onTrial?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const currency = useSyncExternalStore(() => () => {}, () => localCurrency(), () => "CHF" as const);
  const symbol = CURRENCY_SYMBOL[currency];
  const lifetime = LIFETIME_PRICE[currency];
  // The founders' price while founders' places are open (checkout applies the coupon only then too).
  const founding = (account.member?.foundersLeft ?? 0) > 0;
  const [choice, setChoice] = useState<Choice>("yearly");
  const [asked, setAsked] = useState(false);
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    dialog.current?.focus();
    track("paywall_shown", { reason });
  }, [reason]);
  const plans: { id: Choice; title: string; price: string; note: string; badge?: string }[] = [
    { id: "yearly", title: "Yearly", price: `${symbol} ${amount(PRO_PRICE.yearly)}`, note: `per month · ${symbol} ${amount(PRO_PRICE.yearly * 12)} billed yearly`, badge: `Save ${PRO_SAVING}%` },
    { id: "monthly", title: "Monthly", price: `${symbol} ${amount(PRO_PRICE.monthly)}`, note: "per month · cancel anytime" },
    { id: "lifetime", title: "Lifetime", price: `${symbol} ${founding ? lifetime.founders : lifetime.full}`, note: founding ? `once · founders' price (was ${symbol} ${lifetime.full})` : "once · yours for good", badge: founding ? "Founders" : undefined },
  ];
  const label = choice === "lifetime" ? "Get Lifetime" : `Continue with ${choice === "yearly" ? "Yearly" : "Monthly"}`;
  return <dialog ref={dialog} tabIndex={-1} className="paywall" aria-labelledby="paywall-title" onCancel={(event) => { event.preventDefault(); onClose("dismissed"); }}>
    <div className="paywall-card">
      <Fog />
      <header className="paywall-header">
        <span className="paywall-eyebrow">todalo Pro</span>
        <button type="button" className="paywall-close" aria-label="Close" onClick={() => onClose("dismissed")}><X /></button>
      </header>
      <div className="paywall-body">
        <h2 id="paywall-title">{headlines[reason][0]}<span className="paywall-thin">{headlines[reason][1]}</span></h2>
        <ul className="paywall-benefits">
          <li><FolderOpen aria-hidden />Unlimited projects</li>
          <li><CalendarDays aria-hidden />Calendar view and time blocking</li>
          <li><Sparkles aria-hidden />{choice === "lifetime" ? "50% more AI allowance than Pro, every month" : "A monthly AI allowance for Ramble, the Coach and Sprout's voice"}</li>
          {choice === "lifetime" && <li><Forever aria-hidden />Everything in Pro, paid once</li>}
        </ul>
        <div className="paywall-plans" role="radiogroup" aria-label="Plan">
          {plans.map(plan => <button key={plan.id} type="button" role="radio" aria-checked={choice === plan.id}
            onClick={() => { nativeFeedback.play("tabChanged"); setChoice(plan.id); setAsked(false); }}>
            <span className="paywall-plan-mark" aria-hidden />
            <span className="paywall-plan-text">
              <span className="paywall-plan-title">{plan.title}{plan.badge && <span className="paywall-plan-badge">{plan.badge}</span>}</span>
              <small>{plan.note}</small>
            </span>
            <span className="paywall-plan-price">{plan.price}</span>
          </button>)}
        </div>
        {asked && <p className="paywall-soon" role="status">Purchases open very soon. We'll let you know the moment Pro is ready.</p>}
      </div>
      <footer className="paywall-footer">
        <button type="button" className="paywall-cta" disabled={opening} onClick={async () => {
          nativeFeedback.play("press"); track("paywall_cta", { reason, choice });
          setOpening(true);
          // Stripe's page replaces the app on success; otherwise purchases aren't open here yet.
          if (!await openStripe("checkout", { choice, currency })) { setAsked(true); setOpening(false); }
        }}>{opening ? "Opening checkout…" : label}</button>
        <button type="button" className="paywall-later" onClick={() => onClose("not_now")}>Not now</button>
        {onTrial && <button type="button" className="paywall-later" onClick={onTrial}>Try Pro free for {TRIAL_DAYS} days</button>}
        <p className="paywall-fine">
          {choice === "lifetime" ? "One payment, no subscription." : choice === "yearly"
            ? "Renews yearly until cancelled. We email you a week before each renewal, with the amount. Cancel anytime."
            : "Renews monthly until cancelled. Cancel anytime."}{" "}
          <button type="button" onClick={() => openLegal("terms")}>Terms</button> · <button type="button" onClick={() => openLegal("privacy")}>Privacy</button>
        </p>
      </footer>
    </div>
  </dialog>;
}

/** The onboarding's fog (the landing footer's shader, as its Backdrop sets it up) rising behind the plans; inverted in dark mode. */
export function Fog() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const params = { ...footerShaderDefaults, height: 0, edge: 0.78, softness: 0.3, scale: 1.6, pull: 0.5, radius: 220, grain: 0.6, invert: 0 };
    return mountFooterShader(canvas.current!, () => { params.invert = root.classList.contains("dark") ? 1 : 0; return params; });
  }, []);
  return <div className="paywall-fog" aria-hidden><canvas ref={canvas} /></div>;
}
