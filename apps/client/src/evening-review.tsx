// The Evening review, redesigned 2026-11-30 (.scratch/review-redesign): a short
// full-window wind-down with Sprout in six steps: Feel → Better → Stop → Goals →
// Energy → Wrap up. Every answer can be typed or spoken where it is free text
// (Better, Stop); ratings use one tactile slider that ticks at each step.
// Nothing is saved until Finish, except rescheduling or completing open tasks,
// which are ordinary task writes. Skipping is always allowed.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, BatteryLow, Calendar, Check, Mic, Square, Volume2, VolumeX, X, Zap } from "lucide-react";
import { projectReads, reads, ritualReads } from "./runtime";
import { goalGuess, moods, type DayItem, type EveningReviewDto, type ProgressRating, type RatingDto, type Reflection, type RunStatus } from "./rituals";
import { BIG, SproutDrop } from "./sprout";
import { Sprout as SproutMark } from "./sprout-face";
import { hapticsSupported, nativeFeedback } from "./feedback";
import { sounds } from "./sounds";
import { Popover } from "./popover";
import { DatePanel } from "./composer";
import { shortDateLabel, todaySections, type TaskDto } from "./tasks";
import { hasDueTime, movedDetails } from "./schedule";
import { useTaskWrites } from "./task-writes";
import { goalColorValue } from "./goals";
import { reviewTurn, speak, stopSpeaking, talkPreference, useDictation, voiceSettings, withoutTags, type ReviewTurn } from "./voice";
import { SproutVoice } from "./coach-screens";
import { openPaywall, trialAvailable } from "./paywall";
import { TRIAL_DAYS } from "../../../packages/server/src/plans";
import "./evening-review.css";

export interface ReviewGoal { goalId: string; title: string; color: Parameters<typeof goalColorValue>[0] }
type Step = "feel" | "better" | "stop" | "goals" | "energy" | "wrap";
const STEPS: readonly Step[] = ["feel", "better", "stop", "goals", "energy", "wrap"];
/** The slider's five progress steps, low to high (stored as ProgressRating). */
const PROGRESS: readonly ProgressRating[] = ["not_relevant", "little", "mixed", "solid", "massive"];
const PROGRESS_LABELS = ["None", "Little", "Mixed", "Solid", "Massive"] as const;
const HINTS = {
  better: ["Started late", "Skipped a break", "Too long on messages"],
  stop: ["Phone in bed", "Yes to every meeting", "Snoozing the alarm"],
} as const;

// ---------- small pieces ----------

/** A soft click for Mac and web (no app haptics there); iPhone gets a selection haptic. */
let audio: AudioContext | null = null;
function tick() {
  nativeFeedback.play("sliderStep");
  if (hapticsSupported || !sounds.enabled()) return;
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime, osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = "triangle"; osc.frequency.setValueAtTime(2400, t); osc.frequency.exponentialRampToValueAtTime(900, t + .02);
    gain.gain.setValueAtTime(.04, t); gain.gain.exponentialRampToValueAtTime(.0001, t + .03);
    osc.connect(gain).connect(audio.destination); osc.start(t); osc.stop(t + .035);
  } catch { /* no audio: the slider still works */ }
}

/**
 * The review's one slider: drags freely, ticks (haptic or click) at each of
 * its `names.length` steps, and springs onto the nearest step on release.
 * A native range input underneath keeps keyboard and screen readers working.
 */
export function TactileSlider({ names, value, onChange, onCommit, label, guess = false, small = false }: {
  names: readonly string[]; value: number; label: string; guess?: boolean; small?: boolean;
  onChange?(value: number): void; onCommit(step: number): void;
}) {
  const max = names.length - 1;
  const [raw, setRaw] = useState(value);
  const [snap, setSnap] = useState(false);
  const [bump, setBump] = useState(0);
  const step = Math.round(raw);
  const last = useRef(step);
  useEffect(() => { setRaw(value); last.current = Math.round(value); }, [value]);
  const move = (next: number) => {
    setSnap(false); setRaw(next); onChange?.(next);
    const at = Math.round(next);
    if (at !== last.current) { last.current = at; tick(); setBump(count => count + 1); }
  };
  const commit = (at = Math.round(raw)) => { setSnap(true); setRaw(at); onChange?.(at); onCommit(at); if (at !== last.current) { last.current = at; tick(); } };
  // Arrow keys, Home and End move one whole step (a free-dragging range would creep).
  const keys = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    const to = event.key === "Home" ? 0 : event.key === "End" ? max : by === undefined ? null : Math.min(max, Math.max(0, Math.round(raw) + by));
    if (to === null) return;
    event.preventDefault(); event.stopPropagation(); commit(to);
  };
  return <div className={`er-slider${small ? " small" : ""}${guess ? " guess" : ""}${snap ? " snap" : ""}`} style={{ "--p": raw / max } as React.CSSProperties}>
    <div className="er-track"><div className="er-fill" />
      {names.map((name, index) => <i key={name} className={index <= step ? "on" : ""} style={{ left: `calc(${index / max} * (100% - var(--tw)) + var(--tw) / 2)` }} />)}
    </div>
    <input type="range" min={0} max={max} step="any" value={raw} aria-label={label} aria-valuetext={names[step]}
      onChange={event => move(Number(event.target.value))} onPointerUp={() => commit()} onKeyDown={keys} onBlur={() => { if (raw !== Math.round(raw)) commit(); }} />
    <div key={bump} className={`er-thumb${bump ? " bump" : ""}`} />
  </div>;
}

/** Sprout in the drop as a React element; `mood` 0..1 drives only its face. */
function Sprout({ mood, state, size = 156 }: { mood: number; state: "idle" | "listen" | "done"; size?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const drop = useRef<SproutDrop | null>(null);
  useEffect(() => {
    drop.current = new SproutDrop(host.current!, size / 2 - 12, size * .7, BIG);
    return () => { drop.current?.destroy(); drop.current = null; };
  }, [size]);
  useEffect(() => { drop.current?.setMood(mood); }, [mood]);
  useEffect(() => { drop.current?.set(state); }, [state]);
  return <div ref={host} className="er-sprout" role="img" aria-label={`Sprout looks ${moods[Math.round(mood * 6)]!.toLowerCase()}`} />;
}

const minutesOf = (item: DayItem) => item.start && item.end ? Math.max(0, Math.round((Date.parse(item.end) - Date.parse(item.start)) / 60_000)) : null;
const clock = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
const duration = (minutes: number | null) => minutes === null || minutes === 0 ? "" : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`;
const keyOf = (item: Pick<DayItem, "kind" | "id">) => `${item.kind}:${item.id}`;

// ---------- the review ----------

export function EveningReview({ userId, period, status, goals, pending, onFinish, onSkip, onClose }: {
  userId: string; period: string; status: RunStatus | null; goals: ReviewGoal[]; pending: boolean;
  onFinish(ratings: RatingDto[], reflection: Reflection): void; onSkip(): void; onClose(): void;
}) {
  const evening = useQuery(ritualReads.evening(userId));
  if (evening.status === "pending") return <Shell onClose={onClose}><p className="er-sub">Getting your day…</p></Shell>;
  if (!evening.data) return <Shell onClose={onClose}><p className="er-sub">Couldn't load today. <button type="button" className="er-link" onClick={() => void evening.refetch()}>Try again</button></p></Shell>;
  return <Review key={evening.data.period} userId={userId} period={period} status={status} goals={goals} data={evening.data} pending={pending} onFinish={onFinish} onSkip={onSkip} onClose={onClose} />;
}

function Shell({ onClose, children }: { onClose(): void; children: ReactNode }) {
  return <div className="er-root" role="dialog" aria-modal="true" aria-label="Evening review">
    <div className="er-top"><button type="button" className="er-icon" aria-label="Close" onClick={onClose}><X /></button></div>
    <div className="er-center">{children}</div>
  </div>;
}

function Review({ userId, status, goals, data, pending, onFinish, onSkip, onClose }: {
  userId: string; period: string; status: RunStatus | null; goals: ReviewGoal[]; data: EveningReviewDto; pending: boolean;
  onFinish(ratings: RatingDto[], reflection: Reflection): void; onSkip(): void; onClose(): void;
}) {
  const saved = data.reflection;
  const [stepIndex, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const [mood, setMood] = useState(saved?.mood ?? 3);
  const [better, setBetter] = useState<string[]>(saved?.better ?? []);
  const [stop, setStop] = useState<string[]>(saved?.stop ?? []);
  const [kept, setKept] = useState<boolean | null>(saved?.kept ?? null);
  const [energy, setEnergy] = useState<Record<string, "energizing" | "draining">>(() => Object.fromEntries((saved?.energy ?? []).map(item => [keyOf(item), item.rating])));
  const guesses = useMemo(() => Object.fromEntries(data.goals.map(goal => [goal.goalId, goalGuess(goal)])), [data.goals]);
  const [ratings, setRatings] = useState<Record<string, ProgressRating>>(() => Object.fromEntries(data.ratings.map(rating => [rating.goalId, rating.rating])));
  const [draft, setDraft] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const today = useQuery(reads.today(userId));
  const projects = useQuery(projectReads.list(userId));
  const { update, actions } = useTaskWrites(userId);

  const steps = STEPS.filter(step => step !== "goals" || goals.length > 0);
  const step = steps[stepIndex]!;
  const notes = step === "better" ? better : step === "stop" ? stop : null;
  const setNotes = step === "better" ? setBetter : setStop;
  const addNote = (text: string, to = notes ? step : null) => {
    const items = text.split(/(?<=[.!?])\s+|\n+/).map(item => item.trim().replace(/[.!?]+$/, "")).filter(Boolean).map(item => item.slice(0, 200));
    if ((to === "better" || to === "stop") && items.length) (to === "better" ? setBetter : setStop)(current => [...current, ...items.filter(item => !current.includes(item))].slice(0, 10));
  };
  // Voice review experiment: Sprout reads each step out loud; on Better/Stop
  // what you say goes to the Coach, which asks one follow-up when it is vague.
  const [talk, setTalk] = useState(talkPreference.get);
  const [reply, setReply] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [voiceOff, setVoiceOff] = useState<string | null>(null);
  // Talking needs an ElevenLabs key (Sprout's voice and hearing you): without one, or when it
  // fails, the key form shows right here instead of sending the user to Settings.
  const voiceKey = useQuery({ queryKey: ["user", userId, "voice"], queryFn: voiceSettings, enabled: talk });
  const needsKey = talk && voiceKey.data !== undefined && !voiceKey.data.keyHint && !voiceKey.data.serverVoice;
  const [setup, setSetup] = useState(false);
  const turns = useRef<ReviewTurn[]>([]);
  const at = useRef<string>(step);
  const respond = async (text: string) => {
    if (!talk || !notes || (step !== "better" && step !== "stop")) { addNote(text); return; }
    const asked = step, said = text.slice(0, 2_000);
    setThinking(true);
    const turn = await reviewTurn({ step: asked, mood: Math.round(mood), notes: notes.slice(0, 10), turns: turns.current, said });
    // Moved on meanwhile (Next while talking): keep what was said, stay quiet.
    const moved = at.current !== asked;
    if (!moved) setThinking(false);
    if (!turn?.reply) { addNote(text, asked); return; }
    (asked === "better" ? setBetter : setStop)(turn.notes.slice(0, 10));
    if (moved) return;
    turns.current = [...turns.current, { user: said, sprout: turn.reply }].slice(-4);
    setReply(turn.reply);
    setVoiceOff(await speak(turn.reply));
    if (turn.followUp && at.current === asked) voice.listen();
  };
  const voice = useDictation(text => void respond(text));
  const ratingOf = (goalId: string): ProgressRating => ratings[goalId] ?? guesses[goalId] ?? "not_relevant";

  const finish = () => {
    const reflection: Reflection = {
      mood: Math.round(mood), better, stop, kept: data.lastStop ? kept : null,
      energy: data.day.filter(item => energy[keyOf(item)]).map(item => ({ kind: item.kind, id: item.id, title: item.title.slice(0, 500), rating: energy[keyOf(item)]! })),
    };
    onFinish(goals.map(goal => ({ goalId: goal.goalId, rating: ratingOf(goal.goalId), context: null })), reflection);
    setDone(true);
  };
  const next = () => { if (voice.listening) voice.toggle(); if (stepIndex < steps.length - 1) { setStep(stepIndex + 1); setDraft(""); } else finish(); };
  const back = () => { if (stepIndex > 0) { setStep(stepIndex - 1); setDraft(""); } };
  const rate = (item: DayItem, rating: "energizing" | "draining") => {
    setEnergy(current => { const copy = { ...current }; if (copy[keyOf(item)] === rating) delete copy[keyOf(item)]; else copy[keyOf(item)] = rating; return copy; });
    setFlash(keyOf(item));
  };
  // Mac and web: ↑ / ↓ rate the focused row (as `b then e` / `b then d` elsewhere), Esc closes.
  const onKey = (event: ReactKeyboardEvent) => {
    if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
    const row = (event.target as HTMLElement).closest<HTMLElement>("[data-energy-row]");
    if (row && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      const item = data.day.find(entry => keyOf(entry) === row.dataset.energyRow);
      if (item) { event.preventDefault(); rate(item, event.key === "ArrowUp" ? "energizing" : "draining"); }
    }
  };

  const moodValue = mood / 6;
  const big = step === "feel" || done;
  const projectOf = (id: string | null) => projects.data?.find(project => project.id === id);
  const { overdue, today: dueToday } = todaySections(today.data?.tasks ?? []);
  const open = [...overdue, ...dueToday].filter(task => task.parentId === null);
  const reschedule = (task: TaskDto, day: Date | undefined, time?: { start?: string; end?: string }) =>
    void update.mutateAsync({ id: task.id, details: movedDetails(task, day, time) }).catch(() => undefined);
  const tomorrow = () => { const date = new Date(); date.setDate(date.getDate() + 1); return date; };

  const tone = mood <= 2 ? "[gently] " : mood >= 5 ? "[warmly] " : "";
  const prompts: Record<Step, string> = {
    feel: "[warmly] Hey. How did today feel?",
    better: `${tone}What could have gone better today? No judging, one or two things is plenty.`,
    stop: data.lastStop
      ? `${tone}Last time you wanted to stop ${data.lastStop.items.join(" and ")}. [curious] Did you manage? And is there something you want to stop now?`
      : `${tone}What do you want to stop doing? I'll ask you about it tomorrow evening.`,
    goals: `${tone}How did your goals move? I made a guess from today's tasks. Slide to change it.`,
    energy: `${tone}What gave you energy today, and what drained you?`,
    wrap: open.length ? `${tone}Let's wrap up. ${open.length === 1 ? "One task is" : `${open.length} tasks are`} still open. Move or finish them, so your head can let go.` : "[cheerfully] Nothing left open. Nice.",
  };
  const closing = mood <= 2 ? "[softly] That was a heavy one. You still closed the day, and that counts. Sleep well." : mood >= 5 ? "[warmly] A good day. Sleep well." : "[warmly] Done for today. Sleep well.";
  const current = done ? "done" : step;
  useEffect(() => {
    at.current = current; turns.current = []; setReply(null); setThinking(false);
    if (!talk || needsKey || setup) return;
    let live = true;
    void speak(done ? closing : prompts[step]).then(failed => { if (live) setVoiceOff(failed); if (live && !done && (step === "better" || step === "stop")) voice.listen(); });
    return () => { live = false; stopSpeaking(); };
    // Only a new step (turning talk on, or finishing the voice setup) speaks; mood and lists changing mid-step don't.
  }, [current, talk, needsKey, setup]);
  const toggleTalk = () => { talkPreference.set(!talk); setTalk(!talk); setVoiceOff(null); setSetup(false); };
  const openSetup = () => { if (voice.listening) voice.toggle(); stopSpeaking(); setSetup(true); };
  const voiceSetup = talk && (needsKey || setup) && <div className="er-setup">
    <p className="er-sub">{needsKey ? "To talk with Sprout, add your ElevenLabs key. Sprout speaks with it and hears you through it." : "Check your ElevenLabs key. Sprout's voice is picked in Settings › Coach."}</p>
    {needsKey && trialAvailable() && <p className="er-sub">No key? <button type="button" className="er-link" onClick={() => openPaywall("voice")}>Try Pro free for {TRIAL_DAYS} days</button>, Sprout's voice included.</p>}
    <SproutVoice userId={userId} />
    <div className="er-setup-end">
      <button type="button" className="er-link" onClick={toggleTalk}>Review without talking</button>
      {!needsKey && <button type="button" className="er-link" onClick={() => { setVoiceOff(null); setSetup(false); }}>Done</button>}
    </div>
  </div>;

  const heading = (title: string, sub: ReactNode) => <div className="er-head"><h2 className="er-q">{title}</h2><p className="er-sub">{sub}</p></div>;

  let body: ReactNode;
  if (done) body = <div className="er-done">
    <h2 className="er-q">Done for today.</h2>
    <p className="er-sub">The day is closed. Sleep well.</p>
    <p className="er-summary"><span><b>{moods[Math.round(mood)]}</b> day</span>
      <span><b>{Object.values(energy).filter(value => value === "energizing").length}</b> <Zap aria-label="energizing" /></span>
      <span><b>{Object.values(energy).filter(value => value === "draining").length}</b> <BatteryLow aria-label="draining" /></span>
      {stop[0] && <span>Stop: <b>{stop[0]}</b></span>}</p>
  </div>;
  else if (step === "feel") body = <>
    {heading("How did today feel?", status === "completed" ? "You already reviewed today; finishing again replaces it." : "Slide, or skip any step.")}
    <div className="er-mood">{moods[Math.round(mood)]}</div>
    <TactileSlider names={moods} value={mood} label="How today felt" onChange={setMood} onCommit={setMood} />
    <div className="er-ends"><span>Very unpleasant</span><span>Very pleasant</span></div>
  </>;
  else if (step === "better" || step === "stop") body = <>
    {heading(step === "better" ? "What could have gone better?" : "What do you want to stop?", step === "better" ? "No judging. One or two things is plenty." : "Name it, and Sprout asks about it tomorrow evening.")}
    {step === "stop" && data.lastStop && <>
      <div className="er-label">{data.lastStop.items.length === 1 ? "Last time you wanted to stop" : "Last time you wanted to stop these"}</div>
      <div className="er-list"><div className="er-row"><div className="er-text">{data.lastStop.items.join(" · ")}<small>Did you manage?</small></div>
        <div className="er-seg" role="group" aria-label="Did you manage?">{([[true, "Kept it"], [false, "Slipped"]] as const).map(([value, text]) =>
          <button key={text} type="button" aria-pressed={kept === value} onClick={() => setKept(kept === value ? null : value)}>{text}</button>)}</div></div></div>
    </>}
    {voice.hint && <div className="er-transcript" aria-live="polite">{voice.hint}{voice.failed && talk && <> <button type="button" className="er-link" onClick={openSetup}>Set up talking</button></>}</div>}
    {talk && voiceOff && !voiceSetup && <p className="er-sub">{voiceOff} Sprout's words still show here. <button type="button" className="er-link" onClick={openSetup}>Set up Sprout's voice</button></p>}
    {(thinking || reply) && <div className={`er-says${thinking ? " thinking" : ""}`} aria-live="polite">{thinking ? "Sprout is thinking…" : withoutTags(reply!)}</div>}
    {notes!.length > 0 && <><div className="er-label">{step === "stop" ? "Stopping" : "Next time"}</div>
      <div className="er-list">{notes!.map(note => <div key={note} className="er-row"><div className="er-text">{note}</div>
        <button type="button" className="er-icon small" aria-label={`Remove ${note}`} onClick={() => setNotes(current => current.filter(item => item !== note))}><X /></button></div>)}</div></>}
    <div className="er-chips">{HINTS[step].filter(hint => !notes!.includes(hint)).map(hint =>
      <button key={hint} type="button" className="er-chip" onClick={() => addNote(hint)}>+ {hint}</button>)}</div>
  </>;
  else if (step === "goals") body = <>
    {heading("How did your goals move?", <><SproutMark size={12} still className="er-spark" /> Sprout guessed from today's goal tasks. Slide to change.</>)}
    <div className="er-list">{goals.map(goal => {
      const summary = data.goals.find(item => item.goalId === goal.goalId);
      const value = PROGRESS.indexOf(ratingOf(goal.goalId));
      const guessed = !(goal.goalId in ratings);
      return <div key={goal.goalId} className="er-row er-goal">
        <div className="er-goal-head"><span className="er-dot" style={{ background: goalColorValue(goal.color) }} />
          <div className="er-text">{goal.title}<small>{summary ? `${summary.completed} task${summary.completed === 1 ? "" : "s"} done${summary.keptMinutes ? ` · ${duration(summary.keptMinutes)}` : ""}` : "Nothing linked today"}</small></div>
          <span className="er-rating">{guessed && <span className="er-guess"><SproutMark size={12} still className="er-spark" /> guess · </span>}<b>{PROGRESS_LABELS[value]}</b></span></div>
        <TactileSlider small guess={guessed} names={PROGRESS_LABELS} value={value} label={`Progress on ${goal.title}`}
          onCommit={at => setRatings(current => ({ ...current, [goal.goalId]: PROGRESS[at] ?? "not_relevant" }))} />
      </div>;
    })}</div>
  </>;
  else if (step === "energy") body = <>
    {heading("What gave you energy?", "Tap what energized you or drained you. Sprout learns from this.")}
    {data.day.length === 0 ? <p className="er-empty">Nothing finished or on your calendar today yet.</p> : <>
      <div className="er-dayhead"><span>{data.day.length} today</span><span>{Object.keys(energy).filter(key => data.day.some(item => keyOf(item) === key)).length} of {data.day.length} rated</span></div>
      <div className="er-list">{data.day.map(item => {
        const project = projectOf(item.projectId), rating = energy[keyOf(item)];
        return <div key={keyOf(item)} className={`er-row er-energy${flash === keyOf(item) ? " flash" : ""}`} tabIndex={0} data-energy-row={keyOf(item)} onAnimationEnd={() => setFlash(null)}>
          <time>{clock(item.start)}</time><span className="er-bar" style={{ background: project?.color ?? "var(--border)" }} />
          <div className="er-text">{item.title}<small>{[item.kind === "event" ? "Calendar" : project?.name ?? "Inbox", duration(minutesOf(item))].filter(Boolean).join(" · ")}</small></div>
          <div className={`er-rate${rating ? " rated" : ""}`}>
            <button type="button" aria-pressed={rating === "energizing"} aria-label={`${item.title}: energizing`} onClick={() => rate(item, "energizing")}><Zap /></button>
            <button type="button" aria-pressed={rating === "draining"} aria-label={`${item.title}: draining`} onClick={() => rate(item, "draining")}><BatteryLow /></button>
          </div>
        </div>;
      })}</div></>}
  </>;
  else body = <>
    {heading("Wrap up the day", "Decide once, so your head can let go.")}
    {open.length === 0 ? <p className="er-empty"><Check className="er-spark" /> Nothing left open. Nice.</p> : <>
      {[["Overdue", overdue.filter(task => task.parentId === null), true] as const, ["Not done today", dueToday.filter(task => task.parentId === null), false] as const].filter(([, tasks]) => tasks.length).map(([title, tasks, late]) =>
        <section key={title}>
          <div className="er-label"><span>{title} · {tasks.length}</span>{late && <button type="button" className="er-link" onClick={() => tasks.forEach(task => reschedule(task, tomorrow()))}>Move all to tomorrow</button>}</div>
          <div className="er-list">{tasks.map(task => {
            const project = projectOf(task.projectId), due = task.dueDate ? new Date(task.dueDate) : undefined;
            const days = due ? Math.round((new Date(due).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000) : null;
            const timeOf = (iso: string | null) => iso && hasDueTime(new Date(iso)) ? clock(iso) : "";
            return <div key={task.id} className="er-row er-task">
              <button type="button" className="er-check" aria-label={`Complete ${task.title}`} onClick={() => actions.complete(task)}><Check /></button>
              <div className="er-text">{task.title}<small><span className="er-dot" style={{ background: project?.color ?? "var(--border)" }} />{project?.name ?? "Inbox"}</small></div>
              <Popover label={`Schedule ${task.title}`} triggerClassName={`er-due${days !== null && days < 0 ? " overdue" : days === 0 ? " today" : ""}`}
                trigger={<><Calendar />{shortDateLabel(task) || "No date"}</>}>
                {() => <div className="er-picker">
                  <DatePanel value={due} none="No Date" onPick={day => reschedule(task, day)} />
                  {due && <div className="time-range">
                    <input type="time" aria-label="Start time" defaultValue={timeOf(task.dueDate)} onChange={event => reschedule(task, due, { start: event.target.value })} />
                    <span>to</span>
                    <input type="time" aria-label="End time" defaultValue={timeOf(task.dueDateEnd)} disabled={!timeOf(task.dueDate)} onChange={event => reschedule(task, due, { start: timeOf(task.dueDate), end: event.target.value })} />
                  </div>}
                </div>}
              </Popover>
            </div>;
          })}</div>
        </section>)}
    </>}
    {(better.length > 0 || stop.length > 0) && <><div className="er-label">For tomorrow</div>
      <div className="er-list">{better.slice(0, 1).map(note => <div key={note} className="er-row"><div className="er-text">{note}<small>Do better</small></div></div>)}
        {stop.slice(0, 1).map(note => <div key={note} className="er-row"><div className="er-text">{note}<small>Stop · Sprout asks tomorrow evening</small></div></div>)}</div></>}
  </>;

  const typing = step === "better" || step === "stop";
  return <div className={`er-root${big ? " big" : ""}`} role="dialog" aria-modal="true" aria-label="Evening review" onKeyDown={onKey}
    style={{ "--glow": (.35 + moodValue * .65).toFixed(2) } as React.CSSProperties}>
    <div className="er-top">
      {stepIndex > 0 && !done ? <button type="button" className="er-icon" aria-label="Back" onClick={back}><ArrowLeft /></button>
        : <button type="button" className="er-icon" aria-label="Close" onClick={onClose}><X /></button>}
      <div className="er-dots" aria-label={`Step ${stepIndex + 1} of ${steps.length}`}>{steps.map((item, index) => <b key={item} className={index <= stepIndex ? "on" : ""} />)}</div>
      <button type="button" className={`er-icon${talk ? " on" : ""}`} aria-label={talk ? "Stop talking with Sprout" : "Talk with Sprout"} aria-pressed={talk} title="Talk with Sprout (experiment)" onClick={toggleTalk}>
        {talk ? <Volume2 /> : <VolumeX />}</button>
      {done ? <span className="er-icon-space" /> : stepIndex === 0 && status !== "completed"
        ? <button type="button" className="er-skip" onClick={onSkip} disabled={pending}>Skip review</button>
        : <button type="button" className="er-skip" onClick={next}>Skip</button>}
    </div>
    <div className="er-stage">
      <div className="er-mascot"><Sprout mood={moodValue} state={done ? "done" : voice.listening ? "listen" : "idle"} /></div>
      <div className="er-main"><div className="er-scroll" key={done ? "done" : step}>{voiceSetup || body}</div>
        <div className={`er-say${typing ? "" : " plain"}`}>
          {done ? <button type="button" className="er-next wide" onClick={onClose}>Good night</button> : <>
            {typing && <>
              <input value={draft} placeholder={step === "better" ? "Type one thing, then Enter…" : "Type something to stop, then Enter…"} aria-label="Type an answer"
                onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && draft.trim()) { event.preventDefault(); void respond(draft); setDraft(""); } }} />
              <button type="button" className={`er-mic${voice.listening ? " on" : ""}`} aria-label={voice.listening ? "Stop talking" : "Talk"} aria-pressed={voice.listening} onClick={() => { stopSpeaking(); voice.toggle(); }}>
                {voice.listening ? <Square /> : <Mic />}</button>
            </>}
            {!typing && <span className="er-say-space" />}
            <button type="button" className="er-next" onClick={next} disabled={pending}>{stepIndex === steps.length - 1 ? "Done for today" : "Next"}</button>
          </>}
        </div>
      </div>
    </div>
  </div>;
}

