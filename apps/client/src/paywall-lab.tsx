// Paywall lab (paywall.html): the paywall with a sample Free account, for design review without signing in.
// ?reason=calendar|projects|settings|onboarding picks the headline; ?founding=1 shows the founders' Lifetime price.
import "@fontsource-variable/geist";
import "./ui/styles.css";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Paywall, openPaywall, type PaywallReason } from "./paywall";

const params = new URLSearchParams(location.search);
const account = { user: { id: "lab", name: "Sam Lab", email: "sam@example.com", image: null, emailVerified: true }, expiresAt: "2099-01-01",
  member: { number: 42, since: "2026-11-01", founding: params.has("founding"), plan: "free" as const, enforced: true } };

function Lab() {
  useEffect(() => { openPaywall((params.get("reason") ?? "calendar") as PaywallReason); }, []);
  return <><button type="button" className="button" style={{ margin: "2rem" }} onClick={() => openPaywall("calendar")}>Open paywall</button><Paywall account={account} /></>;
}
createRoot(document.getElementById("root")!).render(<Lab />);
