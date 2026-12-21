import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { createPortal } from "react-dom";
import { CalendarDays, Check, Flag, Hash, Inbox, LoaderCircle, Mic, Pause, Repeat2, Tag, X } from "lucide-react";
import type { RambleTodo } from "@todalo/ramble";
import { startRambleCapture } from "@todalo/ramble/audio";
import { AccountTransportError, nativeAccountError } from "./errors";
import { commitStaged, createRambleRecorder, detailsAsTodo, dueTone, PERMISSION_DENIED, todoAsTask, type RambleRecorderDependencies, type RambleView } from "./ramble";
import { metadataReads, projectReads, queries, session } from "./runtime";
import { nativeFeedback } from "./feedback";
import { dueLabel, operationId } from "./tasks";
import { Composer, SmartDates } from "./composer";
import { playCue } from "./sounds";
import { markStep } from "./onboarding";
import { CoachSettingsScreen, SproutVoice } from "./coach-screens";

const pad = (value: number) => String(value).padStart(2, "0");
const localDateTime = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
// A revoked session signs the UI out, as runtime.ts does for queries.
const signedOut = (error: unknown) => { if (error instanceof AccountTransportError && error.code === "UNAUTHENTICATED") void session.refresh(); throw error; };

export type MicAccess = "granted" | "denied" | "prompt" | "restricted";
/** The OS microphone permission (microphone.rs); `request` shows the system prompt if never asked. The browser has no such read: "prompt". */
export const microphoneAccess = (request: boolean): Promise<MicAccess> =>
  isTauri() ? invoke<MicAccess>("microphone_access", { request }) : Promise.resolve("prompt");

/** Ramble's socket, microphone and save for this platform (also the rituals' spoken context). */
/** `dictation`: words only (the Evening review's mic); the server runs no task model. */
export function platform(options: { defaultDueDate: string | null; smartRecognition: boolean; dictation?: boolean }): RambleRecorderDependencies {
  return {
    socketUrl: async () => {
      // Browser: same-origin socket, HttpOnly cookie + exact Origin check.
      if (!isTauri()) return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/ramble/ws`;
      // Native: Rust mints a 30-second one-use ticket with the Keychain bearer;
      // the bearer itself never reaches JavaScript.
      try { return (await invoke<{ url: string }>("ramble_socket")).url; }
      catch (error) { return signedOut(nativeAccountError(error)); }
    },
    openSocket: (url) => new WebSocket(url),
    // Native: ask the OS first (its prompt, or its remembered answer); a "no" reads as the
    // browser's NotAllowedError, so Ramble shows PERMISSION_DENIED with Open System Settings.
    capture: async (capture) => {
      if (isTauri() && await microphoneAccess(true) !== "granted") throw new DOMException("Microphone access is off", "NotAllowedError");
      return startRambleCapture(capture);
    },
    // As the legacy modal: the server applies the account's smart-date setting.
    startOptions: () => ({
      smartRecognition: options.smartRecognition,
      referenceDate: localDateTime(new Date()),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      projectId: null, defaultDueDate: options.defaultDueDate,
      ...options.dictation && { dictation: true },
    }),
    commit: (input) => commitStaged(input).then(saved => { markStep("ramble"); return saved; }, signedOut),
    operationId: () => operationId(),
  };
}

const STATUS = {
  connecting: "Connecting…", starting: "Starting microphone…", listening: "Listening", paused: "Microphone paused",
  error: "Capture paused", committing: "Adding tasks…", committed: "Tasks added",
} as const;
const WAVE_BARS = 24;
const WAVE_TICK_MS = 50;
const deadlineLabel = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const INTRO_SEEN = "todalo.ramble-intro";
/** A slight, stable lean per card, so the stack reads as paper rather than a table. */
const lean = (index: number) => [-1.1, 0.8, -0.6, 1, -0.8, 0.5][index % 6];
const examples = [
  { title: "Finish Q3 budget", chips: [["project", "Inbox"], ["tomorrow", "Tomorrow"], ["p1", "P1"], ["label", "Finance"]] },
  { title: "Schedule team sync", chips: [["project", "# Work"]] },
  { title: "Buy milk after work", chips: [["project", "Inbox"], ["today", "Today"], ["label", "Groceries"]] },
] as const;

/** A scrolling loudness history (legacy RambleWave): newest on the right, so silence reads as silence. */
function RambleWave({ analyser }: { analyser: AnalyserNode | null }) {
  const barsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bars = Array.from(barsRef.current?.children ?? []) as HTMLElement[];
    if (!analyser) { bars.forEach((bar) => { bar.style.transform = ""; }); return; }
    const samples = new Float32Array(analyser.fftSize);
    const history: number[] = Array(WAVE_BARS).fill(0);
    let frame = 0;
    let last = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < WAVE_TICK_MS) return;
      last = now;
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += sample * sample;
      // Map -55 dBFS (room noise) .. -15 dBFS (loud speech) to 0..1.
      const db = 10 * Math.log10(sum / samples.length || 1e-10);
      history.shift();
      history.push(Math.max(0, Math.min(1, (db + 55) / 40)));
      bars.forEach((bar, index) => { bar.style.transform = `scaleY(${0.15 + history[index] * 0.85})`; });
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [analyser]);
  return <div ref={barsRef} className="ramble-wave" data-active={!!analyser} aria-hidden="true">
    {Array.from({ length: WAVE_BARS }, (_, index) => <span key={index} />)}
  </div>;
}

/** Legacy Ramble modal (apps/web ramble-modal.tsx) as a screen. Leaving it discards unsaved tasks. */
export function RambleScreen() {
  const userId = useSyncExternalStore(session.subscribe, session.getSnapshot).account?.user.id ?? "";
  const smartRecognition = useContext(SmartDates);
  const [params] = useSearchParams();
  const date = params.get("date");
  const defaultDueDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const navigate = useNavigate();
  const { key } = useLocation();
  const close = () => { if (key !== "default") void navigate(-1); else void navigate("/today"); };
  const projects = useQuery({ ...projectReads.list(userId), enabled: Boolean(userId) }).data ?? [];
  const [view, setView] = useState<RambleView | null>(null);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  // The staged card being edited by hand, with its draft text.
  const [editing, setEditing] = useState<string | null>(null);
  // Free without a task model: the Coach's provider cards, inline (Ramble runs on the same provider).
  const [configuring, setConfiguring] = useState(false);
  // ponytail: options are read once per screen visit; the setting changes elsewhere.
  const recorder = useMemo(() => createRambleRecorder(platform({ defaultDueDate, smartRecognition }), setView), []); // eslint-disable-line react-hooks/exhaustive-deps

  // First time (never asked for the microphone, or never seen in this browser): the intro, then the session.
  const [intro, setIntro] = useState<boolean | null>(null);
  useEffect(() => {
    const first = isTauri() ? microphoneAccess(false).then(access => access === "prompt") : Promise.resolve(!localStorage.getItem(INTRO_SEEN));
    void first.then(setIntro, () => setIntro(false));
  }, []);
  const labels = useQuery({ ...metadataReads.list(userId), enabled: Boolean(userId) }).data?.labels ?? [];

  useEffect(() => {
    if (intro !== false) return;
    recorder.open();
    // No background recording: stop as soon as the app is hidden or suspended.
    const hidden = () => { if (document.visibilityState === "hidden") recorder.interrupt(); };
    const leave = () => recorder.interrupt();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leave);
      recorder.dispose();
    };
  }, [recorder, intro]);

  // Labels are empty until permission is granted, so list again once listening.
  const listening = view?.status === "listening";
  useEffect(() => {
    let disposed = false;
    const media = navigator.mediaDevices;
    const enumerate = () => media?.enumerateDevices()
      .then((devices) => { if (!disposed) setMicrophones(devices.filter((device) => device.kind === "audioinput" && device.deviceId)); })
      .catch(() => {});
    void enumerate();
    media?.addEventListener("devicechange", enumerate);
    return () => { disposed = true; media?.removeEventListener("devicechange", enumerate); };
  }, [listening]);

  // Sound cues: the microphone is ready, a task was added, the tasks were saved.
  const phase = view?.status;
  const staged = view?.state?.todos.length ?? 0;
  const seen = useRef({ phase, staged });
  useEffect(() => {
    const before = seen.current;
    if (phase === "listening" && before.phase !== "listening" && before.phase !== "paused") playCue("ramble-ready");
    else if (phase === "committed" && before.phase !== "committed") playCue("ramble-saved");
    else if (staged > before.staged) { playCue("ramble-added"); nativeFeedback.play("taskStaged"); }
    seen.current = { phase, staged };
  }, [phase, staged]);

  const committed = view?.status === "committed";
  useEffect(() => {
    if (!committed) return;
    // A batch can land in any view: refetch everything the user can see.
    void queries.invalidateQueries({ queryKey: ["user", userId] });
    close();
  }, [committed]); // eslint-disable-line react-hooks/exhaustive-deps

  const busy = view?.status === "committing" || committed;
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) { recorder.dispose(); close(); } };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = () => { recorder.dispose(); close(); };
  if (intro) return createPortal(<div className="ramble-immersive" role="dialog" aria-modal="true" aria-labelledby="ramble-title">
    <div className="ramble-sheet" data-intro="">
      <header className="ramble-top"><button type="button" className="ramble-round ramble-close" aria-label="Close Ramble" onClick={leave}><X /></button></header>
      <ul className="ramble-staged ramble-examples" aria-hidden="true">
        {examples.map((example, index) => <li key={example.title} className="ramble-card" style={{ "--lean": `${lean(index)}deg`, "--delay": `${index * 120 + 100}ms` } as React.CSSProperties}>
          <span className="ramble-card-check" />
          <div className="ramble-card-body">
            <p className="ramble-card-title">{example.title}</p>
            <div className="ramble-chips">{example.chips.map(([tone, text]) => <span key={text} className="ramble-chip" data-tone={tone}>
              {tone === "project" ? text.startsWith("#") ? <Hash /> : <Inbox /> : tone === "label" ? <Tag /> : tone === "p1" ? <Flag /> : <CalendarDays />}{text.replace("# ", "")}
            </span>)}</div>
          </div>
        </li>)}
      </ul>
      <footer className="ramble-dock">
        <div className="ramble-status">
          <h1 id="ramble-title">Dictate tasks with Ramble</h1>
          <p>Talk through your tasks with dates, projects and more.{isTauri() && " Enable microphone access to get started."}</p>
        </div>
        <button type="button" className="ramble-continue" onClick={() => { localStorage.setItem(INTRO_SEEN, "1"); setIntro(false); }}>Continue</button>
      </footer>
    </div>
  </div>, document.body);
  if (!view) return null;
  const todos = view.state?.todos ?? [];
  const active = view.status === "listening";
  const count = `${todos.length} ${todos.length === 1 ? "task" : "tasks"}`;
  const microphone = microphones.find((device) => device.deviceId === view.deviceId)?.label || "Default microphone";
  const loading = view.status === "connecting" || view.status === "starting";
  const headline = view.needsSetup === "model" ? "Connect an AI model" : view.needsSetup === "voice" ? "Set up voice capture" : busy ? STATUS[view.status] : view.pending > 0 ? "Understanding…" : loading ? "Getting ready…" : active ? "Listening…" : STATUS[view.status];
  const subline = loading ? (view.status === "starting" ? "Allow microphone access if you're asked." : "Connecting to Ramble.")
    : !active ? (view.error ? "" : "Tap the microphone to keep going.")
    : todos.length ? `${count} so far. Say “done” or tap the check to add them.` : "Say everything you need to get done.";
  const status = `${headline} ${subline}`;

  function card(todo: RambleTodo, index: number, nested = false) {
    const project = projects.find((item) => item.id === todo.projectId);
    const due = todo.dueDate ? new Date(`${todo.dueDate}T${todo.startTime ?? "00:00"}:00`) : null;
    // A local guess the model has not confirmed yet: dimmed and not removable.
    const provisional = view!.provisionalIds.includes(todo.id);
    const editable = !busy && view!.connected && !provisional;
    // The quick add card, as ⌘E edits a task; ✓ sends the whole card back to the session.
    if (editing === todo.id) return <li key={todo.id} className={`ramble-card-edit${nested ? " nested" : ""}`}>
      <Composer startOpen variant="edit" editing={todoAsTask(todo)} dueDate={() => todoAsTask(todo).dueDate} projectId={todo.projectId}
        onCancel={() => setEditing(null)} onUpdate={async (details, projectId) => { recorder.edit(detailsAsTodo(todo, details, projectId)); }} />
    </li>;
    const names = todo.labelIds.map(id => labels.find(label => label.id === id)?.name).filter(Boolean);
    return <li key={todo.id} aria-busy={provisional} className={`ramble-card${nested ? " nested" : ""}${provisional ? " provisional" : ""}`}
      style={{ "--lean": `${lean(index)}deg` } as React.CSSProperties}>
      <span className="ramble-card-check" aria-hidden="true" />
      <div className="ramble-card-body">
        <button type="button" className="ramble-card-text" disabled={!editable} aria-label={`Edit ${todo.title}`} onClick={() => setEditing(todo.id)}>
          <p className="ramble-card-title">{todo.title}</p>
          {todo.description && <p className="ramble-card-description">{todo.description}</p>}
        </button>
        <div className="ramble-chips">
          <span className="ramble-chip" data-tone="project">{project ? <Hash /> : <Inbox />}{project?.name ?? "Inbox"}</span>
          {due && <span className="ramble-chip" data-tone={dueTone(todo.dueDate!)}><CalendarDays />{dueLabel(due.toISOString())}{todo.endTime && `–${todo.endTime}`}</span>}
          {todo.recurrence && <span className="ramble-chip" data-tone="repeat"><Repeat2 />Every {todo.recurrence.n > 1 ? `${todo.recurrence.n} ${todo.recurrence.unit}s` : todo.recurrence.unit}</span>}
          {todo.priority < 4 && <span className="ramble-chip" data-tone={`p${todo.priority}`} aria-label={`Priority ${todo.priority}`}><Flag />P{todo.priority}</span>}
          {todo.deadline && <span className="ramble-chip" data-tone="deadline">Deadline {deadlineLabel(todo.deadline)}</span>}
          {names.length > 0 ? names.map(name => <span key={name} className="ramble-chip" data-tone="label"><Tag />{name}</span>)
            : todo.labelIds.length > 0 && <span className="ramble-chip" data-tone="label"><Tag />{todo.labelIds.length} label{todo.labelIds.length > 1 ? "s" : ""}</span>}
        </div>
      </div>
      <button type="button" className="ramble-card-remove" disabled={busy || !view!.connected || provisional} aria-label={`Remove ${todo.title}`} onClick={() => recorder.remove(todo.id)}><X /></button>
    </li>;
  }

  let index = 0;
  return createPortal(<div className="ramble-immersive" role="dialog" aria-modal="true" aria-labelledby="ramble-title" aria-describedby="ramble-help">
    <section className="ramble-sheet" data-status={view.status}>
      <header className="ramble-top">
        <button type="button" className="ramble-round ramble-close" aria-label="Discard and close Ramble" title="Discard and close" disabled={busy} onClick={leave}><X /></button>
        <h1 id="ramble-title" className="sr-only">Ramble</h1>
        {microphones.length > 1 && <select className="ramble-mic" aria-label="Choose microphone" title={microphone} value={view.deviceId}
          disabled={busy || view.understandingFailed || view.status === "starting"} onChange={(event) => recorder.selectMicrophone(event.target.value)}>
          <option value="">Default microphone</option>
          {microphones.map((device, number) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${number + 1}`}</option>)}
        </select>}
      </header>
      <p id="ramble-help" className="sr-only">Speak your tasks. Say “sub-task” to nest tasks, “top level” to return, “undo” to go back, or “done” to add everything. Leaving discards unsaved tasks.</p>
      <span role="status" aria-live="polite" className="sr-only">{status}</span>
      <div className="ramble-staged" aria-label={configuring ? (view.needsSetup === "voice" ? "Voice capture" : "AI model") : "Staged tasks"}>
        {configuring ? <div className="ramble-setup">{view.needsSetup === "voice" ? <SproutVoice userId={userId} /> : <CoachSettingsScreen userId={userId} providersOnly />}</div>
          : todos.length
          ? <ul>{todos.filter((todo) => !todo.parentId).flatMap((todo) => [card(todo, index++), ...todos.filter((child) => child.parentId === todo.id).map((child) => card(child, index++, true))])}</ul>
          : <div className="ramble-empty">{loading ? <LoaderCircle className="spin" aria-hidden="true" /> : <><p>Try saying</p><p>“Buy groceries tomorrow at 5pm and call Mia about the trip”</p></>}</div>}
      </div>
      <footer className="ramble-dock">
        {view.error && <div className="ramble-error">
          <p role="alert">{view.error}</p>
          {view.error === PERMISSION_DENIED && isTauri() && <button type="button" className="ramble-pill" onClick={() => void invoke("open_microphone_settings")}>Open System Settings</button>}
          {view.needsSetup && (configuring
            ? <button type="button" className="ramble-pill" onClick={() => { setConfiguring(false); recorder.open(); }}>Try Ramble again</button>
            : <button type="button" className="ramble-pill" onClick={() => setConfiguring(true)}>{view.needsSetup === "voice" ? "Set up" : "Configure"}</button>)}
          {view.understandingFailed && view.connected
            ? <button type="button" className="ramble-pill" disabled={view.pending > 0} onClick={() => recorder.retryUnderstanding()}>Retry understanding</button>
            : !view.connected && !busy && <button type="button" className="ramble-pill" onClick={() => recorder.open()}>Start a new session</button>}
        </div>}
        {view.state?.mode === "sub-task" && <p className="ramble-mode">Capturing sub-tasks</p>}
        <div className="ramble-status" aria-hidden="true"><strong>{headline}</strong>{subline && <span>{subline}</span>}</div>
        <div className="ramble-controls">
          <button type="button" className="ramble-round" aria-label={active ? "Pause listening" : "Resume listening"} title={microphone}
            disabled={!view.connected || busy || view.understandingFailed || view.status === "starting"} onClick={() => recorder.toggle()}>
            {loading ? <LoaderCircle className="spin" /> : active ? <Pause fill="currentColor" strokeWidth={0} /> : <Mic />}
          </button>
          <RambleWave analyser={active ? view.analyser : null} />
          <button type="button" className="ramble-round ramble-confirm" aria-label={`Add ${count}`} title="Add tasks" disabled={busy || !todos.length} onClick={() => recorder.commit()}>
            {busy ? <LoaderCircle className="spin" /> : <Check />}
          </button>
        </div>
      </footer>
    </section>
  </div>, document.body);
}
