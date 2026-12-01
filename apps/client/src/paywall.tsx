// todalo Pro's paywall (Duolingo-style): the member's own tree as the hero, the
// landing page's plans and prices (packages/server/src/plans.ts), and what Pro adds.
// Shown after onboarding, from Settings › Account, and when a Pro feature is tapped
// while Free's limits are enforced (Membership.enforced, PREMIUM_ENFORCED on the API).
// Buying comes next (StoreKit on iOS/Mac, Stripe on the web): the button says so.
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CalendarDays, Check, FolderOpen, Infinity as Forever, X } from "lucide-react";
import { Sprout, onBrand } from "./sprout-face";
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Account } from "./session";
import { nativeFeedback } from "./feedback";
import { track } from "./monitoring";
import { CURRENCY_SYMBOL, FREE_PROJECTS, LIFETIME_PRICE, PRO_PRICE, isPaid, localCurrency, type Plan } from "../../../packages/server/src/plans";

export type PaywallReason = "onboarding" | "settings" | "projects" | "calendar";
const OPEN = "todalo:paywall";

// The signed-in account's plan, for gates outside React (display.set, project dialogs).
let current: { plan: Plan; enforced: boolean } = { plan: "free", enforced: false };
/** True when Free's limits apply to this account: the gate opens the paywall instead. */
export const proLocked = () => current.enforced && !isPaid(current.plan);
export const openPaywall = (reason: PaywallReason) => window.dispatchEvent(new CustomEvent(OPEN, { detail: reason }));
/** A Pro feature was tapped: shows the paywall and answers true when the action must stop. */
export function blockedByPlan(reason: PaywallReason) {
  if (!proLocked()) return false;
  openPaywall(reason);
  return true;
}
export const projectLimitReached = (activeProjects: number) => proLocked() && activeProjects >= FREE_PROJECTS;

// The member card brings three.js: its own chunk, loaded when the paywall opens.
const MemberTree = lazy(() => import("@todalo/badge").then(({ BadgeCard, badgeSceneDefaults }) => ({
  default: ({ member, name, since, founding }: { member: number; name: string; since: string; founding: boolean }) =>
    <BadgeCard member={member} name={name} since={since} founding={founding} logo="/todalo-logo.svg" params={badgeSceneDefaults} width="100%" />,
})));

const headlines: Record<PaywallReason, string> = {
  onboarding: "Plan every hour, not just the list",
  settings: "Upgrade to todalo Pro",
  projects: `Free holds ${FREE_PROJECTS} projects. Pro holds them all.`,
  calendar: "The calendar is part of Pro",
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
  const member = account.member;
  const lifetime = LIFETIME_PRICE[currency];
  const founding = member?.founding ?? false;
  const [choice, setChoice] = useState<Choice>("yearly");
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    dialog.current?.focus();
    track("paywall_shown", { reason });
  }, [reason]);
  const plans: { id: Choice; title: string; price: string; note: string; badge?: string }[] = [
    { id: "yearly", title: "Yearly", price: `${symbol} ${PRO_PRICE.yearly}`, note: `per month · ${symbol} ${PRO_PRICE.yearly * 12} billed yearly`, badge: "Save 33%" },
    { id: "monthly", title: "Monthly", price: `${symbol} ${PRO_PRICE.monthly}`, note: "per month · cancel anytime" },
    { id: "lifetime", title: "Lifetime", price: `${symbol} ${founding ? lifetime.founders : lifetime.full}`, note: founding ? `once · founders' price (was ${symbol} ${lifetime.full})` : "once · yours for good", badge: founding ? "Founders" : undefined },
  ];
  const label = choice === "lifetime" ? "Get Lifetime" : `Continue with ${choice === "yearly" ? "Yearly" : "Monthly"}`;
  return <dialog ref={dialog} tabIndex={-1} className="paywall" aria-labelledby="paywall-title" onCancel={(event) => { event.preventDefault(); onClose("dismissed"); }}>
    <div className="paywall-card">
      <div className="paywall-hero">
        <button type="button" className="paywall-close" aria-label="Not now" onClick={() => onClose("dismissed")}><X /></button>
        <span className="paywall-chip">PRO</span>
        <div className="paywall-stars" aria-hidden>{Array.from({ length: 14 }, (_, index) => <i key={index} />)}</div>
        {member ? <div className="paywall-tree" aria-hidden>
          <Suspense fallback={<div className="paywall-tree-placeholder" />}>
            <MemberTree member={member.number} name={account.user.name} since={member.since} founding={founding} />
          </Suspense>
        </div> : <div className="paywall-orb" aria-hidden><Sprout size={60} style={onBrand} /></div>}
        <div className="paywall-clouds" aria-hidden />
      </div>
      <div className="paywall-body">
        <h2 id="paywall-title">{headlines[reason]}</h2>
        <ul className="paywall-benefits">
          <li><span><FolderOpen /></span>Unlimited projects</li>
          <li><span><CalendarDays /></span>Calendar view and time blocking</li>
          <li><span><Sprout size={16} still /></span>The full AI allowance for Ramble and the Coach</li>
          {choice === "lifetime" && <li><span><Forever /></span>Everything in Pro, paid once</li>}
        </ul>
        <div className="paywall-plans" role="radiogroup" aria-label="Plan">
          {plans.map(plan => <button key={plan.id} type="button" role="radio" aria-checked={choice === plan.id}
            onClick={() => { nativeFeedback.play("tabChanged"); setChoice(plan.id); setAsked(false); }}>
            <span className="paywall-plan-mark" aria-hidden>{choice === plan.id && <Check />}</span>
            <span className="paywall-plan-text"><strong>{plan.title}</strong><small>{plan.note}</small></span>
            <span className="paywall-plan-price">{plan.price}</span>
            {plan.badge && <span className="paywall-plan-badge">{plan.badge}</span>}
          </button>)}
        </div>
        {asked && <p className="paywall-soon" role="status">Purchases open very soon. We'll let you know the moment Pro is ready.</p>}
        <button type="button" className="paywall-cta" onClick={() => { nativeFeedback.play("press"); setAsked(true); track("paywall_cta", { reason, choice }); }}>{label}</button>
        <button type="button" className="paywall-later" onClick={() => onClose("not_now")}>Not now</button>
        <p className="paywall-fine">
          {choice === "lifetime" ? "One payment, no subscription." : "Renews automatically until cancelled. Cancel anytime."}{" "}
          <button type="button" onClick={() => openLegal("terms")}>Terms</button> · <button type="button" onClick={() => openLegal("privacy")}>Privacy</button>
        </p>
      </div>
    </div>
  </dialog>;
}
