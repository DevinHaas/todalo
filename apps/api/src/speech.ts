import { connectElevenLabs, sttModel, type SpeechCallbacks, type SpeechConnection } from "./elevenlabs";
import { connectClipSpeech } from "./clip-speech";
import { recordHostedUsage } from "@todalo/server/ai-usage";

/**
 * `apiKey`: the user's own ElevenLabs key (Settings › Coach › Sprout's voice), used before this server's.
 * `userId`: whose hosted usage the audio on this server's key counts toward (ai-usage).
 */
export function connectSpeech(callbacks: SpeechCallbacks, apiKey?: string | null, hosted = false, userId?: string): SpeechConnection {
  // Streaming is the default: partial words arrive while speaking and VAD
  // commits sooner than Fish's whole-clip upload.
  const provider = process.env.RAMBLE_STT_PROVIDER ?? "elevenlabs";
  if (provider === "elevenlabs") return connectElevenLabs(callbacks, apiKey, hosted,
    userId ? (seconds) => recordHostedUsage(userId, "speech_to_text", sttModel(), { seconds }) : undefined);
  if (provider === "fish" || provider === "local") return connectClipSpeech(callbacks);
  throw new Error("Unsupported speech provider");
}
