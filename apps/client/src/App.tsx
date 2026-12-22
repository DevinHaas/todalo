import { lazy, Suspense, useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { session } from "./runtime";
import { GoogleButton } from "./google";
import { Shell, TaskScreen, TodayScreen } from "./shell";
import type { Account } from "./session";
import { RambleScreen } from "./ramble-screen";
import { UpcomingScreen } from "./schedule-screens";
import { ProjectScreen, ProjectsScreen } from "./project-screens";
import { GoalScreen, PastSeasonScreen, SeasonScreen } from "./goal-screens";
import { FilterScreen, InboxScreen, LabelScreen, MetadataScreen } from "./metadata-screens";
import { ComposerChoicesProvider, SmartDatesProvider } from "./settings-screen";
import { ReportingScreen, SearchScreen } from "./search-screens";
import { Onboarding } from "./onboarding-screen";
import { BadgesScreen, ProfileScreen } from "./profile-screen";
import { Fog, Paywall } from "./paywall";
import { isSettingsPath, legacySettingsPath, settingsBackground } from "./settings-nav";
import { requestPasswordReset, resetPassword } from "./transport";
import { AccountTransportError } from "./errors";

// Rarely opened and heavy (Settings' badge card brings three.js): their own chunks, loaded on first open.
const SettingsDialog = lazy(() => import("./settings-dialog").then(module => ({ default: module.SettingsDialog })));
const UiGallery = lazy(() => import("./ui-gallery").then(module => ({ default: module.UiGallery })));

export default function App() {
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  // todalo.app's "Get started" links here with ?mode=signup.
  const [mode, setMode] = useState<"signIn" | "signUp" | "forgot">(() => new URLSearchParams(window.location.search).get("mode") === "signup" ? "signUp" : "signIn");
  const [resetSent, setResetSent] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    void session.refresh();
    void session.resumeGoogle();
    const refresh = () => { if (document.visibilityState === "visible") void session.refresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  useEffect(() => { if (state.account) setPassword(""); }, [state.account]);
  useEffect(() => {
    if (!state.account) return;
    const remaining = new Date(state.account.expiresAt).getTime() - Date.now();
    const timer = window.setTimeout(() => void session.refresh(), Math.max(0, Math.min(remaining + 100, 2_147_483_647)));
    return () => window.clearTimeout(timer);
  }, [state.account]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    if (mode === "forgot") {
      setResetError(null);
      try { await requestPasswordReset(email); setResetSent(true); }
      catch (error) { setResetError(error instanceof AccountTransportError ? error.message : "The reset email could not be sent. Try again."); }
    } else await session.authenticate(mode, { name, email, password });
    setPending(false);
  }
  function switchMode(next: typeof mode) { session.clearError(); setResetSent(false); setResetError(null); setMode(next); }

  // The emailed reset link opens here (browser client), signed in or not.
  const resetToken = window.location.pathname === "/reset-password" ? new URLSearchParams(window.location.search).get("token") : null;
  if (resetToken) return <ResetPassword token={resetToken} />;

  // Signed-out screens leave the URL untouched, so a requested route opens after sign-in.
  if (state.status === "signed-in" && state.account) {
    const account = state.account;
    return <BrowserRouter><SmartDatesProvider userId={account.user.id}><ComposerChoicesProvider userId={account.user.id} owner={account.user}>
      <SignedIn account={account} error={state.error} />
    </ComposerChoicesProvider></SmartDatesProvider></BrowserRouter>;
  }

  // Same markup as index.html's boot splash, so launch → account load is one continuous animation.
  if (state.status === "loading") return <div className="boot" role="status" aria-label="Loading your account"><img src="/bonsai-loader.svg" alt="" /></div>;

  if (state.status === "error") return <AuthCard title="Account unavailable">
    <p role="alert">{state.error}</p>
    <button onClick={() => void session.refresh()}>Try again</button>
  </AuthCard>;

  if (mode === "forgot") return <AuthCard title="Reset your password" subtitle={resetSent ? `If ${email} has a todalo account, a reset link is on its way. It works for one hour.` : "Enter your email and we'll send you a link to choose a new password."} busy={pending}>
      {!resetSent && <form onSubmit={submit}>
        <label><span className="sr-only">Email</span><input name="email" placeholder="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={pending}/></label>
        {resetError && <p className="error" role="alert">{resetError}</p>}
        <button type="submit" disabled={pending}>{pending ? "Please wait…" : "Send reset link"}</button>
      </form>}
      <p className="switch-mode"><button className="text-button" disabled={pending} onClick={() => switchMode("signIn")}>Back to sign in</button></p>
  </AuthCard>;

  return <AuthCard title={mode === "signIn" ? "Welcome back" : "Create an account"} subtitle={mode === "signIn" ? "Sign in to todalo." : "Start organizing your tasks with todalo."} busy={pending}>
      <GoogleButton intent="sign-in" disabled={pending} />
      <p className="auth-or" aria-hidden>or</p>
      <form onSubmit={submit}>
        {mode === "signUp" && <label><span className="sr-only">Name</span><input name="name" placeholder="Name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required disabled={pending}/></label>}
        <label><span className="sr-only">Email</span><input name="email" placeholder="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={pending}/></label>
        <label><span className="sr-only">Password</span><input name="password" placeholder="Password" type="password" autoComplete={mode === "signIn" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required disabled={pending}/></label>
        {mode === "signIn" && <button type="button" className="text-button forgot" disabled={pending} onClick={() => switchMode("forgot")}>Forgot password?</button>}
        {state.error && <p className="error" role="alert">{state.error}</p>}
        <button type="submit" disabled={pending}>{pending ? "Please wait…" : mode === "signIn" ? "Sign in" : "Sign up"}</button>
      </form>
      <p className="switch-mode">{mode === "signIn" ? "Don't have an account? " : "Already have an account? "}<button className="text-button" disabled={pending} onClick={() => switchMode(mode === "signIn" ? "signUp" : "signIn")}>{mode === "signIn" ? "Sign up" : "Sign in"}</button></p>
  </AuthCard>;
}

/** Signed-out card: the landing's paper and fog behind, a grain header with the falling-leaf bonsai, then the form. */
function AuthCard({ title, subtitle, busy = false, children }: { title: string; subtitle?: string; busy?: boolean; children: ReactNode }) {
  return <main className="centered auth-page"><Fog /><section className="account-panel" aria-busy={busy}>
    <header className="auth-hero"><img className="auth-logo" src="/bonsai-loader.svg" alt="" /><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</header>
    <div className="auth-body">{children}</div>
  </section></main>;
}

/** The emailed link's screen: choose a new password, then sign in again (every device was signed out). */
function ResetPassword({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try { await resetPassword(token, password); setDone(true); }
    catch (error) { setError(error instanceof AccountTransportError ? error.message : "Your password could not be changed. Try again."); }
    setPending(false);
  }
  return <AuthCard title={done ? "Password changed" : "Choose a new password"} subtitle={done ? "Sign in with your new password on each of your devices." : "At least 8 characters."} busy={pending}>
    {done ? <button onClick={() => window.location.replace("/")}>Sign in</button> : <form onSubmit={submit}>
      <label><span className="sr-only">New password</span><input name="password" placeholder="New password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} maxLength={128} required disabled={pending}/></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={pending}>{pending ? "Please wait…" : "Change password"}</button>
    </form>}
  </AuthCard>;
}

/** The app's screens; `/settings/*` opens the settings modal over the screen it came from. */
function SignedIn({ account, error }: { account: Account; error: string | null }) {
  const location = useLocation();
  const settings = isSettingsPath(location.pathname);
  return <>
    <Routes location={settings ? settingsBackground(location) : location}>
      <Route element={<Shell account={account} />}>
        <Route path="/inbox" element={<InboxScreen account={account} />} />
        <Route path="/today" element={<TodayScreen account={account} />} />
        <Route path="/upcoming" element={<UpcomingScreen account={account} />} />
        <Route path="/tasks/:id" element={<TaskScreen />} />
        <Route path="/goals/:id" element={<GoalScreen account={account} />} />
        <Route path="/season" element={<SeasonScreen account={account} />} />
        <Route path="/profile" element={<ProfileScreen account={account} />} />
        <Route path="/profile/badges" element={<BadgesScreen account={account} />} />
        <Route path="/season/:id" element={<PastSeasonScreen account={account} />} />
        <Route path="/projects" element={<ProjectsScreen account={account} />} />
        <Route path="/projects/:id" element={<ProjectScreen account={account} />} />
        <Route path="/labels" element={<MetadataScreen account={account} />} />
        <Route path="/labels/:id" element={<LabelScreen account={account} />} />
        <Route path="/filters" element={<MetadataScreen account={account} />} />
        <Route path="/filters/:id" element={<FilterScreen account={account} />} />
        {/* Legacy /account (and its #import, #keyboard-shortcuts anchors) is now Settings. */}
        <Route path="/account" element={<Navigate to={legacySettingsPath(location.hash)} replace />} />
        <Route path="/ramble" element={<RambleScreen />} />
        <Route path="/search" element={<SearchScreen account={account} />} />
        <Route path="/reporting" element={<ReportingScreen account={account} />} />
        <Route path="/ui" element={<Suspense fallback={null}><UiGallery /></Suspense>} />
        {/* /home and unknown routes redirect to Today. */}
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Route>
    </Routes>
    {settings && <Routes>
      <Route path="/settings/:section?" element={<Suspense fallback={null}><SettingsDialog account={account} error={error} /></Suspense>} />
      <Route path="*" element={null} />
    </Routes>}
    <Onboarding account={account} />
    <Paywall account={account} />
  </>;
}
