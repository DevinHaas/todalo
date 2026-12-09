// The 30-day Pro trial (no card, once per account), full screen in the paywall's paper and fog.
// Paywall shows it instead of the plans while the trial is unused: when a Pro feature is tapped,
// and once a week at a random moment of a session (useWeeklyTrialOffer).
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarDays, FolderOpen, Mic, Sparkles, X } from "lucide-react";
import type { Account } from "./session";
import { nativeFeedback } from "./feedback";
import { track } from "./monitoring";
import { Fog, type PaywallReason } from "./paywall";
import { TRIAL_DAYS, trialEligible } from "../../../packages/server/src/plans";

const WEEK = 7 * 24 * 60 * 60 * 1000;
// Lazy: the gates import paywall.tsx from modules that tests load without a window.
const refreshAccount = () => import("./runtime").then(({ session }) => session.refresh());


// Native: fixed Rust commands with the Keychain token. Web: the cookie session, origin-checked by the API.
async function post(command: "start_trial" | "trial_offer_seen", path: string) {
  if (isTauri()) { await invoke(command); return; }
  const response = await fetch(path, { method: "POST", credentials: "same-origin" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

/**
 * Once a week, while Free's limits apply and the trial is unused: one timer per session at a random
 * 2 to 20 minutes, shown only when the app is in front and nothing else is open.
 * ponytail: the week is counted from the last offer the server saw (trialOfferAt), not per device.
 */
export function useWeeklyTrialOffer(member: Account["member"], show: () => void) {
  const due = trialEligible(member) && (member?.enforced ?? false)
    && (!member?.trialOfferAt || Date.now() - Date.parse(member.trialOfferAt) >= WEEK);
  const latest = useRef(show);
  latest.current = show;
  useEffect(() => {
    if (!due) return;
    let timer = 0;
    const attempt = (delay: number) => {
      timer = window.setTimeout(() => {
        if (document.visibilityState !== "visible" || document.querySelector("dialog[open], .ob-stage")) attempt(60_000);
        else latest.current();
      }, delay);
    };
    attempt((2 + Math.random() * 18) * 60_000);
    return () => window.clearTimeout(timer);
  }, [due]);
}

const headlines: Partial<Record<PaywallReason, [string, string]>> = {
  projects: ["More projects?", `Try Pro free for ${TRIAL_DAYS} days`],
  calendar: ["The calendar is Pro.", `Try it free for ${TRIAL_DAYS} days`],
  voice: ["Talk it through with Sprout.", `Free for ${TRIAL_DAYS} days with Pro`],
};

export function TrialSheet({ account, reason, onClose, onPlans }: {
  account: Account; reason: PaywallReason; onClose: (outcome: string) => void; onPlans: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const queries = useQueryClient();
  const [state, setState] = useState<"offer" | "starting" | "started" | "failed">("offer");
  const ends = new Date(Date.now() + TRIAL_DAYS * 864e5).toLocaleDateString(undefined, { day: "numeric", month: "long" });
  const [bold, thin] = headlines[reason] ?? ["Try todalo Pro", `free for ${TRIAL_DAYS} days`];
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    dialog.current?.focus();
    track("trial_offer_shown", { reason });
    post("trial_offer_seen", "/api/v1/account/trial-offer").catch(() => { /* only spaces out the weekly offer */ });
  }, [reason]);
  async function start() {
    nativeFeedback.play("press");
    setState("starting");
    try {
      await post("start_trial", "/api/v1/account/trial");
      track("trial_started", { reason });
      setState("started");
    } catch {
      setState("failed");
      // Already used elsewhere: the reread account turns this into the plans sheet.
      void refreshAccount();
    }
  }
  function close(outcome: string) {
    if (state === "started") {
      void refreshAccount();
      void queries.invalidateQueries({ queryKey: ["user", account.user.id, "voice"] });
    }
    onClose(outcome);
  }
  return <dialog ref={dialog} tabIndex={-1} className="paywall trial" aria-labelledby="trial-title" onCancel={(event) => { event.preventDefault(); close("dismissed"); }}>
    <div className="paywall-card trial-page">
      <Fog />
      <header className="paywall-header">
        <span className="paywall-eyebrow">todalo Pro · {TRIAL_DAYS} days free</span>
        <button type="button" className="paywall-close" aria-label="Close" onClick={() => close("dismissed")}><X /></button>
      </header>
      {state === "started" ? <div className="trial-column">
        <h2 id="trial-title">Pro is on.<span className="paywall-thin">Until {ends}.</span></h2>
        <p className="trial-lede">Everything in Pro is open now. On {ends} your account goes back to Free on its own. We'll email you a week before and again just before it ends. Nothing to cancel, nothing charged.</p>
        <div className="trial-actions">
          <button type="button" className="paywall-cta" autoFocus onClick={() => close("started")}>Start planning</button>
        </div>
      </div> : <div className="trial-column">
        <h2 id="trial-title">{bold}<span className="paywall-thin">{thin}</span></h2>
        <ul className="paywall-benefits">
          <li><FolderOpen aria-hidden />Unlimited projects</li>
          <li><CalendarDays aria-hidden />Calendar view and time blocking</li>
          <li><Sparkles aria-hidden />Ramble and the Coach on our AI, no keys needed</li>
          <li><Mic aria-hidden />Sprout's voice in the Evening review</li>
        </ul>
        <ol className="trial-steps" aria-label="How the trial works">
          <li><strong>Today</strong><span>Everything in Pro unlocks.</span></li>
          <li><strong>Day {TRIAL_DAYS - 7}</strong><span>We email you a reminder, and again the day before it ends.</span></li>
          <li><strong>Day {TRIAL_DAYS}</strong><span>Back to Free on its own. No card, no charge.</span></li>
        </ol>
        {state === "failed" && <p className="paywall-soon" role="alert">The trial couldn't start. Check your connection and try again.</p>}
        <div className="trial-actions">
          <button type="button" className="paywall-cta" disabled={state === "starting"} onClick={() => void start()}>
            {state === "starting" ? "Starting…" : "Start my free trial"}
          </button>
          <button type="button" className="paywall-later" onClick={() => close("not_now")}>Not now</button>
          <p className="paywall-fine">No card needed, and we'll email you before it ends. <button type="button" onClick={() => { track("trial_offer_plans", { reason }); onPlans(); }}>See plans</button></p>
        </div>
      </div>}
    </div>
  </dialog>;
}
