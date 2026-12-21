import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams, type To } from "react-router";
import { Blocks, Camera, CalendarDays, Check, Sunrise, ChevronLeft, ChevronRight, FlaskConical, Gift, Keyboard, LogOut, MessageSquare, PanelLeft, Palette, Search, Settings, UserRound, X } from "lucide-react";
import { Sprout } from "./sprout-face";
import type { Account } from "./session";
import { session } from "./runtime";
import { haptics, hapticsSupported } from "./feedback";
import { legacyHash, legacySettingsPath, searchSettings, sectionName, settingsBackground, settingsSections, type SettingsSection } from "./settings-nav";
import { AppearanceSettingsScreen, SidebarSettingsScreen } from "./personalization-screens";
import { SmartDatesSettingScreen } from "./settings-screen";
import { GoalsHiddenSettingScreen } from "./goal-screens";
import { SettingSwitch } from "./settings-views";
import { todayDone } from "./tasks";
import { openSetup } from "./onboarding";
import { openPaywall, openStripe } from "./paywall";
import { isTauri } from "@tauri-apps/api/core";
import { isPaid } from "../../../packages/server/src/plans";
import { CalendarSettingsScreen } from "./calendar-screens";
import { ShortcutSettingsScreen } from "./keyboard-screens";
import { ImportSettingsScreen } from "./import-screen";
import { AgentSettingsScreen } from "./agent-screen";
import { RitualSettingsScreen } from "./ritual-screens";
import { CoachSettingsScreen } from "./coach-screens";
import { BadgeCard, badgeSceneDefaults } from "@todalo/badge";
import { useProfilePhoto } from "./profile-photo";
import { playCue, SOUND_CHOICES, sounds, type SoundSlot } from "./sounds";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, Field, FieldDescription, FieldLabel, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui";
import { ReleaseDialog, type ReleaseDialogKind } from "./release-views";
import { appBuild, appVersion } from "./releases";
import { SyncRow, useSyncReload } from "./calendar-screens";
import { openFeedback } from "./feedback-board";
import { usePhone } from "./mobile-nav";
import { useSheetDrag } from "./sheet-drag";
import "./badge-fonts";

const icons: Record<SettingsSection, ReactNode> = {
  account: <UserRound />, general: <Settings />, theme: <Palette />, sidebar: <PanelLeft />, "keyboard-shortcuts": <Keyboard />, rituals: <Sunrise />, coach: <Sprout size={16} still />, calendars: <CalendarDays />, integrations: <Blocks />,
};

function AccountSection({ account }: { account: Account }) {
  const [pending, setPending] = useState(false);
  const photo = useProfilePhoto();
  const { name, email, image } = account.user;
  const member = account.member;
  return <div className="account-settings">
    <section className="account-profile" aria-label="Profile">
      <button type="button" className="account-photo-button" aria-label="Change photo" title="Change photo" disabled={photo.saving} onClick={photo.pick}>
        {image ? <img className="account-photo" src={image} alt="" /> : <span className="account-photo avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
        <span className="account-photo-edit" aria-hidden="true"><Camera /></span>
      </button>
      <input {...photo.input} />
      <div className="account-identity"><span className="account-name">{name}</span><span className="account-email">{email}</span>
        <span className="account-photo-actions">
          <button type="button" className="text-link" disabled={photo.saving} onClick={photo.pick}>{photo.saving ? "Saving photo…" : "Change photo"}</button>
          {image && !photo.saving && <button type="button" className="text-link" onClick={photo.remove}>Remove</button>}
        </span>
        {photo.error && <span className="account-photo-error" role="alert">{photo.error}</span>}
      </div>
      <button type="button" className="button outline" disabled={pending} onClick={async () => { setPending(true); await session.signOut(); setPending(false); }}>{pending ? "Please wait…" : "Log out"}</button>
    </section>
    <section className="account-plan" aria-labelledby="plan-title">
      <div>
        <h3 id="plan-title" className="account-section-title">Plan</h3>
        <p>{member?.plan === "lifetime" ? "todalo Lifetime. Thank you for backing todalo." : member?.plan === "pro" ? (member.trialEndsAt && Date.parse(member.trialEndsAt) > Date.now() ? `todalo Pro, free trial until ${new Date(member.trialEndsAt).toLocaleDateString(undefined, { day: "numeric", month: "long" })}.` : "todalo Pro.") : "Free: seasons, goals and up to 5 projects."}</p>
      </div>
      {!isPaid(member?.plan ?? "free") && <button type="button" className="button" onClick={() => openPaywall("settings")}>Upgrade to Pro</button>}
      {/* Bought on the web: Stripe's portal (card, monthly or yearly, cancel, invoices). Web only, never inside the App Store apps. */}
      {member?.billing && !isTauri() && <button type="button" className="button outline" onClick={() => void openStripe("portal")}>Manage billing</button>}
    </section>
    {member && <section className="account-membership" aria-labelledby="membership-title">
      <h3 id="membership-title" className="account-section-title">Membership</h3>
      <div className="account-membership-body">
        {/* always the light card, like the printed badge; it doesn't follow the app theme */}
        <div className="account-badge"><BadgeCard member={member.number} name={name} since={member.since} founding={member.founding}
          logo="/todalo-logo.svg" params={badgeSceneDefaults} width="100%" /></div>
        <div className="account-member-info">
          <p className="account-member-title">Member #{member.number}</p>
          {member.founding && <p className="account-founding">Founding member: one of the first 100 to buy Lifetime.</p>}
          <dl>
            <div><dt>Joined</dt><dd>{new Date(member.since).toLocaleDateString("en-US", { month: "long", year: "numeric" })}</dd></div>
            <div><dt>Your tree</dt><dd>Grown from your member number. No two are alike, and yours never changes.</dd></div>
          </dl>
        </div>
      </div>
    </section>}
    <DeleteAccount />
  </div>;
}

/** Settings › Account › Delete account (App Store Guideline 5.1.1(v)): the account and all its data, for good. */
function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    // Success signs out, which unmounts this; only a refusal comes back here.
    const refusal = await session.deleteAccount(password || undefined);
    setPending(false);
    setError(refusal);
  };
  return <section className="account-delete" aria-labelledby="delete-account-title">
    <h3 id="delete-account-title" className="account-section-title">Delete account</h3>
    <div className="account-delete-body">
      <p>Delete your account and everything in it. This can’t be undone.</p>
      <button type="button" className="button outline account-delete-open" data-account-action="delete" onClick={() => { setPassword(""); setError(null); setOpen(true); }}>Delete account…</button>
    </div>
    <AlertDialog open={open} onOpenChange={(next) => { if (!pending) setOpen(next); }}>
      <AlertDialogContent>
        <form onSubmit={confirm} className="account-delete-form">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes your account and all your data right away: tasks, projects, goals, seasons and reviews, Coach chats and keys,
              attachments, and your Google Calendar connection. It can’t be undone. Events Todalo already added to your Google Calendar stay there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Field>
            <FieldLabel htmlFor="delete-account-password">Password</FieldLabel>
            <Input id="delete-account-password" type="password" autoComplete="current-password" value={password} disabled={pending} onChange={(event) => setPassword(event.target.value)} />
            <FieldDescription>Only sign in with Google? Leave this empty.</FieldDescription>
          </Field>
          {error && <p className="account-photo-error" role="alert">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction type="submit" variant="destructive" disabled={pending} data-account-action="confirm-delete">{pending ? "Deleting…" : "Delete account"}</AlertDialogAction>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}

/** One sound slot: picking a sound plays it, so the list doubles as a preview. */
function SoundPicker({ slot, title }: { slot: SoundSlot; title: string }) {
  const [choice, setChoice] = useState(() => sounds.choice(slot));
  const items = SOUND_CHOICES[slot].map(({ id, label }) => ({ value: id, label }));
  return <div className="setting-card">
    <span className="setting-title">{title}</span>
    <Select items={items} value={choice} onValueChange={(next) => { if (!next) return; sounds.choose(slot, next as string); setChoice(next as string); playCue(slot); }}>
      <SelectTrigger aria-label={`${title} sound`} size="xl" className="w-60 text-sm"><SelectValue /></SelectTrigger>
      <SelectContent alignItemWithTrigger={false} sideOffset={6} align="end" className="max-h-80">{items.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}

function GeneralSection({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [feel, setFeel] = useState(haptics.enabled);
  const [audible, setAudible] = useState(sounds.enabled);
  const [doneList, setDoneList] = useState(todayDone.enabled);
  return <div className="settings-general">
    <SmartDatesSettingScreen userId={userId} />
    <GoalsHiddenSettingScreen userId={userId} />
    <SettingSwitch title="Done list on Today" hint="Show what you completed today at the end of Today. Reporting lists every completed task either way." checked={doneList}
      onChange={(on) => { todayDone.set(on); setDoneList(on); }} />
    <SettingSwitch title="Sound effects" hint="Soft sounds when you complete a task, open the Coach and use Ramble." checked={audible}
      onChange={(on) => { sounds.set(on); setAudible(on); if (on) playCue("complete"); }} />
    {audible && <>
      <SoundPicker slot="complete" title="Task completed" />
      <SoundPicker slot="coach" title="Coach opens" />
    </>}
    {hapticsSupported && <SettingSwitch title="Haptic feedback" hint="Feel a tap when you complete a task." checked={feel}
      onChange={(on) => { haptics.set(on); setFeel(on); }} />}
    <div className="setting-card">
      <span><span className="setting-title">Onboarding</span><span className="setting-hint">Walk through setup again and restart the Getting started list.</span></span>
      <button type="button" className="button outline" onClick={() => { navigate(settingsBackground(location) ?? "/today"); openSetup(); }}>Replay</button>
    </div>
  </div>;
}


function sectionBody(id: SettingsSection, account: Account): ReactNode {
  const userId = account.user.id;
  switch (id) {
    case "account": return <AccountSection account={account} />;
    case "general": return <GeneralSection userId={userId} />;
    case "theme": return <AppearanceSettingsScreen userId={userId} />;
    case "sidebar": return <SidebarSettingsScreen userId={userId} />;
    case "keyboard-shortcuts": return <ShortcutSettingsScreen userId={userId} />;
    case "rituals": return <RitualSettingsScreen userId={userId} />;
    case "coach": return <CoachSettingsScreen userId={userId} />;
    case "calendars": return <CalendarSettingsScreen userId={userId} />;
    case "integrations": return <><ImportSettingsScreen userId={userId} /><AgentSettingsScreen userId={userId} /></>;
  }
}

/** The phone's Settings list, grouped as iOS Settings is; Keyboard shortcuts stays on wider screens. */
const phoneGroups: { title?: string; ids: SettingsSection[] }[] = [
  { ids: ["account", "general", "calendars", "integrations"] },
  { title: "Personalization", ids: ["theme", "sidebar"] },
  { title: "Productivity", ids: ["rituals", "coach"] },
];

/**
 * The phone's Settings list, which also holds the desktop account menu's items: What's new,
 * Latest experiments, Send feedback, Sync, Log out, and the version with the Changelog.
 */
function PhoneSettingsList({ userId, state, onLeave }: { userId: string; state: unknown; onLeave: (then: () => void) => void }) {
  const [release, setRelease] = useState<ReleaseDialogKind | null>(null);
  const [leaving, setLeaving] = useState(false);
  const { sync, reload, splash } = useSyncReload(userId);
  const chevron = <ChevronRight className="settings-chevron" aria-hidden="true" />;
  return <div className="settings-groups">
    {phoneGroups.map(group => <section key={group.ids[0]} className="settings-group" aria-label={group.title}>
      {group.title && <h3 className="settings-group-title">{group.title}</h3>}
      <ul className="settings-nav-list">{group.ids.map(id => <li key={id}>
        <Link to={`/settings/${id}`} replace state={state} className="settings-nav-item">{id === "coach" ? <Sprout size={24} still /> : icons[id]}<span>{sectionName(id, true)}</span>{chevron}</Link>
      </li>)}</ul>
    </section>)}
    <section className="settings-group" aria-label="todalo">
      <h3 className="settings-group-title">todalo</h3>
      <ul className="settings-nav-list">
        <li><button type="button" className="settings-nav-item" onClick={() => setRelease("whats-new")}><Gift /><span>What's new</span>{chevron}</button></li>
        <li><button type="button" className="settings-nav-item" onClick={() => setRelease("experiments")}><FlaskConical /><span>Latest experiments</span>{chevron}</button></li>
        <li><button type="button" className="settings-nav-item" onClick={() => onLeave(openFeedback)}><MessageSquare /><span>Send feedback</span>{chevron}</button></li>
      </ul>
    </section>
    <section className="settings-group" aria-label="Sync"><ul className="settings-nav-list"><li><SyncRow sync={sync} onSync={reload} inMenu={false} /></li></ul></section>
    <section className="settings-group" aria-label="Log out"><ul className="settings-nav-list"><li>
      <button type="button" className="settings-nav-item settings-logout" disabled={leaving} onClick={async () => { setLeaving(true); await session.signOut(); setLeaving(false); }}>
        <LogOut /><span>{leaving ? "Please wait…" : "Log out"}</span></button>
    </li></ul></section>
    <p className="settings-version"><span>v{appVersion} ({appBuild})</span><span aria-hidden="true">·</span>
      <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-medium text-brand hover:underline focus-visible:underline focus-visible:outline-none" onClick={() => setRelease("changelog")}>Changelog</button></p>
    <ReleaseDialog kind={release} onClose={() => setRelease(null)} />
    {splash}
  </div>;
}

/**
 * Settings modal (`/settings/:section`) over the screen it was opened from: a searchable
 * category list and the chosen page. Narrow screens show one column: `/settings` is the
 * list, a section is its page with a way back.
 */
export function SettingsDialog({ account, error }: { account: Account; error: string | null }) {
  const { section: param } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const phone = usePhone();
  const [query, setQuery] = useState("");
  const background = settingsBackground(location)!;
  const known = settingsSections.find((s) => s.id === param);
  const shown = known ?? settingsSections[0];
  const results = searchSettings(query);
  const go = (to: To) => navigate(to, { replace: true, state: location.state });
  // The phone's sheet: a finger on the handle or a header pulls it down (sheet-drag.ts).
  const { ref: dialog, close, handlers } = useSheetDrag<HTMLDivElement>(() => navigate(background), ".settings-grab, .settings-nav-head, .settings-pane-head");

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus({ preventScroll: true });
    return () => previous?.focus?.();
  }, []);
  useEffect(() => { dialog.current?.querySelector(".settings-pane")?.scrollTo(0, 0); }, [shown.id]);

  // Old anchors (`/settings#import`) and unknown sections land on a real page.
  if (!param && legacyHash[location.hash]) return <Navigate to={legacySettingsPath(location.hash)} replace state={location.state} />;
  if (param && !known) return <Navigate to="/settings/account" replace state={location.state} />;

  const submit = (event: FormEvent) => { event.preventDefault(); if (results[0]) go(`/settings/${results[0].section.id}`); };
  return <div className="dialog-backdrop settings-backdrop" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="settings-page-title" tabIndex={-1}
      className="settings-dialog" data-section={param ? "open" : undefined}
      {...handlers}
      onKeyDown={(event) => { if (event.key === "Escape" && (event.target as Element).closest('[role="dialog"]') === dialog.current) close(); }} data-region="settings">
      <div className="settings-grab" aria-hidden="true" />
      <nav className="settings-nav" aria-label="Settings">
        <div className="settings-nav-head"><h2 className="settings-title">Settings</h2>
          <button type="button" className="icon-button settings-close-narrow" aria-label="Done" onClick={close}><Check /></button></div>
        <form role="search" onSubmit={submit}>
          <label className="search-field settings-search"><Search aria-hidden="true" />
            <input type="search" aria-label="Search settings" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        </form>
        {phone && !query ? <PhoneSettingsList userId={account.user.id} state={location.state} onLeave={(then) => { close(); then(); }} /> : <ul className="settings-nav-list">
          {results.map(({ section, matches }) => <li key={section.id}>
            <Link to={`/settings/${section.id}`} replace state={location.state} className="settings-nav-item"
              aria-current={section.id === shown.id ? "page" : undefined}>
              {icons[section.id]}<span>{sectionName(section.id, phone)}{matches.length > 0 && <small className="settings-match">{matches.join(", ")}</small>}</span>
            </Link></li>)}
          {results.length === 0 && <li className="setting-hint settings-empty">No settings match “{query.trim()}”.</li>}
        </ul>}
      </nav>
      <section className="settings-pane" aria-labelledby="settings-page-title">
        <header className="settings-pane-head">
          <button type="button" className="icon-button settings-back" aria-label="All settings" onClick={() => go("/settings")}><ChevronLeft /></button>
          <h1 id="settings-page-title" className="settings-title">{sectionName(shown.id, phone)}</h1>
          <button type="button" className="icon-button" aria-label="Close settings" onClick={close}><X /></button>
        </header>
        <div className="settings-page settings-body">
          {error && <p className="error" role="alert">{error}</p>}
          {sectionBody(shown.id, account)}
        </div>
      </section>
    </div>
  </div>;
}
