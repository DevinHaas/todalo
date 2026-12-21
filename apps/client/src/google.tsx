import { useSyncExternalStore } from "react";
import type { GoogleIntent } from "./session";
import { session } from "./runtime";

/** Google sign-in or linking through the system browser, with a cancel while it is open. */
export function GoogleButton({ intent, disabled }: { intent: GoogleIntent; disabled?: boolean }) {
  const waiting = useSyncExternalStore(session.subscribe, session.getGooglePending);
  const error = useSyncExternalStore(session.subscribe, session.getGoogleError);
  if (waiting) return <p className="switch-mode" role="status">Continue in your browser, then return to todalo. <button className="text-button" onClick={() => void session.cancelGoogle()}>Cancel</button></p>;
  return <>
    {error && <p className="error" role="alert">{error}</p>}
    <button type="button" className={intent === "link" ? "button outline small" : "google-button"} disabled={disabled} onClick={() => void session.continueWithGoogle(intent)}>{intent === "link" ? "Link another Google account" : <><GoogleG />Continue with Google</>}</button>
  </>;
}

const GoogleG = () => <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden>
  <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z" />
  <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.2 5.6c4.2-3.9 7.1-9.7 7.1-17.1z" />
  <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z" />
  <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.2-5.6c-2 1.4-4.7 2.3-8.7 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
</svg>;
