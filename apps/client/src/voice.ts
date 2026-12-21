// Voice review experiment: Sprout speaks (Eleven v4 Turbo through the API, the
// key never leaves the server) and the Coach answers spoken review turns.
// In Tauri, fixed Rust commands attach the Keychain bearer (voice.rs).
import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { createRambleRecorder, type RambleView } from "./ramble";
import { platform } from "./ramble-screen";
import type { ReviewTurnDto, ReviewTurnInput } from "../../../packages/server/src/coach-review-voice";

export type { ReviewTurnDto };
export type ReviewTurn = ReviewTurnInput["turns"][number];

const STORAGE = "todalo.voice-review";
export const talkPreference = {
  get: () => { try { return localStorage.getItem(STORAGE) === "on"; } catch { return false; } },
  set: (on: boolean) => { try { localStorage.setItem(STORAGE, on ? "on" : "off"); } catch { /* private mode: per session */ } },
};

/** Audio tags ([softly], [laughs]…) are for the voice; the screen shows the words. */
export const withoutTags = (value: string) => value.replace(/\[[^\]]{1,40}\]\s*/g, "").replace(/\s+/g, " ").trim();

const post = async (path: string, body: unknown) => fetch(path, {
  method: "POST", credentials: "same-origin", cache: "no-store",
  headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

/** One spoken turn; null without a Coach provider or on any failure (the review falls back to plain notes). */
export async function reviewTurn(input: ReviewTurnInput): Promise<ReviewTurnDto | null> {
  try {
    if (isTauri()) return await invoke<ReviewTurnDto | null>("coach_review_turn", input);
    const response = await post("/api/v1/coach/review-turn", input);
    return response.ok ? await response.json() as ReviewTurnDto : null;
  } catch { return null; }
}

const UNAVAILABLE = "Sprout's voice is not available right now.";

/** The MP3, or why there is none (the server's message, e.g. a refused own key). */
async function audioOf(text: string): Promise<Blob | string> {
  try {
    if (isTauri()) return new Blob([await invoke<ArrayBuffer>("voice_speak", { text })], { type: "audio/mpeg" });
    const response = await post("/api/v1/voice/speak", { text });
    if (response.ok) return await response.blob();
    return ((await response.json().catch(() => null)) as { message?: string } | null)?.message ?? UNAVAILABLE;
  } catch (error) { return typeof error === "string" ? error : UNAVAILABLE; }
}

/** Settings › Coach › Sprout's voice. `keyHint` is the own key's last four characters. */
export interface VoiceSettingsDto { keyHint: string | null; voiceId: string | null; serverVoice: boolean; keyCheck?: KeyCheck | null }
/** What the own key may do (the server probes ElevenLabs); null when it couldn't tell. */
export type KeyCheck = { valid: false } | { valid: true; speechToText: boolean; textToSpeech: boolean; voicesRead: boolean };
/** `apiKey`: a new key, null removes it, undefined keeps it. */
export interface VoiceSettingsChange { apiKey?: string | null; voiceId: string | null }

export async function voiceSettings(): Promise<VoiceSettingsDto> {
  if (isTauri()) return (await invoke<VoiceSettingsDto | null>("voice_settings"))!;
  const response = await fetch("/api/v1/voice/settings", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error("Couldn't load the voice settings.");
  return response.json() as Promise<VoiceSettingsDto>;
}

export async function saveVoiceSettings(change: VoiceSettingsChange): Promise<VoiceSettingsDto> {
  if (isTauri()) return (await invoke<VoiceSettingsDto | null>("save_voice_settings", { apiKey: change.apiKey ?? null, removeKey: change.apiKey === null, voiceId: change.voiceId }))!;
  const response = await fetch("/api/v1/voice/settings", {
    method: "PUT", credentials: "same-origin", cache: "no-store",
    headers: { "content-type": "application/json" }, body: JSON.stringify(change),
  });
  if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { message?: string } | null)?.message ?? "Couldn't save. Try again.");
  return response.json() as Promise<VoiceSettingsDto>;
}

// One voice at a time: a new line (or stopSpeaking) cuts the current one off.
let current: { audio: HTMLAudioElement; done(): void } | null = null;
let generation = 0;

export function stopSpeaking() {
  generation++;
  if (!current) return;
  current.audio.pause();
  current.done();
}

/** Speaks `text` (tags included); resolves when it ends or is cut off, with why it could not speak (or null). */
export const speak = (text: string) => play(() => audioOf(text.slice(0, 600)));

/** Plays a voice's free preview clip, the same way. */
export const preview = (voiceId: string) => play(async () => {
  try {
    if (isTauri()) return new Blob([await invoke<ArrayBuffer>("voice_preview", { voiceId })], { type: "audio/mpeg" });
    const response = await fetch(`/api/v1/voice/voices/${encodeURIComponent(voiceId)}/preview`, { credentials: "same-origin" });
    return response.ok ? await response.blob() : "This voice has no preview.";
  } catch (error) { return typeof error === "string" ? error : "This voice has no preview."; }
});

export interface VoiceOption { id: string; name: string; traits: string[]; mine: boolean }
export interface VoicesDto { voices: VoiceOption[]; message?: string }

export async function voices(): Promise<VoicesDto> {
  if (isTauri()) return (await invoke<VoicesDto | null>("voice_voices")) ?? { voices: [], message: "Couldn't load the voices. Try again." };
  const response = await fetch("/api/v1/voice/voices", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error("Couldn't load the voices. Try again.");
  return response.json() as Promise<VoicesDto>;
}

async function play(load: () => Promise<Blob | string>): Promise<string | null> {
  stopSpeaking();
  const mine = generation;
  const blob = await load();
  if (typeof blob === "string") return mine === generation ? blob : null;
  if (mine !== generation) return null;
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  await new Promise<void>(resolve => {
    const done = () => { if (current?.audio === audio) current = null; URL.revokeObjectURL(url); resolve(); };
    current = { audio, done };
    audio.onended = done; audio.onerror = done;
    audio.play().catch(done);
  });
  return null;
}

/** Dictation through Ramble's capture (as VoiceContext): the phrases come back as text when the user stops. */
export function useDictation(onText: (text: string) => void) {
  const [view, setView] = useState<RambleView | null>(null);
  const recorder = useRef<ReturnType<typeof createRambleRecorder> | null>(null);
  const latest = useRef(onText);
  latest.current = onText;
  const said = (current: RambleView | null) => [current?.heard, current?.partial].filter(Boolean).join(" ");
  const stop = () => {
    const text = said(recorder.current?.view() ?? null);
    recorder.current?.dispose(); recorder.current = null; setView(null);
    if (text) latest.current(text);
  };
  useEffect(() => () => recorder.current?.dispose(), []);
  const open = () => {
    recorder.current = createRambleRecorder(platform({ defaultDueDate: null, smartRecognition: false, dictation: true }), setView);
    recorder.current.open();
  };
  return {
    listening: recorder.current !== null,
    listen: () => { if (!recorder.current) open(); },
    hint: view ? view.error ?? (said(view) || (view.status === "listening" ? "Listening…" : "Starting microphone…")) : null,
    failed: Boolean(view?.error),
    toggle: () => {
      if (recorder.current) { stop(); return; }
      open();
    },
  };
}

const ELEVENLABS_KEYS = "https://elevenlabs.io/app/developers/api-keys";
/** ElevenLabs' API keys page: the system browser on Mac and iOS (a WebView would leave todalo), a new tab on the web. */
export const openElevenLabsKeys = () => isTauri()
  ? void invoke("open_elevenlabs_keys").catch(() => {})
  : void window.open(ELEVENLABS_KEYS, "_blank", "noopener");
