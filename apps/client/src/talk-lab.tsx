// Dev-only lab (talk.html): the "Talk with Sprout" proposal drawn with the app's own
// pieces (evening-review.css, the real Sprout drop, lucide icons), no server.
// ?screen=review | planning | draft | states | dialog-ramble | dialog-question | dialog-draft
// picks the screen; nothing is wired up.
import "@fontsource-variable/geist";
import "./ui/styles.css";
import "./evening-review.css";
import "./talk-lab.css";
import { useEffect, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeft, Check, Keyboard, Mic, Square, Volume2, X } from "lucide-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BIG, SproutDrop, type SproutState } from "./sprout";
import { Sprout as SproutMark } from "./sprout-face";
import { DraftPanel } from "./draft-views";
import type { DraftDto } from "./coach";
import {
  Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FieldLabel, Hint, Label, Progress,
  RadioGroup, RadioGroupItem, Select, SelectTrigger, SelectValue, Textarea,
} from "./ui";

/** The real Sprout in the drop; `mood` 0..1 drives its face. */
function Sprout({ state, mood = .5, size = 156 }: { state: SproutState; mood?: number; size?: number }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const drop = new SproutDrop(host.current!, size / 2 - 12, size * .78, BIG);
    drop.setMood(mood); drop.set(state);
    return () => drop.destroy();
  }, [state, mood, size]);
  return <div ref={host} className="er-sprout" role="img" aria-label={`Sprout, ${state}`} />;
}

type BarState = "idle" | "speaking" | "listening" | "thinking";
/** The proposed voice bar: the review's say bar with the mic as the conversation's state. */
function VoiceBar({ state, caption, next }: { state: BarState; caption: ReactNode; next: string }) {
  return <div className="er-say talk-bar">
    <button type="button" className="er-icon small" aria-label="Type instead"><Keyboard /></button>
    <button type="button" className={`er-mic ${state === "listening" ? "on" : state}`} aria-label={state === "speaking" ? "Stop Sprout" : "Talk"}>
      {state === "speaking" ? <Square /> : state === "thinking" ? <span className="talk-dots"><i /><i /><i /></span> : <Mic />}
    </button>
    <div className="talk-caption">{state === "speaking" && <span className="talk-wave"><i /><i /><i /><i /><i /></span>}{caption}</div>
    <button type="button" className="er-next">{next}</button>
  </div>;
}

function Stage({ top, sprout, children, bar }: { top: ReactNode; sprout: ReactNode; children: ReactNode; bar: ReactNode }) {
  return <div className="er-root" role="dialog" aria-label="Talk with Sprout" style={{ "--glow": ".55" } as React.CSSProperties}>
    <div className="er-top">{top}</div>
    <div className="er-stage">
      <div className="er-mascot">{sprout}</div>
      <div className="er-main"><div className="er-scroll">{children}</div>{bar}</div>
    </div>
  </div>;
}

const Says = ({ children }: { children: ReactNode }) =>
  <div className="er-says"><div className="talk-who">Sprout</div>{children}</div>;
const dots = (count: number, on: number) => <div className="er-dots">{Array.from({ length: count }, (_, index) => <b key={index} className={index < on ? "on" : ""} />)}</div>;
const speaker = <button type="button" className="er-icon on" aria-label="Stop talking with Sprout" aria-pressed="true"><Volume2 /></button>;

// ---------- the normal planning dialog, with voice where it fits ----------

/** Today's planning dialog header, plus one new control: Sprout reads aloud (on). */
function PlanningDialog({ children, footer }: { children: ReactNode; footer: ReactNode }) {
  return <Dialog open><DialogContent size="xl">
    <DialogHeader>
      <DialogTitle className="flex items-center gap-2"><SproutMark size={16} still />Plan with the Coach
        <Button type="button" variant="ghost" size="icon-sm" className="ml-auto mr-8 text-brand" aria-label="Sprout reads aloud" aria-pressed="true" title="Sprout reads aloud"><Volume2 /></Button>
      </DialogTitle>
      <DialogDescription>Talk about a goal; the Coach asks a few questions and drafts new tasks and milestones. Nothing changes until you accept.</DialogDescription>
    </DialogHeader>
    {children}<DialogFooter>{footer}</DialogFooter>
  </DialogContent></Dialog>;
}

/** The voice bar, compact, for dialogs: the same mic states as the stage's bar. */
function DialogVoice({ state, caption }: { state: BarState; caption: ReactNode }) {
  return <div className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-card py-1 pr-3 pl-1">
    <button type="button" className={`er-mic ${state === "listening" ? "on" : state}`} style={{ width: 32, height: 32 }} aria-label={state === "speaking" ? "Stop Sprout" : "Talk"}>
      {state === "speaking" ? <Square /> : state === "thinking" ? <span className="talk-dots"><i /><i /><i /></span> : <Mic />}
    </button>
    <span className="talk-caption text-sm">{state === "speaking" && <span className="talk-wave"><i /><i /><i /><i /><i /></span>}{caption}</span>
  </div>;
}

const goalSelect = <Select items={[{ value: "run", label: "Run a half marathon" }]} value="run">
  <SelectTrigger aria-label="Goal to plan" className="max-w-full"><SelectValue /></SelectTrigger>
</Select>;

const day = (offset: number, h: number, m = 0) => { const date = new Date(); date.setDate(date.getDate() + offset); date.setHours(h, m, 0, 0); return date.toISOString(); };
const labDraft: DraftDto = {
  id: "lab", kind: "plan", period: day(0, 0).slice(0, 10), createdAt: day(0, 9),
  summary: "Three short runs before work this week, and a first 10k checkpoint in March. Your evenings stay free for the launch.",
  items: [
    { id: "a", op: "add", taskId: null, title: "Easy run, 5k", start: day(1, 6, 30), end: day(1, 7, 10), goalId: "run", reason: "Gets you moving before work, while it's quiet.", state: "pending" },
    { id: "b", op: "add", taskId: null, title: "Intervals, 6 × 400m", start: day(3, 6, 30), end: day(3, 7, 15), goalId: "run", reason: "Builds speed for the 10k checkpoint.", state: "pending" },
    { id: "c", op: "add", taskId: null, title: "Run 10k under 60 minutes", start: day(100, 0), end: null, goalId: "run", reason: "A first checkpoint on the way.", state: "pending", criteria: ["10k in one go", "Under 60:00"] },
  ],
};

const screens: Record<string, () => ReactNode> = {
  // 5. Normal planning, first step: everything as today, plus the way into talking.
  "dialog-ramble": () => <PlanningDialog footer={<><Button type="button" variant="outline">Draft now</Button><Button type="button">Continue</Button></>}>
    <DialogBody className="flex min-w-0 flex-col gap-4">
      <Field><FieldLabel>Goal</FieldLabel>{goalSelect}</Field>
      <Field>
        <FieldLabel htmlFor="lab-ramble">What's on your mind about Run a half marathon?</FieldLabel>
        <Textarea id="lab-ramble" rows={4} defaultValue="I signed up for the half in May but I keep skipping runs. Evenings never work because of the launch." />
        <div className="flex flex-wrap items-center gap-2"><Button type="button" variant="outline" size="sm"><Mic />Speak</Button></div>
      </Field>
      <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
        <SproutMark size={28} still />
        <div className="min-w-0 flex-1"><p className="text-sm font-medium">Rather talk it through?</p>
          <p className="text-xs text-muted-foreground">Sprout asks the questions out loud and listens. Full screen, hands-free.</p></div>
        <Button type="button" size="sm"><Mic />Talk it through</Button>
      </div>
    </DialogBody>
  </PlanningDialog>,

  // 6. Normal planning, a question: Sprout read it aloud; the spoken answer picked an option.
  "dialog-question": () => <PlanningDialog footer={<><Button type="button" variant="outline">Draft now</Button><Button type="button">Next</Button></>}>
    <DialogBody className="flex min-w-0 flex-col gap-4">
      <Progress aria-label="Question 2 of up to 5" value={40} />
      <Hint className="text-xs">Question 2 of up to 5 · Run a half marathon</Hint>
      <h3 className="text-sm font-semibold" id="lab-question">When can you train during the week?</h3>
      <RadioGroup aria-labelledby="lab-question" value="Mornings" className="gap-2">
        {["Mornings", "Evenings", "Weekends only", "Something else…"].map(option =>
          <Label key={option} className="flex cursor-pointer items-center gap-2 font-normal"><RadioGroupItem value={option} />{option}</Label>)}
      </RadioGroup>
      <DialogVoice state="listening" caption={<>Listening… <q>mostly before work, like six thirty, three times a week</q></>} />
      <Hint className="text-xs">Sprout picked Mornings from what you said; your own words go along to the Coach.</Hint>
    </DialogBody>
  </PlanningDialog>,

  // 7. Normal planning, the draft: Sprout reads the summary; deciding is the same panel as today.
  "dialog-draft": () => <PlanningDialog footer={<><Button type="button" variant="outline">Plan again</Button><Button type="button">Close</Button></>}>
    <DialogBody className="flex min-w-0 flex-col gap-3">
      <DialogVoice state="speaking" caption="Reading the plan to you · tap to stop" />
      <DraftPanel scope="week" draft={labDraft} drafting={false} deciding={false} message={null} onDraft={() => undefined} onDecide={() => undefined} onOverflow={() => undefined} />
    </DialogBody>
  </PlanningDialog>,

  // 1. Evening review, Stop step, talking: Sprout asked a follow-up and listens.
  review: () => <Stage
    top={<><button type="button" className="er-icon" aria-label="Back"><ArrowLeft /></button>{dots(6, 3)}{speaker}<button type="button" className="er-skip">Skip</button></>}
    sprout={<Sprout state="listen" mood={.3} />}
    bar={<VoiceBar state="listening" caption={<>Listening… <q>usually around eleven, when I'm already tired</q></>} next="Next" />}>
    <div className="er-head"><h2 className="er-q">What do you want to stop?</h2><p className="er-sub">Name it, and Sprout asks about it tomorrow evening.</p></div>
    <div className="er-label">Last time you wanted to stop</div>
    <div className="er-list"><div className="er-row"><div className="er-text">Working after 21:00<small>Did you manage?</small></div>
      <div className="er-seg"><button type="button" aria-pressed="true">Kept it</button><button type="button" aria-pressed="false">Slipped</button></div></div></div>
    <Says>That sounds like a heavy day. When does the scrolling usually start, right after you get into bed?</Says>
    <div className="er-label">Stopping</div>
    <div className="er-list"><div className="er-row"><div className="er-text">Scrolling in bed</div><button type="button" className="er-icon small" aria-label="Remove"><X /></button></div></div>
  </Stage>,

  // 2. Planning, "Talk it through": Sprout read the question and options; the answer was heard.
  planning: () => <Stage
    top={<><button type="button" className="er-icon" aria-label="Close"><X /></button>{dots(5, 2)}{speaker}<button type="button" className="er-skip">Draft now</button></>}
    sprout={<Sprout state="think" mood={.6} />}
    bar={<VoiceBar state="thinking" caption="Sprout is thinking about the next question…" next="Next" />}>
    <div className="er-head">
      <div className="talk-goal"><span className="er-dot" style={{ background: "var(--color-success, #3f9c5a)" }} />Run a half marathon · question 2 of up to 5</div>
      <h2 className="er-q">When can you train during the week?</h2><p className="er-sub">Say it in your own words, or tap an answer.</p>
    </div>
    <div className="talk-options">
      {["Mornings", "Evenings", "Weekends only", "Something else…"].map(option =>
        <button key={option} type="button" className="er-chip" aria-pressed={option === "Mornings"}>{option === "Mornings" ? <><Check size={12} style={{ verticalAlign: -1 }} /> {option}</> : option}</button>)}
    </div>
    <div className="er-transcript">You said: <q style={{ color: "var(--color-foreground)" }}>mostly before work, like six thirty, three times a week</q></div>
  </Stage>,

  // 3. Planning, the draft read aloud: untick what you don't want, accepting stays a tap.
  draft: () => <Stage
    top={<><button type="button" className="er-icon" aria-label="Close"><X /></button>{dots(5, 5)}{speaker}<span className="er-icon-space" /></>}
    sprout={<Sprout state="speak" mood={.75} />}
    bar={<VoiceBar state="speaking" caption="Tap to interrupt" next="Add 3 to my week" />}>
    <div className="er-head">
      <div className="talk-goal"><span className="er-dot" style={{ background: "var(--color-success, #3f9c5a)" }} />Run a half marathon</div>
      <h2 className="er-q">Your plan for the week</h2><p className="er-sub">Untick what you don't want. Nothing changes until you add it.</p>
    </div>
    <Says>Three short runs before work this week, and a first 10k checkpoint in March. Your evenings stay free for the launch.</Says>
    <div className="er-label">This week</div>
    <div className="er-list">
      {[["Easy run, 5k", "Tue 06:30 · 40m"], ["Intervals, 6 × 400m", "Thu 06:30 · 45m"]].map(([title, when]) =>
        <div key={title} className="er-row"><span className="talk-tick"><Check /></span><div className="er-text">{title}</div><span className="talk-when">{when}</span></div>)}
    </div>
    <div className="er-label">Milestone</div>
    <div className="er-list"><div className="er-row"><span className="talk-tick"><Check /></span><div className="er-text">Run 10k under 60 minutes<small>Done when: 10k in one go · under 60:00</small></div><span className="talk-when">Mar 14</span></div></div>
  </Stage>,

  // 4. The voice bar's four states (one component for the review and planning).
  states: () => <div className="talk-sheet">
    <div><h3>Ready</h3><VoiceBar state="idle" caption="Tap the mic and talk, or type" next="Next" /></div>
    <div><h3>Sprout is speaking</h3><VoiceBar state="speaking" caption="Tap to interrupt" next="Next" /></div>
    <div><h3>Listening</h3><VoiceBar state="listening" caption={<>Listening… <q>around eleven</q></>} next="Next" /></div>
    <div><h3>Thinking</h3><VoiceBar state="thinking" caption="Thinking…" next="Next" /></div>
  </div>,
};

const screen = new URLSearchParams(location.search).get("screen") ?? "review";
if (new URLSearchParams(location.search).get("theme") === "dark") document.documentElement.classList.add("dark");
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient()}>{(screens[screen] ?? screens.review!)()}</QueryClientProvider>);
