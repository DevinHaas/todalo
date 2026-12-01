// Onboarding (.scratch/onboarding/plan.md, research in docs/research/onboarding-best-practices.md):
// a one-minute setup for new accounts (look, rituals, microphone, Todoist), each choice live
// and skippable, then a "Getting started" card on Today that ticks itself off as you go.
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  ArrowLeft, ArrowRight, Brain, Briefcase, CalendarDays, Check, ChevronRight, GraduationCap, House, ImagePlus, Inbox, Lightbulb, MessageCircle, Mic, Moon, Palette, Plus,
  Repeat2, Sun, SunMoon, Sunrise, Sunset, Target, X,
} from "lucide-react";
import { Sprout, onBrand } from "./sprout-face";
import type { Account } from "./session";
import { imports, ritualReads } from "./runtime";
import { importKeys } from "./imports";
import { useImportStatus } from "./import-screen";
import { useOpenSettings } from "./settings-nav";
import { presets, todaloRed, usePersonalization } from "./personalization-screens";
import { wallpaperFromFile, type DesignMode } from "./personalization";
import type { RitualSettingsDto } from "./rituals";
import { openRitual, useSaveRitualSettings } from "./ritual-screens";
import { microphoneAccess, type MicAccess } from "./ramble-screen";
import { focusCoachBar } from "./coach-bar";
import { startCapture, usePhone } from "./mobile-nav";
import { nativeFeedback } from "./feedback";
import { track } from "./monitoring";
import { openPaywall } from "./paywall";
import { isPaid } from "../../../packages/server/src/plans";
import {
  CHECKLIST, checklistSnapshot, currentStep, finished, freshlyDone, markStep, nextStep, noAnswers, onOpenSetup, previousStep, readSeen, saveChecklist, saveSeen, setupProgress, startChecklist, subscribeChecklist,
  visibleChecklist, type ChecklistItem, type SetupAnswers, type SetupStep,
} from "./onboarding";
import { Button, Switch } from "./ui";
// ponytail: like onboarding-stage, the card reaches into apps/web for the shader the landing footer uses.
import { footerShaderDefaults, mountFooterShader } from "../../web/components/landing/footer-shader";

/** Home Screen widgets exist in the iOS app only (gen/apple/TodaloWidgets). */
const platform = { widgets: isTauri() && /iPhone|iPad|iPod/.test(navigator.userAgent) };
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Shown once for a new account (the post-sign-up flag the Todoist prompt used), or again from Settings › General. */
export function Onboarding({ account }: { account: Account }) {
  const userId = account.user.id;
  const status = useImportStatus(userId);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const openSettings = useOpenSettings();
  const [replay, setReplay] = useState(false);
  const [closed, setClosed] = useState(false);
  useEffect(() => onOpenSetup(() => { setReplay(true); setClosed(false); }), []);
  if (closed || !(replay || status.data?.prompt)) return null;
  const done = (importNow: boolean, answers: SetupAnswers, step: SetupStep) => {
    // Answers go to analytics (on the person too), never shown back: where people come from and what they want.
    const people = { heard_from: answers.source, previous_app: answers.previous, goals: answers.goals };
    track("onboarding_finished", { ...people, skipped: step !== "ready", last_step: step, replay }, people);
    setClosed(true);
    setReplay(false);
    // A failed save only means setup may show once more.
    void imports.promptSeen(answers).finally(() => cache.invalidateQueries({ queryKey: importKeys.status(userId) }));
    saveChecklist(startChecklist(userId));
    navigate("/today");
    if (importNow) openSettings("integrations");
    // Duolingo-style: the Pro offer once setup is done (not over the Todoist import).
    else if (!isPaid(account.member?.plan ?? "free")) setTimeout(() => openPaywall("onboarding"), 450);
  };
  return <SetupFlow account={account} onDone={done} />;
}

const ritualRows = [
  { kind: "checkIn", short: "Check-in", icon: <Sunrise />, title: "Morning check-in", blurb: "Two minutes to plan today before it starts." },
  { kind: "eveningReview", short: "Evening review", icon: <Sunset />, title: "Evening review", blurb: "Close the day and see what moved." },
  { kind: "weeklyReview", short: "Weekly review", icon: <CalendarDays />, title: "Weekly review", blurb: "Look back, then shape next week." },
] as const;
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function SetupFlow({ account, onDone }: { account: Account; onDone: (importNow: boolean, answers: SetupAnswers, step: SetupStep) => void }) {
  const userId = account.user.id;
  const [step, setStep] = useState<SetupStep>("welcome");
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [importNow, setImportNow] = useState(false);
  const [answers, setAnswers] = useState<SetupAnswers>(noAnswers);
  const [mic, setMic] = useState<MicAccess | null>(null);
  const rituals = useQuery(ritualReads.state(userId));
  const [draft, setDraft] = useState<RitualSettingsDto | null>(null);
  const saveRituals = useSaveRitualSettings(userId);
  const dialog = useRef<HTMLDialogElement>(null);
  // The sheet itself takes focus first, so no control starts with a focus ring.
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); dialog.current?.focus(); }, []);
  useEffect(() => { if (rituals.data && !draft) setDraft(rituals.data.settings); }, [rituals.data, draft]);
  useEffect(() => { void microphoneAccess(false).then(setMic, () => setMic(null)); }, []);
  useEffect(() => { if (step === "ready") nativeFeedback.play("taskCompleted"); }, [step]);

  const advancing = useRef(false);
  const go = (to: SetupStep) => {
    setDirection(to === previousStep(step, answers, platform) ? "back" : "forward");
    nativeFeedback.play("tabChanged");
    advancing.current = false;
    setStep(to);
  };
  const leave = () => {
    // Rituals save as you leave their step, so notifications are asked for in context.
    if (step === "rituals" && draft && rituals.data && JSON.stringify(draft) !== JSON.stringify(rituals.data.settings)) saveRituals(rituals.data.settings, draft);
    go(nextStep(step, answers, platform));
  };
  // One answer moves on by itself, a beat after the tap shows it chosen.
  const pick = (change: Partial<SetupAnswers>) => {
    if (advancing.current) return;
    advancing.current = true;
    const next = { ...answers, ...change };
    setAnswers(next);
    nativeFeedback.play("tabChanged");
    setTimeout(() => go(nextStep(step, next, platform)), 280);
  };
  const progress = setupProgress(step, answers, platform);
  const counted = step !== "welcome" && step !== "ready";

  return <dialog ref={dialog} tabIndex={-1} className="onboarding" aria-labelledby="onboarding-title" data-step={step}
    // Escape doesn't throw setup away; Skip does that on purpose.
    onCancel={(event) => event.preventDefault()}>
    <div className="onboarding-card">
      <header className="onboarding-top">
        {counted ? <Button type="button" variant="ghost" size="icon" aria-label="Back" onClick={() => go(previousStep(step, answers, platform))}><ArrowLeft /></Button> : <span />}
        {counted && <div className="onboarding-progress" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <span style={{ width: `${Math.max(progress, 0.08) * 100}%` }} />
        </div>}
        {step !== "ready" ? <button type="button" className="onboarding-skip" onClick={() => onDone(false, answers, step)}>Skip setup</button> : <span />}
      </header>
      <div key={step} className="onboarding-step" data-direction={direction}>
        {step === "welcome" && <Welcome name={firstName(account.user.name)} />}
        {step === "source" && <Question ask="How did you hear about todalo?" options={sources} value={[answers.source]} onPick={(source) => pick({ source })} />}
        {step === "previous" && <Question ask="What did you use for your to-dos before?" options={previousApps} value={[answers.previous]} onPick={(previous) => pick({ previous })} />}
        {step === "goals" && <Question ask="What should todalo help you with?" hint="Pick as many as you like." options={goalChoices} value={answers.goals}
          onPick={(goal) => { nativeFeedback.play("tabChanged"); setAnswers({ ...answers, goals: answers.goals.includes(goal) ? answers.goals.filter(each => each !== goal) : [...answers.goals, goal] }); }} />}
        {step === "look" && <LookStep userId={userId} />}
        {step === "rituals" && <RitualsStep draft={draft} failed={rituals.isError} onChange={setDraft} />}
        {step === "ramble" && <RambleStep access={mic} onAccess={setMic} />}
        {step === "widget" && <WidgetStep />}
        {step === "import" && <ImportStep />}
        {step === "ready" && <Ready userId={userId} rituals={draft} mic={mic} importNow={importNow} />}
      </div>
      <footer className="onboarding-actions">
        {step === "welcome" && <Button type="button" size="xl" onClick={leave}>Let's go<ArrowRight data-icon="inline-end" /></Button>}
        {(step === "source" || step === "previous") && <Button type="button" size="xl" variant="ghost" onClick={leave}>Skip question</Button>}
        {step === "goals" && <Button type="button" size="xl" variant={answers.goals.length ? "default" : "ghost"} onClick={leave}>
          {answers.goals.length ? <>Continue<ArrowRight data-icon="inline-end" /></> : "Skip question"}
        </Button>}
        {(step === "look" || step === "rituals") && <Button type="button" size="xl" onClick={leave}>Continue<ArrowRight data-icon="inline-end" /></Button>}
        {step === "ramble" && <>
          {isTauri() && mic === "prompt" && <Button type="button" size="xl" onClick={() => void microphoneAccess(true).then(access => {
            setMic(access);
            if (access === "granted") nativeFeedback.play("tabChanged");
          })}><Mic data-icon="inline-start" />Allow microphone</Button>}
          <Button type="button" size="xl" variant={isTauri() && mic === "prompt" ? "ghost" : "default"} onClick={leave}>
            {isTauri() && mic === "prompt" ? "Maybe later" : <>Continue<ArrowRight data-icon="inline-end" /></>}
          </Button>
        </>}
        {step === "widget" && <>
          <Button type="button" size="xl" onClick={leave}>Got it<ArrowRight data-icon="inline-end" /></Button>
          <Button type="button" size="xl" variant="ghost" onClick={leave}>Not now</Button>
        </>}
        {step === "import" && <>
          <Button type="button" size="xl" onClick={() => { setImportNow(true); leave(); }}>Import from Todoist</Button>
          <Button type="button" size="xl" variant="ghost" onClick={() => { setImportNow(false); leave(); }}>Start fresh</Button>
        </>}
        {step === "ready" && <Button type="button" size="xl" autoFocus onClick={() => onDone(importNow, answers, step)}>{importNow ? "Continue to import" : "Go to Today"}<ArrowRight data-icon="inline-end" /></Button>}
      </footer>
    </div>
  </dialog>;
}

function StepHead({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return <div className="onboarding-head">
    <span className="onboarding-icon" aria-hidden>{icon}</span>
    <h2 id="onboarding-title">{title}</h2>
    <p>{children}</p>
  </div>;
}

function Welcome({ name }: { name: string }) {
  return <div className="onboarding-welcome">
    <div className="onboarding-orb" aria-hidden><Sprout size={44} style={onBrand} /></div>
    <h1 id="onboarding-title">{name ? `Hi ${name}, let's make todalo yours` : "Let's make todalo yours"}</h1>
    <p>A few quick taps, about a minute. Everything can be changed later in Settings.</p>
    <ul className="onboarding-preview">
      <li><MessageCircle /><span>Tell us a little about you</span></li>
      <li><Palette /><span>Pick a look</span></li>
      <li><Sunrise /><span>Set your daily rituals</span></li>
      <li><Mic /><span>Speak your tasks</span></li>
    </ul>
  </div>;
}

interface Choice { value: string; label: string; icon?: ReactNode }
const sources: Choice[] = [
  { value: "app_store", label: "App Store" }, { value: "friend", label: "Friends or family" }, { value: "google", label: "Google search" },
  { value: "ai_assistant", label: "ChatGPT or another AI" }, { value: "youtube", label: "YouTube" }, { value: "tiktok", label: "TikTok" },
  { value: "instagram", label: "Instagram or Facebook" }, { value: "reddit", label: "Reddit" }, { value: "x", label: "X (Twitter)" },
  { value: "podcast", label: "Podcast or newsletter" }, { value: "product_hunt", label: "Product Hunt" }, { value: "other", label: "Somewhere else" },
];
const previousApps: Choice[] = [
  { value: "todoist", label: "Todoist" }, { value: "things", label: "Things" }, { value: "ticktick", label: "TickTick" },
  { value: "apple_reminders", label: "Apple Reminders" }, { value: "notion", label: "Notion" }, { value: "google_tasks", label: "Google Tasks" },
  { value: "microsoft_todo", label: "Microsoft To Do" }, { value: "paper", label: "Paper or notes" }, { value: "other", label: "Another app" },
  { value: "none", label: "Nothing yet: todalo is my first" },
];
const goalChoices: Choice[] = [
  { value: "work", label: "Stay on top of work", icon: <Briefcase /> }, { value: "routines", label: "Build better routines", icon: <Repeat2 /> },
  { value: "planning", label: "Plan my days and weeks", icon: <CalendarDays /> }, { value: "goals", label: "Reach bigger goals", icon: <Target /> },
  { value: "capture", label: "Capture ideas fast", icon: <Lightbulb /> }, { value: "calm", label: "Clear my head", icon: <Brain /> },
  { value: "studies", label: "Manage my studies", icon: <GraduationCap /> }, { value: "home", label: "Organize home and family", icon: <House /> },
];

/** A question as the setup's guide asks it: one answer moves on, several (with a hint) wait for Continue. */
function Question({ ask, hint, options, value, onPick }: { ask: string; hint?: string; options: Choice[]; value: (string | null)[]; onPick: (value: string) => void }) {
  const multiple = Boolean(hint);
  return <>
    <div className="onboarding-ask">
      <span className="onboarding-guide" aria-hidden><Sprout size={28} style={onBrand} /></span>
      <div className="onboarding-bubble"><h2 id="onboarding-title">{ask}</h2>{hint && <p>{hint}</p>}</div>
    </div>
    <div className="onboarding-choices" role={multiple ? "group" : "radiogroup"} aria-labelledby="onboarding-title">
      {options.map(option => {
        const chosen = value.includes(option.value);
        return <button key={option.value} type="button" role={multiple ? "checkbox" : "radio"} aria-checked={chosen} onClick={() => onPick(option.value)}>
          {option.icon && <span className="onboarding-choice-icon" aria-hidden>{option.icon}</span>}
          <span className="onboarding-choice-label">{option.label}</span>
          <span className="onboarding-choice-mark" aria-hidden>{chosen && <Check />}</span>
        </button>;
      })}
    </div>
  </>;
}

const modeChoices: { value: DesignMode; label: string; icon: ReactNode }[] = [
  { value: "light", label: "Light", icon: <Sun /> }, { value: "dark", label: "Dark", icon: <Moon /> }, { value: "system", label: "Auto", icon: <SunMoon /> },
];

function LookStep({ userId }: { userId: string }) {
  const { document, loaded, update } = usePersonalization(userId);
  const design = document.design;
  const picker = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<string | null>(null);
  const chosen = design.background === "image" && document.wallpaper ? "photo" : presets.find(({ design: look }) => look.accent === design.accent && JSON.stringify(look.colors) === JSON.stringify(design.colors))?.name;
  const choosePhoto = async (file: File | undefined) => {
    if (!file) return;
    setNote(null);
    try { update({ ...document, wallpaper: await wallpaperFromFile(file), design: { ...design, background: "image", glass: design.glass || 40 } }); }
    catch { setNote("That image couldn't be used. Try a JPEG, PNG or WebP."); }
  };
  return <>
    <StepHead icon={<Palette />} title="Pick a look">Tap one: todalo changes as you choose.</StepHead>
    <div className="onboarding-modes" role="radiogroup" aria-label="Mode">
      {modeChoices.map(mode => <button key={mode.value} type="button" role="radio" aria-checked={design.mode === mode.value} disabled={!loaded}
        onClick={() => { nativeFeedback.play("tabChanged"); update({ ...document, design: { ...design, mode: mode.value } }); }}>{mode.icon}{mode.label}</button>)}
    </div>
    <div className="onboarding-looks" role="radiogroup" aria-label="Look">
      {presets.slice(0, 8).map(preset => <button key={preset.name} type="button" role="radio" aria-checked={chosen === preset.name} disabled={!loaded}
        style={{ "--look-wash": preset.design.colors.length > 1 ? `linear-gradient(135deg, ${preset.design.colors.join(", ")})` : preset.design.colors[0] ?? "var(--background)", "--look-accent": preset.design.accent ?? todaloRed } as React.CSSProperties}
        onClick={() => { nativeFeedback.play("tabChanged"); update({ ...document, design: { ...preset.design, mode: design.mode } }); }}>
        <span className="look-swatch" aria-hidden><span /></span>{preset.name}
      </button>)}
      <button type="button" role="radio" aria-checked={chosen === "photo"} disabled={!loaded} onClick={() => picker.current?.click()}>
        <span className="look-swatch look-photo" aria-hidden><ImagePlus /></span>Your photo
      </button>
    </div>
    <input ref={picker} type="file" accept="image/*" hidden onChange={(event) => { void choosePhoto(event.target.files?.[0]); event.target.value = ""; }} />
    {note && <p className="onboarding-note" role="alert">{note}</p>}
  </>;
}

function RitualsStep({ draft, failed, onChange }: { draft: RitualSettingsDto | null; failed: boolean; onChange: (next: RitualSettingsDto) => void }) {
  return <>
    <StepHead icon={<Sunrise />} title="Your daily rituals">Small moments that keep your day on track. Turn on the ones you want; todalo reminds you when it's time.</StepHead>
    {!draft ? <p className="onboarding-note">{failed ? "Rituals couldn't load right now. Set them up later in Settings › Rituals." : "Loading…"}</p>
      : <ul className="onboarding-rituals">
        {ritualRows.map(row => {
          const value = draft[row.kind];
          const set = (change: Partial<typeof value>) => onChange({ ...draft, [row.kind]: { ...value, ...change } });
          return <li key={row.kind} data-on={value.enabled || undefined}>
            <span className="onboarding-ritual-icon" aria-hidden>{row.icon}</span>
            <div className="onboarding-ritual-text">
              <strong>{row.title}</strong>
              <span>{row.blurb}</span>
              {value.enabled && <div className="onboarding-ritual-when">
                {"day" in value && <select aria-label={`${row.title} day`} value={value.day} onChange={(event) => set({ day: Number(event.target.value) } as Partial<typeof value>)}>
                  {weekdays.map((day, index) => <option key={day} value={index}>{day}</option>)}
                </select>}
                <input type="time" step={900} aria-label={`${row.title} time`} value={value.time} onChange={(event) => { if (event.target.value) set({ time: event.target.value }); }} />
              </div>}
            </div>
            <Switch aria-label={row.title} checked={value.enabled} onCheckedChange={(on) => { nativeFeedback.play("tabChanged"); set({ enabled: on }); }} />
          </li>;
        })}
      </ul>}
  </>;
}

function RambleStep({ access, onAccess }: { access: MicAccess | null; onAccess: (access: MicAccess) => void }) {
  useEffect(() => {
    // Back from System Settings: read the answer again.
    const recheck = () => { if (document.visibilityState === "visible") void microphoneAccess(false).then(onAccess, () => undefined); };
    document.addEventListener("visibilitychange", recheck);
    return () => document.removeEventListener("visibilitychange", recheck);
  }, [onAccess]);
  return <>
    <div className="onboarding-mic" data-access={access ?? undefined} aria-hidden>
      <span /><span /><span />
      <i>{access === "granted" ? <Check /> : <Mic />}</i>
    </div>
    <div className="onboarding-head">
      <h2 id="onboarding-title">Speak your tasks</h2>
      <p>With Ramble, say “call the dentist tomorrow at 10 and buy milk” and todalo writes both tasks, dates included. It only listens while you record.</p>
    </div>
    {!isTauri() ? <p className="onboarding-note">Your browser asks for the microphone the first time you Ramble.</p>
      : access === "granted" ? <p className="onboarding-status" role="status"><Check />Microphone ready</p>
      : access === "denied" || access === "restricted" ? <div className="onboarding-note" role="status">
        <p>Microphone access is off for todalo. You can turn it on in System Settings whenever you want to Ramble.</p>
        {access === "denied" && <Button type="button" variant="outline" onClick={() => void invoke("open_microphone_settings")}>Open System Settings</Button>}
      </div>
      : null}
  </>;
}

/** Duolingo-style: a Home Screen with todalo's Today widget, then how to add it (apps can't add widgets themselves). */
function WidgetStep() {
  const sample = ["Plan the week ahead", "Buy milk after work", "Call Mia about the trip"];
  return <>
    <div className="onboarding-ask">
      <span className="onboarding-guide" aria-hidden><Sprout size={28} style={onBrand} /></span>
      <div className="onboarding-bubble"><h2 id="onboarding-title">Keep today one glance away</h2><p>Add a todalo widget and check tasks off right from your Home Screen.</p></div>
    </div>
    <div className="onboarding-phone" aria-hidden>
      <div className="onboarding-widget">
        <div className="onboarding-widget-head"><strong>Today</strong><span>3</span><i /><b><Plus /></b></div>
        {sample.map(title => <div key={title} className="onboarding-widget-row"><span />{title}</div>)}
      </div>
      <div className="onboarding-apps">{Array.from({ length: 8 }, (_, index) => <span key={index} />)}</div>
    </div>
    <ol className="onboarding-howto">
      <li><span>1</span>Touch and hold an empty spot on your Home Screen</li>
      <li><span>2</span>Tap <strong>Edit</strong>, then <strong>Add Widget</strong></li>
      <li><span>3</span>Search <strong>todalo</strong> and pick a widget</li>
    </ol>
  </>;
}

function ImportStep() {
  return <StepHead icon={<Inbox />} title="Coming from Todoist?">Bring your projects, tasks and labels along. You choose what comes over, and you can always do it later in Settings › Integrations.</StepHead>;
}

function Ready({ userId, rituals, mic, importNow }: { userId: string; rituals: RitualSettingsDto | null; mic: MicAccess | null; importNow: boolean }) {
  const { document } = usePersonalization(userId);
  const look = document.design.background === "image" && document.wallpaper ? "Your photo" : presets.find(({ design }) => design.accent === document.design.accent && JSON.stringify(design.colors) === JSON.stringify(document.design.colors))?.name ?? "Your own";
  const on = rituals ? ritualRows.filter(row => rituals[row.kind].enabled).map(row => `${row.short} ${rituals[row.kind].time}`) : [];
  return <div className="onboarding-ready">
    <div className="onboarding-bloom" data-still={reducedMotion() || undefined} aria-hidden><Check /></div>
    <h1 id="onboarding-title">You're all set</h1>
    <ul className="onboarding-summary">
      <li><Palette /><span>{look}</span></li>
      <li><Sunrise /><span>{on.length ? on.join(" · ") : "No rituals yet"}</span></li>
      {isTauri() && <li><Mic /><span>{mic === "granted" ? "Microphone ready" : "Microphone off for now"}</span></li>}
      {importNow && <li><Inbox /><span>Todoist import next</span></li>}
    </ul>
    <p>Your <strong>Getting started</strong> list is waiting in Today. It ticks itself off as you go.</p>
  </div>;
}

// --- Getting started (Today) ----------------------------------------------------------

export function GettingStartedCard({ userId }: { userId: string }) {
  const list = visibleChecklist(useSyncExternalStore(subscribeChecklist, checklistSnapshot, () => null), userId);
  const phone = usePhone();
  const navigate = useNavigate();
  const complete = list ? finished(list) : false;
  // A step done since the card last showed (here or on another screen) gets its moment:
  // it stays, checked, while the bar fills, then the next step slides in.
  const [cheering, setCheering] = useState<ChecklistItem | null>(null);
  const doneKey = list?.done.join() ?? "";
  useEffect(() => {
    if (!list) return;
    const fresh = freshlyDone(readSeen() ?? list.done, list.done);
    saveSeen(list.done);
    if (!fresh) return;
    setCheering(fresh);
    const all = finished(list);
    const timers = cheer(all);
    if (!all) timers.push(setTimeout(() => { setCheering(null); nativeFeedback.play("slideStep"); }, 1250));
    return () => timers.forEach(clearTimeout);
  }, [doneKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return null;
  const items: Record<ChecklistItem, { title: string; hint: string; action?: () => void; cta?: string }> = {
    setup: { title: "Set up todalo", hint: "Done. That was the hard part." },
    add: { title: "Add your first task", hint: "Try “Call mom tomorrow at 6pm”: dates are understood.", action: startCapture, cta: "Add" },
    complete: { title: "Check off a task", hint: "Tap the circle next to a task when it's done." },
    upcoming: { title: "Peek at Upcoming", hint: "Your week ahead, day by day.", action: () => navigate("/upcoming") },
    ramble: { title: "Ramble a few tasks", hint: "Say several at once; todalo sorts them out.", action: () => navigate("/ramble") },
    coach: phone
      ? { title: "Meet your Coach", hint: "Slide the + button to the left." }
      : { title: "Meet your Coach", hint: "Ask it to plan your day.", action: () => focusCoachBar() },
    checkIn: { title: "Do your morning check-in", hint: "Plan today in two minutes.", action: () => openRitual("checkIn") },
  };
  const count = list.done.length;
  const step = cheering ?? currentStep(list);
  const dismiss = () => saveChecklist({ ...list, dismissed: true });
  const finale = complete && !step;
  return <section className="getting-started" aria-labelledby="getting-started-title" data-complete={complete || undefined}>
    <Fog />
    <header>
      <h2 id="getting-started-title">{finale ? "You're a todalo pro" : "Getting started"}</h2>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Hide getting started" onClick={dismiss}><X /></Button>
    </header>
    <p className="gs-count" aria-label={`${count} of ${CHECKLIST.length} done`}><b key={count}>{count}</b>/ {CHECKLIST.length}<small>steps done</small></p>
    {/* The bar carries the progress, so only the current step is listed. A fresh step grows it from where it was. */}
    <div className="gs-track" aria-hidden data-fresh={cheering ? "" : undefined}
      style={{ "--p": count / CHECKLIST.length, "--from": Math.max(0, count - 1) / CHECKLIST.length } as CSSProperties} />
    {step && (() => {
      const done = list.done.includes(step);
      const { title, hint, action, cta } = items[step];
      return <div className="gs-step" key={step} data-done={done || undefined}>
        <button type="button" className="gs-check" disabled={done} aria-label={done ? `${title}: done` : `Mark “${title}” done`} onClick={() => markStep(step)}>
          <Check />
        </button>
        <div><strong>{title}</strong><span>{done ? "Nice. On to the next one." : hint}</span></div>
        {!done && action && <button type="button" className="gs-go" onClick={action}>{cta ?? "Show me"}<ChevronRight aria-hidden /></button>}
      </div>;
    })()}
    {finale && <div className="gs-finale">
      <p>You know your way around now. Enjoy the calm.</p>
      <button type="button" className="gs-go" onClick={dismiss}>Done<ChevronRight aria-hidden /></button>
    </div>}
  </section>;
}

/** The onboarding's fog (the landing footer's shader) drifting through the card; it only runs on screen. */
function Fog() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const params = { ...footerShaderDefaults, height: 0, edge: 0.5, softness: 0.32, scale: 1.8, grain: 0.7, pull: 0.35, radius: 140, speed: 0.7 };
    const stop = mountFooterShader(canvas.current!, () => params);
    setOn(true);
    return stop;
  }, []);
  // The shader sets the canvas's own opacity once drawn, so the fade and strength sit on a wrapper.
  return <div className="gs-fog" data-on={on || undefined} aria-hidden><canvas ref={canvas} /></div>;
}

/**
 * The haptic beat of a ticked step: a success tap with the check, a light one as its segment
 * fills. The last step adds a roll of light taps under the confetti and a firm one to land.
 */
function cheer(all: boolean) {
  nativeFeedback.play("taskCompleted");
  const at = (ms: number, event: Parameters<typeof nativeFeedback.play>[0]) => setTimeout(() => nativeFeedback.play(event), ms);
  const timers = [at(320, "slideStepNear")];
  if (all) timers.push(...[480, 580, 680, 780].map(ms => at(ms, "slideStepNear")), at(950, "release"));
  return timers;
}
