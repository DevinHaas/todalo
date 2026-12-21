"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FOUNDING_MEMBERS } from "@todalo/server/founders";
import { MembershipCard } from "./membership-card";

/** After Pricing: every member's badge, grown from their member number. `initial` is the number the next sign-up gets;
 *  the Founding member mark is for Lifetime buyers at the founders' price, `foundersLeft` of them still open (null: unknown). */
export function Membership({ next: initial, foundersLeft: left }: { next: number; foundersLeft: number | null }) {
  const next = useNextMember(initial);
  const open = left === null || left > 0;
  const number = `#${String(next).padStart(4, "0")}`;
  return (
    <section id="membership" aria-labelledby="membership-title" className="relative mx-auto w-full max-w-6xl scroll-mt-6 px-6 pb-24 md:pb-36">
      <div className="grid items-center gap-14 md:grid-cols-[1fr_auto] md:gap-20">
        <div className="landing-reveal max-w-xl">
          <p className="text-[12px] font-medium uppercase tracking-[0.14em] text-foreground/45">Membership</p>
          <h2 id="membership-title" className="mt-4 font-display text-[clamp(2.4rem,5vw,4.25rem)] leading-[0.77] tracking-[-0.01em]">
            <span className="block font-black">Every member</span>
            <span className="block font-thin">gets a tree.</span>
          </h2>
          <p className="mt-6 max-w-md text-[15px] leading-relaxed text-foreground/60">
            When you join, Todalo grows a bonsai from your member number. No two are alike, and yours never changes.
            {open && ` The first ${FOUNDING_MEMBERS} to buy Lifetime also carry the Founding member mark.`}
          </p>
          <p className="mt-6 text-[13px] text-foreground/50">
            {number} is next{left ? ` · ${left} founding ${left === 1 ? "spot" : "spots"} left` : ""}
          </p>
          <Link href="/login?mode=signup" className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-foreground px-5 py-2.5 text-[14px] font-medium text-background transition-opacity hover:opacity-85">
            Get your unique tree <ArrowRight className="size-3.5" />
          </Link>
        </div>
        {/* the soft reveal: landing-reveal blurs while it runs, and any filter on an ancestor flattens the card's 3D tilt in WebKit */}
        <div className="landing-reveal-soft flex justify-center">
          <MembershipCard member={next} founding={false} />
        </div>
      </div>
    </section>
  );
}

// ponytail: polls every 30 s while the tab is visible, which catches sign-ups from the site and
// the app alike; push it (SSE) if the tree must change the instant someone joins.
function useNextMember(initial: number) {
  const [next, setNext] = useState(initial);
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/members/next", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (typeof d?.next === "number") setNext(d.next); }).catch(() => {});
    };
    const timer = setInterval(check, 30_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, []);
  return next;
}
