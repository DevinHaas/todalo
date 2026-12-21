// Paywall lab (paywall.html): the paywall with a sample Free account, for design review without signing in.
// ?reason=calendar|projects|settings|onboarding|voice|weekly picks the headline; ?founding=1 shows the founders' Lifetime price;
// ?used=1 is an account whose trial is spent (the plans instead of the trial offer).
import "@fontsource-variable/geist";
import "./ui/styles.css";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Paywall, openPaywall, type PaywallReason } from "./paywall";

const params = new URLSearchParams(location.search);
const account = { user: { id: "lab", name: "Sam Lab", email: "sam@example.com", image: null, emailVerified: true }, expiresAt: "2099-01-01",
  member: { number: 42, since: "2026-11-01", founding: false, foundersLeft: params.has("founding") ? 37 : 0, plan: "free" as const, enforced: true,
    trialEndsAt: params.has("used") ? "2026-01-01T00:00:00.000Z" : null, trialOfferAt: null } };

function Lab() {
  useEffect(() => { openPaywall((params.get("reason") ?? "calendar") as PaywallReason); }, []);
  return <><button type="button" className="button" style={{ margin: "2rem" }} onClick={() => openPaywall("calendar")}>Open paywall</button><Paywall account={account} /></>;
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient()}><Lab /></QueryClientProvider>);
