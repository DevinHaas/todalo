// Toolcraft lab for the onboarding redesign (onboarding.html, dev server only): the whole flow
// on the real stage (onboarding-stage.tsx) with local state and no account, plus a panel for
// the backdrop, motion speed and theme. Nothing is saved or sent; the import and the
// integration request are mocked here (the real flow wires Todoist and FeatureSpace).
import { useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import {
  ArrowLeft, ArrowRight, Brain, Briefcase, CalendarDays, Check, GraduationCap, House, Leaf, Lightbulb, RotateCcw, Sunrise, Sunset, Target, Repeat2, X,
} from "lucide-react";
import "@fontsource-variable/geist";
import "./ui/styles.css";
import "./styles.css";
import { Button, ControlItem, ControlList, ControlSection, PanelTitle, SegmentedControl, SliderControl, Switch } from "./ui";
import { FOOTER_VARIANTS, type FooterVariant } from "../../web/components/landing/footer-shader";
import { logoArt, seedlingArt, treeArt } from "./onboarding-art";
import { AppearanceControls } from "./appearance-controls";
import { defaultPersonalization, designProperties, type PersonalizationDto } from "./personalization";
import {
  AppMark, AppPreview, Backdrop, backdropDefaults, importApps, Intro, LineArtSvg, Scene, StepDots, stillMotion, useDark, useStepMotion, type BackdropTuning, type SceneState,
} from "./onboarding-stage";

const STEPS = ["welcome", "goals", "source", "import", "look", "rituals", "ready"] as const;
type Step = (typeof STEPS)[number];

const goals = [
  { value: "work", label: "Stay on top of work", icon: <Briefcase /> }, { value: "routines", label: "Build better routines", icon: <Repeat2 /> },
  { value: "planning", label: "Plan my days and weeks", icon: <CalendarDays /> }, { value: "goals", label: "Reach bigger goals", icon: <Target /> },
  { value: "capture", label: "Capture ideas fast", icon: <Lightbulb /> }, { value: "calm", label: "Clear my head", icon: <Brain /> },
  { value: "studies", label: "Manage my studies", icon: <GraduationCap /> }, { value: "home", label: "Organize home and family", icon: <House /> },
];
const sources = [
  { value: "friend", label: "Friends or family" }, { value: "google", label: "Google search" }, { value: "ai_assistant", label: "ChatGPT or another AI" },
  { value: "app_store", label: "App Store" }, { value: "youtube", label: "YouTube" }, { value: "tiktok", label: "TikTok" },
  { value: "instagram", label: "Instagram" }, { value: "reddit", label: "Reddit" }, { value: "x", label: "X (Twitter)" },
  { value: "podcast", label: "Podcast or newsletter" }, { value: "product_hunt", label: "Product Hunt" }, { value: "other", label: "Somewhere else" },
];
const initialRituals = [
  { kind: "checkIn", label: "Morning check-in", blurb: "Plan today before it starts.", time: "08:00", on: true, icon: <Sunrise /> },
  { kind: "eveningReview", label: "Evening review", blurb: "Close the day, see what moved.", time: "21:00", on: false, icon: <Sunset /> },
  { kind: "weeklyReview", label: "Weekly review", blurb: "Sundays: look back, shape next week.", time: "18:00", on: false, icon: <CalendarDays /> },
];

const KEY = "todalo-onboarding-lab";
/** designProperties over the plain theme's page and sidebar colours (as applyDesign reads them). */
const designVars = (document: PersonalizationDto, dark: boolean) => {
  const root = getComputedStyle(window.document.documentElement);
  const base = { background: root.getPropertyValue("--color-background").trim() || "#ffffff", sidebar: root.getPropertyValue("--color-sidebar").trim() || "#fcfaf8" };
  return designProperties(document.design, base, dark) as React.CSSProperties;
};
type Tuning = BackdropTuning & { timeScale: number };
const readTuning = (): Tuning => { try { return { ...backdropDefaults, timeScale: 1, ...JSON.parse(localStorage.getItem(KEY) ?? "null") }; } catch { return { ...backdropDefaults, timeScale: 1 }; } };
const setDark = (dark: boolean) => { document.documentElement.classList.toggle("dark", dark); localStorage.setItem("todalo-theme", dark ? "dark" : "light"); };

function Lab() {
  const [tuning, setTuning] = useState(readTuning);
  const [panel, setPanel] = useState(true);
  const [run, setRun] = useState(0); // bump to replay from the intro
  gsap.globalTimeline.timeScale(tuning.timeScale);
  const update = (next: Tuning) => { setTuning(next); localStorage.setItem(KEY, JSON.stringify(next)); };
  return <>
    <Flow key={run} tuning={tuning} onRestart={() => setRun(run + 1)} />
    {panel ? <Panel tuning={tuning} onChange={update} onReplay={() => setRun(run + 1)} onClose={() => setPanel(false)} />
      : <Button type="button" variant="outline" className="fixed right-3 bottom-3 z-[80]" onClick={() => setPanel(true)}>Panel</Button>}
  </>;
}

function Flow({ tuning, onRestart }: { tuning: Tuning; onRestart: () => void }) {
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<Step>("welcome");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [finished, setFinished] = useState(false);
  const [state, setState] = useState({ goals: [] as string[], source: null as string | null, app: null as string | null, rituals: initialRituals });
  // The account's design document, as usePersonalization holds it in the app (here: local, never saved).
  const [look, setLook] = useState<PersonalizationDto>(() => ({ ...defaultPersonalization, design: { ...defaultPersonalization.design, mode: "system" } }));
  const dark = useDark();
  const updateLook = (next: PersonalizationDto) => {
    setLook(next);
    if (next.design.mode !== look.design.mode) setDark(next.design.mode === "dark" || (next.design.mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
  };
  const [imported, setImported] = useState<"idle" | "busy" | "done">("idle");
  const [requested, setRequested] = useState<string[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const index = STEPS.indexOf(step);
  const leave = useStepMotion(stage, step, direction, ready);
  const busy = useRef(false);

  const go = async (to: Step) => {
    if (busy.current || to === step) return;
    busy.current = true;
    const dir = STEPS.indexOf(to) > index ? 1 : -1;
    await leave(dir);
    setDirection(dir);
    setStep(to);
    busy.current = false;
  };
  const next = () => void go(STEPS[Math.min(index + 1, STEPS.length - 1)]!);
  const back = () => void go(STEPS[Math.max(index - 1, 0)]!);
  const finish = () => {
    const tl = gsap.timeline({ onComplete: () => setFinished(true) });
    tl.to(stage.current, { autoAlpha: 0, scale: stillMotion() ? 1 : 0.985, filter: stillMotion() ? "none" : "blur(6px)", duration: 0.55, ease: "power2.in" });
  };

  const scene: SceneState = {
    name: "Devin", goals: state.goals, source: state.source, app: state.app,
    rituals: state.rituals.map(r => ({ kind: r.kind, label: r.label, time: r.time, when: r.kind === "weeklyReview" ? `Sun ${r.time}` : r.time, on: r.on })),
  };
  const appLabel = importApps.find(each => each.value === state.app)?.label;

  if (finished) return <MockApp onRestart={onRestart} />;

  return <div ref={stage} className="ob-stage" data-step={step} data-waiting={!ready || undefined}>
    <Backdrop index={ready ? index : 0} tuning={tuning} visible={ready} />
    <header className="ob-top">
      <LineArtSvg art={logoArt} className="ob-mark" label="todalo" data-intro-target data-hidden={!ready || undefined} />
      {step !== "ready" && <button type="button" className="ob-link" onClick={finish}>Skip setup</button>}
    </header>

    <Scene key={`scene-${step}`} step={step} state={scene} />

    <main className="ob-main">
      <div key={step} className="ob-column" aria-live="polite">
        {step === "welcome" && <>
          <LineArtSvg art={seedlingArt} className="ob-art ob-draw" />
          <h1 className="ob-title ob-in">Hi Devin,<span className="ob-thin">let's make todalo yours.</span></h1>
          <p className="ob-sub ob-in">A few quick taps, about a minute. You can change everything later in Settings.</p>
          <Actions><Primary onClick={next}>Let's go<ArrowRight /></Primary></Actions>
        </>}

        {step === "goals" && <>
          <Head title="What brings you" thin="to todalo?" sub="Pick as many as you like." />
          <div className="ob-chips ob-in" role="group" aria-label="Goals">
            {goals.map(goal => {
              const on = state.goals.includes(goal.value);
              return <button key={goal.value} type="button" className="ob-chip" role="checkbox" aria-checked={on}
                onClick={() => setState({ ...state, goals: on ? state.goals.filter(g => g !== goal.value) : [...state.goals, goal.value] })}>{goal.icon}{goal.label}</button>;
            })}
          </div>
          <Actions back={back}>{state.goals.length ? <Primary onClick={next}>Continue<ArrowRight /></Primary> : <Ghost onClick={next}>Skip</Ghost>}</Actions>
        </>}

        {step === "source" && <>
          <Head title="How did you" thin="hear about us?" sub="One tap. It helps us find more people like you." />
          <div className="ob-chips ob-in" role="radiogroup" aria-label="Source">
            {sources.map(source => <button key={source.value} type="button" className="ob-chip" role="radio" aria-checked={state.source === source.value}
              onClick={() => { setState({ ...state, source: source.value }); setTimeout(next, 650); }}>{source.label}</button>)}
          </div>
          <Actions back={back}><Ghost onClick={next}>Skip</Ghost></Actions>
        </>}

        {step === "import" && <>
          <Head title="Coming from" thin="another app?" sub="Bring your tasks along, or start fresh." />
          <div className="ob-chips ob-in" role="radiogroup" aria-label="Previous app">
            {importApps.map(app => <button key={app.value} type="button" className="ob-chip" role="radio" aria-checked={state.app === app.value}
              onClick={() => setState({ ...state, app: app.value })}><AppMark value={app.value} size={18} />{app.label}</button>)}
            <button type="button" className="ob-chip" role="radio" aria-checked={state.app === "fresh"} onClick={() => setState({ ...state, app: "fresh" })}><Leaf />Starting fresh</button>
          </div>
          {state.app === "todoist" && <div key="todoist" className="ob-panel ob-row-in">
            {imported === "done" ? <span className="ob-ok"><Check />Imported 42 tasks, 6 projects and 9 labels</span> : <>
              <p>Bring over your <strong>projects, tasks and labels</strong>. You choose what comes over.</p>
              {imported === "busy" ? <ImportBar onDone={() => setImported("done")} />
                : <div><button type="button" className="ob-btn ob-primary" onClick={() => setImported("busy")}><AppMark value="todoist" size={16} />Import from Todoist</button></div>}
            </>}
          </div>}
          {state.app && state.app !== "todoist" && state.app !== "fresh" && <div key={state.app} className="ob-panel ob-row-in">
            {requested.includes(state.app) ? <span className="ob-ok"><Check />Thanks, we'll let you know when {appLabel} import ships.</span> : <>
              <p>We don't import from <strong>{appLabel}</strong> yet. Want us to build it next?</p>
              <textarea aria-label="What would you use it for?" placeholder="What would you use it for? (optional)" />
              <div><button type="button" className="ob-btn ob-primary" onClick={() => setRequested([...requested, state.app!])}>Request {appLabel}</button></div>
            </>}
          </div>}
          <Actions back={back}>{state.app ? <Primary onClick={next}>Continue<ArrowRight /></Primary> : <Ghost onClick={next}>Skip</Ghost>}</Actions>
        </>}

        {step === "look" && <>
          <div className="ob-look-head ob-in">
            <h1 className="ob-title">Make it <span className="ob-thin" style={{ display: "inline" }}>feel like yours.</span></h1>
            <div className="ob-actions">
              <button type="button" className="ob-btn ob-ghost" onClick={back}><ArrowLeft />Back</button>
              <Primary onClick={next}>Continue<ArrowRight /></Primary>
            </div>
          </div>
          <p className="ob-sub ob-in">Everything from Settings › Appearance. Below is todalo with your choices, live.</p>
          {/* The design's variables on this subtree only, as PersonalizationSync puts them on the root in the app. */}
          <div style={{ display: "contents", ...designVars(look, dark) }}>
            <div className="ob-panel ob-look-controls ui ob-in" data-appearance-settings=""><AppearanceControls document={look} update={updateLook} /></div>
            <AppPreview className="ob-in" wallpaper={look.design.background === "image" ? look.wallpaper : null} />
          </div>
        </>}

        {step === "rituals" && <>
          <Head title="Your daily" thin="rituals." sub="Small moments that keep your day on track. todalo reminds you when it's time." />
          <div className="ob-rows ob-in">
            {state.rituals.map((ritual, at) => {
              const set = (change: Partial<typeof ritual>) => setState({ ...state, rituals: state.rituals.map((r, i) => i === at ? { ...r, ...change } : r) });
              return <label key={ritual.kind} className="ob-rowctl">
                {ritual.icon}<div><strong>{ritual.label}</strong><small>{ritual.blurb}</small></div>
                <input type="time" step={900} value={ritual.time} disabled={!ritual.on} aria-label={`${ritual.label} time`} onChange={e => e.target.value && set({ time: e.target.value })} />
                <Switch aria-label={ritual.label} checked={ritual.on} onCheckedChange={on => set({ on })} />
              </label>;
            })}
          </div>
          <Actions back={back}><Primary onClick={next}>Continue<ArrowRight /></Primary></Actions>
        </>}

        {step === "ready" && <>
          <LineArtSvg art={treeArt} className="ob-art ob-draw" />
          <h1 className="ob-title ob-in">You're all set,<span className="ob-thin">see you in Today.</span></h1>
          <p className="ob-sub ob-in">Your Getting started list is waiting. It ticks itself off as you go.</p>
          <Actions back={back}><Primary onClick={finish}>Get started<ArrowRight /></Primary></Actions>
        </>}
      </div>
    </main>

    <footer className="ob-foot"><StepDots count={STEPS.length} index={index} /></footer>
    {!ready && <Intro art={logoArt} onDone={() => setReady(true)} />}
  </div>;
}

function Head({ title, thin, sub }: { title: string; thin: string; sub: string }) {
  return <>
    <h1 className="ob-title ob-in">{title}<span className="ob-thin">{thin}</span></h1>
    <p className="ob-sub ob-in">{sub}</p>
  </>;
}
function Actions({ back, children }: { back?: () => void; children: ReactNode }) {
  return <div className="ob-actions ob-in">
    {back && <button type="button" className="ob-btn ob-ghost" style={{ marginRight: "auto" }} onClick={back}><ArrowLeft />Back</button>}
    {children}
  </div>;
}
const Primary = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button type="button" className="ob-btn ob-primary" onClick={onClick}>{children}</button>;
const Ghost = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button type="button" className="ob-btn ob-ghost" onClick={onClick}>{children}</button>;

function ImportBar({ onDone }: { onDone: () => void }) {
  const bar = useRef<HTMLDivElement>(null);
  useGSAP(() => { gsap.to(".ob-bar > i", { width: "100%", duration: 1.8, ease: "power1.inOut", onComplete: onDone }); }, { scope: bar });
  return <div ref={bar} className="ob-bar" role="progressbar" aria-label="Importing"><i /></div>;
}

/** After Finish: a stand-in Today with the Getting started card arriving. */
function MockApp({ onRestart }: { onRestart: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    if (stillMotion()) return;
    gsap.timeline()
      .from(root.current, { autoAlpha: 0, duration: 0.5, ease: "sine.out" })
      .from(".ob-getting", { autoAlpha: 0, y: 28, scale: 0.97, filter: "blur(8px)", duration: 0.8, ease: "expo.out", clearProps: "filter" }, 0.2)
      .from(".ob-getting .ob-task", { autoAlpha: 0, y: 8, duration: 0.5, ease: "power3.out", stagger: 0.07 }, 0.45)
      .from(".ob-getting circle + circle", { strokeDasharray: "0 100", duration: 0.9, ease: "power2.out" }, 0.6);
  }, { scope: root });
  return <div ref={root} className="ob-app">
    <aside><i style={{ width: "60%" }} /><i /><i style={{ width: "70%" }} /><i style={{ width: "50%" }} /></aside>
    <main>
      <h1>Today</h1>
      <div className="ob-card ob-getting">
        <header><svg viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r="15" /><circle cx="18" cy="18" r="15" pathLength={100} strokeDasharray="14 100" /></svg>
          <div><strong>Getting started</strong><small>1 of 7 done</small></div></header>
        {[["Set up todalo", true], ["Add a task", false], ["Check off a task", false]].map(([title, done]) =>
          <div key={String(title)} className="ob-task" data-done={done || undefined}><span className="ob-check">{done && <Check />}</span><span className="ob-task-title">{title}</span></div>)}
      </div>
      <p style={{ marginTop: 24 }}><Button type="button" variant="outline" onClick={onRestart}><RotateCcw data-icon="inline-start" />Run onboarding again</Button></p>
    </main>
  </div>;
}

function Panel({ tuning, onChange, onReplay, onClose }: { tuning: Tuning; onChange(t: Tuning): void; onReplay(): void; onClose(): void }) {
  const dark = document.documentElement.classList.contains("dark");
  const [, rerender] = useState(0);
  return <aside aria-label="Onboarding lab" className="ui fixed top-3 right-3 z-[80] flex max-h-[calc(100vh-1.5rem)] w-72 flex-col overflow-y-auto rounded-xl border border-border bg-background text-sm shadow-popover">
    <div className="flex items-center justify-between px-3 pt-3 pb-2">
      <PanelTitle>Onboarding lab</PanelTitle>
      <div className="flex gap-0.5">
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Replay from the intro" title="Replay" onClick={onReplay}><RotateCcw /></Button>
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Hide the panel" title="Hide" onClick={onClose}><X /></Button>
      </div>
    </div>
    <ControlSection>
      <div className="grid gap-2 px-3">
        <SegmentedControl name="Backdrop" value={tuning.variant} onValueChange={(value) => onChange({ ...tuning, variant: value as FooterVariant })}
          options={FOOTER_VARIANTS.map(value => ({ label: value[0]!.toUpperCase() + value.slice(1), value }))} />
        <SegmentedControl name="Theme" value={dark ? "dark" : "light"} onValueChange={(value) => { setDark(value === "dark"); rerender(n => n + 1); }}
          options={[{ label: "Light", value: "light" }, { label: "Dark", value: "dark" }]} />
      </div>
      <ControlList>
        <ControlItem><SliderControl name="Backdrop (light)" value={tuning.intensity} min={0} max={1} step={0.02} onValueChange={(value) => onChange({ ...tuning, intensity: value })} /></ControlItem>
        <ControlItem><SliderControl name="Backdrop (dark)" value={tuning.darkIntensity} min={0} max={1} step={0.02} onValueChange={(value) => onChange({ ...tuning, darkIntensity: value })} /></ControlItem>
        <ControlItem><SliderControl name="Backdrop speed" value={tuning.speed} min={0} max={3} step={0.05} unit="×" onValueChange={(value) => onChange({ ...tuning, speed: value })} /></ControlItem>
        <ControlItem><SliderControl name="Motion speed" value={tuning.timeScale} min={0.2} max={2} step={0.05} unit="×" onValueChange={(value) => onChange({ ...tuning, timeScale: value })} /></ControlItem>
      </ControlList>
    </ControlSection>
  </aside>;
}

const root = createRoot(document.getElementById("root")!);
root.render(<Lab />);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
