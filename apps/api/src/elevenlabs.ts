export interface SpeechCallbacks {
  ready(): void;
  transcript(text: string, final: boolean): void;
  error(message: string): void;
}

/** No voice key: the user's own (Free) or todalo's (Pro, Lifetime). Ramble offers Set up (code speech_setup). */
export class SpeechSetupError extends Error {
  constructor() { super("Voice capture needs an ElevenLabs key. Set it up to start talking."); }
}

export interface SpeechConnection {
  audio(bytes: Uint8Array): void;
  finish(): Promise<void>;
  close(): void;
}

// This module runs exclusively in Bun. The credential stays in a header on
// the server-to-provider connection, never in a browser URL or message.
/** todalo's own key, only for plans that include hosted voice (Pro, Lifetime). */
const serverKey = (hosted: boolean) => (hosted && process.env.ELEVENLABS_API_KEY) || null;

/** `meter`: told once, at the end, how many seconds of audio were sent on todalo's key (never on the user's). */
/** Scribe v3 Live (Nov 2026), ElevenLabs' newest live model; RAMBLE_STT_MODEL swaps it without a code change. */
export const sttModel = () => process.env.RAMBLE_STT_MODEL || "scribe_v3_live";

/** ElevenLabs realtime error types, as something the user can act on. */
const speechErrors: Record<string, string> = {
  auth_error: "ElevenLabs refused the key. In ElevenLabs › API keys, turn on Speech to Text for it.",
  quota_exceeded: "Your ElevenLabs credits are used up. Top them up in ElevenLabs, then try again.",
  unaccepted_terms: "Accept ElevenLabs' Speech to Text terms in their dashboard, then try again.",
  rate_limited: "ElevenLabs is busy. Wait a moment and try again.",
  queue_overflow: "ElevenLabs is busy. Wait a moment and try again.",
  resource_exhausted: "ElevenLabs is busy. Wait a moment and try again.",
  session_time_limit_exceeded: "This capture reached ElevenLabs' time limit. Save what you have and start again.",
  insufficient_audio_activity: "No sound reached the speech service. Check your microphone and try again.",
};

export function connectElevenLabs(callbacks: SpeechCallbacks, apiKey?: string | null, hosted = false, meter?: (seconds: number) => void): SpeechConnection {
  const key = apiKey || serverKey(hosted);
  let sentBytes = 0;
  const metered = () => {
    if (!apiKey && sentBytes > 0) meter?.(sentBytes / 32_000); // pcm_16000, 16-bit mono
    sentBytes = 0;
  };
  if (!key) throw new SpeechSetupError();
  const url = new URL("wss://api.elevenlabs.io/v1/speech-to-text/realtime");
  url.search = new URLSearchParams({
    model_id: sttModel(),
    audio_format: "pcm_16000",
    commit_strategy: "vad",
    // Tuning knob: lower commits faster but splits phrases at thinking pauses.
    vad_silence_threshold_secs: process.env.RAMBLE_VAD_SILENCE_SECS ?? "0.6",
    include_timestamps: "false",
  }).toString();
  const socket = new WebSocket(url.toString(), { headers: { "xi-api-key": key } });
  let closed = false;
  let ready = false;
  let pendingSpeech = false;
  let finishResolve: (() => void) | undefined;
  const connectionTimer = setTimeout(() => {
    if (!ready && !closed) {
      callbacks.error("The speech service took too long to connect. Try again.");
      close();
    }
  }, 15_000);

  function close() {
    closed = true;
    ready = false;
    clearTimeout(connectionTimer);
    finishResolve?.();
    socket.close();
    metered();
  }

  function audio(bytes: Uint8Array) {
    if (!ready || closed) return;
    if (socket.bufferedAmount > 512_000) {
      callbacks.error("The speech connection is too slow. Please try again.");
      close();
      return;
    }
    sentBytes += bytes.byteLength;
    socket.send(JSON.stringify({
      message_type: "input_audio_chunk",
      audio_base_64: Buffer.from(bytes).toString("base64"),
      sample_rate: 16000,
    }));
  }

  socket.addEventListener("message", (event) => {
    if (closed) return;
    try {
      const message = JSON.parse(String(event.data)) as { message_type?: string; text?: string; error?: string };
      if (message.message_type === "session_started") {
        ready = true;
        clearTimeout(connectionTimer);
        callbacks.ready();
      } else if (message.message_type === "committed_transcript" || message.message_type === "partial_transcript") {
        const final = message.message_type === "committed_transcript";
        pendingSpeech = !final && Boolean(message.text?.trim());
        if (message.text?.trim()) callbacks.transcript(message.text, final);
        if (final) finishResolve?.();
      } else if (message.error || message.message_type?.endsWith("_error") || message.message_type === "rate_limited") {
        // Provider errors may contain account details: log only the type, and say what to do.
        const type = message.message_type ?? "error";
        console.warn("ramble: speech provider error", type, apiKey ? "(user key)" : "(server key)");
        callbacks.error(speechErrors[type] ?? "The speech service could not continue. Try again.");
        close();
      }
    } catch {
      callbacks.error("The speech service returned an invalid response.");
      close();
    }
  });
  socket.addEventListener("error", () => {
    if (!closed) callbacks.error("Could not connect to the speech service. Try again.");
    close();
  });
  socket.addEventListener("close", () => {
    if (!closed) callbacks.error("The speech connection ended. You can save the captured tasks or discard them.");
    closed = true;
    ready = false;
    clearTimeout(connectionTimer);
    finishResolve?.();
    metered();
  });

  return {
    audio,
    async finish() {
      if (!ready || closed) return;
      // Give VAD a final pause so clicking Add tasks also captures the phrase
      // currently being spoken. Await its finalized segment before persisting.
      await new Promise<void>((resolve) => {
        let settled = false;
        const timer = setTimeout(done, 2200);
        function done() {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          finishResolve = undefined;
          resolve();
        }
        finishResolve = done;
        audio(new Uint8Array(48_000));
      });
      if (pendingSpeech) throw new Error("The last phrase has not finished transcribing.");
    },
    close,
  };
}

/**
 * Voice review: Eleven v4 Turbo speech for Sprout's lines (audio tags allowed),
 * streamed as MP3. The user's own key (their subscription's credits) when they
 * set one, else this server's.
 */
export const ttsModel = () => process.env.ELEVENLABS_TTS_MODEL || "eleven_v4_turbo";
export async function elevenSpeech(text: string, own: { apiKey: string | null; voiceId: string | null; hosted: boolean }, signal?: AbortSignal): Promise<Response> {
  const key = own.apiKey || serverKey(own.hosted);
  if (!key) throw new Error("Voice is not configured on this server.");
  // Text to Dialogue is the endpoint ElevenLabs recommends for v4 Turbo (≈120 ms to the first chunk in a probe).
  return fetch("https://api.elevenlabs.io/v1/text-to-dialogue/stream?output_format=mp3_44100_128", {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      model_id: ttsModel(),
      // Tuning knob: any voice from the library ("Rachel" by default); the user's pick first.
      inputs: [{ text, voice_id: own.voiceId || process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM" }],
    }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
  });
}

/** A voice the user can pick for Sprout; `traits` are ElevenLabs' labels (gender, age, accent, style). */
export interface VoiceOption { id: string; name: string; traits: string[]; mine: boolean }
/** "permission": the key may not read voices (ElevenLabs › API keys › Voices: Read). */
export type VoiceList = { voices: VoiceOption[] } | { error: "no-key" | "permission" | "failed" };

type Own = { apiKey: string | null; hosted: boolean };
const voiceKey = (own: Own) => own.apiKey || serverKey(own.hosted);
const voiceFailure = async (response: Response): Promise<"permission" | "failed"> =>
  response.status === 401 && JSON.stringify(await response.json().catch(() => null)).includes("voices_read") ? "permission" : "failed";

/** The account's voices (premade and its library), the first 100. ponytail: one page; page with next_page_token if libraries grow. */
export async function elevenVoices(own: Own, signal?: AbortSignal): Promise<VoiceList> {
  const key = voiceKey(own);
  if (!key) return { error: "no-key" };
  const response = await fetch("https://api.elevenlabs.io/v2/voices?page_size=100", { headers: { "xi-api-key": key }, signal: signal ?? AbortSignal.timeout(15_000) }).catch(() => null);
  if (!response) return { error: "failed" };
  if (!response.ok) return { error: await voiceFailure(response) };
  const body = await response.json().catch(() => null) as { voices?: { voice_id: string; name?: string; labels?: Record<string, string>; category?: string; is_owner?: boolean }[] } | null;
  if (!Array.isArray(body?.voices)) return { error: "failed" };
  return {
    voices: body.voices.filter(voice => /^[A-Za-z0-9]{1,64}$/.test(voice.voice_id)).map(voice => ({
      id: voice.voice_id, name: (voice.name ?? "Unnamed").slice(0, 80),
      traits: ["gender", "age", "accent", "descriptive", "description", "use_case"].map(label => voice.labels?.[label]).filter((value): value is string => Boolean(value)).map(value => value.replaceAll("_", " ").slice(0, 30)).slice(0, 4),
      mine: voice.is_owner === true || ["cloned", "generated", "professional"].includes(voice.category ?? ""),
    })),
  };
}

/** The voice's free preview clip (ElevenLabs hosts it), or null. Only ElevenLabs' own hosts are fetched. */
export async function elevenVoicePreview(own: Own, voiceId: string, signal?: AbortSignal): Promise<Response | null> {
  const key = voiceKey(own);
  if (!key || !/^[A-Za-z0-9]{1,64}$/.test(voiceId)) return null;
  const response = await fetch(`https://api.elevenlabs.io/v1/voices/${voiceId}`, { headers: { "xi-api-key": key }, signal: signal ?? AbortSignal.timeout(15_000) }).catch(() => null);
  const url = response?.ok ? ((await response.json().catch(() => null)) as { preview_url?: string } | null)?.preview_url : null;
  let host: URL | null = null;
  try { host = url ? new URL(url) : null; } catch { host = null; }
  if (!host || host.protocol !== "https:" || !(host.hostname === "storage.googleapis.com" && host.pathname.startsWith("/eleven-") || host.hostname.endsWith(".elevenlabs.io"))) return null;
  const clip = await fetch(host, { signal: signal ?? AbortSignal.timeout(15_000) }).catch(() => null);
  return clip?.ok && clip.body ? clip : null;
}

/** What the user's own key may do; `valid: false` when ElevenLabs doesn't know the key. */
export type KeyCheck = { valid: false } | { valid: true; speechToText: boolean; textToSpeech: boolean; voicesRead: boolean };

/**
 * ElevenLabs has no "what may this key do" endpoint, but it checks the key
 * before the request: an empty text and an unknown transcript are free and
 * answer 401 missing_permissions only when the permission is off. Null when
 * ElevenLabs couldn't be reached.
 */
export async function elevenKeyCheck(apiKey: string, signal?: AbortSignal): Promise<KeyCheck | null> {
  const headers = { "xi-api-key": apiKey, "content-type": "application/json" };
  const probe = async (url: string, init: RequestInit = {}) => {
    const response = await fetch(url, { ...init, headers, signal: signal ?? AbortSignal.timeout(8_000) });
    if (response.status !== 401) return "ok";
    const status = ((await response.json().catch(() => null)) as { detail?: { status?: string } } | null)?.detail?.status;
    return status === "invalid_api_key" ? "invalid" : status === "missing_permissions" ? "missing" : "ok";
  };
  try {
    const [speechToText, textToSpeech, voicesRead] = await Promise.all([
      probe("https://api.elevenlabs.io/v1/speech-to-text/transcripts/todalo-key-check"),
      probe("https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb", { method: "POST", body: JSON.stringify({ text: "" }) }),
      probe("https://api.elevenlabs.io/v2/voices?page_size=1"),
    ]);
    if ([speechToText, textToSpeech, voicesRead].includes("invalid")) return { valid: false };
    return { valid: true, speechToText: speechToText === "ok", textToSpeech: textToSpeech === "ok", voicesRead: voicesRead === "ok" };
  } catch { return null; }
}
