// todalo Pro's paywall in the onboarding's look (paper, ink, todalo red, Sanela, the footer shader's fog), the
// landing page's plans and prices (packages/server/src/plans.ts), and what Pro adds.
// Shown after onboarding, from Settings › Account, and when a Pro feature is tapped
// while Free's limits are enforced (Membership.enforced, PREMIUM_ENFORCED on the API).
// Buying comes next (StoreKit on iOS/Mac, Stripe on the web): the button says so.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { footerShaderDefaults, mountFooterShader } from "../../web/components/landing/footer-shader";
import { CalendarDays, FolderOpen, Infinity as Forever, Sparkles, X } from "lucide-react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Account } from "./session";
import { nativeFeedback } from "./feedback";
import { track } from "./monitoring";
import { CURRENCY_SYMBOL, FREE_PROJECTS, LIFETIME_PRICE, PRO_PRICE, PRO_SAVING, amount, isPaid, localCurrency, type Plan } from "../../../packages/server/src/plans";

export type PaywallReason = "onboarding" | "settings" | "projects" | "calendar";
const OPEN = "todalo:paywall";

// The signed-in account's plan, for gates outside React (display.set, project dialogs).
let current: { plan: Plan; enforced: boolean } = { plan: "free", enforced: false };
/** True when Free's limits apply to this account: the gate opens the paywall instead. */
export const proLocked = () => current.enforced && !isPaid(current.plan);
/** The same, from the account itself: for render-time reads (a saved calendar layout), which run before Paywall sets `current`. */
export const planLocked = (member: Account["member"]) => (member?.enforced ?? false) && !isPaid(member?.plan ?? "free");
export const openPaywall = (reason: PaywallReason) => window.dispatchEvent(new CustomEvent(OPEN, { detail: reason }));
/** A Pro feature was tapped: shows the paywall and answers true when the action must stop. */
export function blockedByPlan(reason: PaywallReason) {
  if (!proLocked()) return false;
  openPaywall(reason);
  return true;
}
export const projectLimitReached = (activeProjects: number) => proLocked() && activeProjects >= FREE_PROJECTS;

/** Bold line, then the thin one: the onboarding's two-weight Sanela titles. */
const headlines: Record<PaywallReason, [string, string]> = {
  onboarding: ["Plan every hour,", "not just the list"],
  settings: ["Upgrade to", "todalo Pro"],
  projects: [`Free holds ${FREE_PROJECTS} projects.`, "Pro holds them all."],
  calendar: ["The calendar", "is part of Pro"],
};
type Choice = "yearly" | "monthly" | "lifetime";
/** Native: Rust opens the fixed page in the browser (help.rs open_legal). */
const openLegal = (page: "terms" | "privacy") => isTauri() ? void invoke("open_legal", { page }) : void window.open(`https://todalo.app/${page}`, "_blank", "noopener");

/** Mounted once beside Onboarding: keeps the plan for the gates and shows the paywall when asked. */
export function Paywall({ account }: { account: Account }) {
  const plan = account.member?.plan ?? "free";
  const enforced = account.member?.enforced ?? false;
  current = { plan, enforced };
  const [reason, setReason] = useState<PaywallReason | null>(null);
  useEffect(() => {
    const open = (event: Event) => setReason((event as CustomEvent<PaywallReason>).detail);
    window.addEventListener(OPEN, open);
    return () => window.removeEventListener(OPEN, open);
  }, []);
  // Pro already: nothing to sell (Settings shows the plan instead).
  if (!reason || isPaid(plan)) return null;
  return <PaywallSheet account={account} reason={reason} onClose={(outcome) => { track("paywall_closed", { reason, outcome }); setReason(null); }} />;
}

function PaywallSheet({ account, reason, onClose }: { account: Account; reason: PaywallReason; onClose: (outcome: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const currency = useSyncExternalStore(() => () => {}, () => localCurrency(), () => "CHF" as const);
  const symbol = CURRENCY_SYMBOL[currency];
  const lifetime = LIFETIME_PRICE[currency];
  const founding = account.member?.founding ?? false;
  const [choice, setChoice] = useState<Choice>("yearly");
  const [asked, setAsked] = useState(false);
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
        <button type="button" className="paywall-cta" onClick={() => { nativeFeedback.play("press"); setAsked(true); track("paywall_cta", { reason, choice }); }}>{label}</button>
        <button type="button" className="paywall-later" onClick={() => onClose("not_now")}>Not now</button>
        <p className="paywall-fine">
          {choice === "lifetime" ? "One payment, no subscription." : "Renews automatically until cancelled. Cancel anytime."}{" "}
          <button type="button" onClick={() => openLegal("terms")}>Terms</button> · <button type="button" onClick={() => openLegal("privacy")}>Privacy</button>
        </p>
      </footer>
    </div>
  </dialog>;
}

/** The onboarding's fog (the landing footer's shader, as its Backdrop sets it up) rising behind the plans; inverted in dark mode. */
function Fog() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const params = { ...footerShaderDefaults, height: 0, edge: 0.78, softness: 0.3, scale: 1.6, pull: 0.5, radius: 220, grain: 0.6, invert: 0 };
    return mountFooterShader(canvas.current!, () => { params.invert = root.classList.contains("dark") ? 1 : 0; return params; });
  }, []);
  return <div className="paywall-fog" aria-hidden><canvas ref={canvas} /></div>;
}
