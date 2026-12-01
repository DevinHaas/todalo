// Voice review: the user's own ElevenLabs key and voice (voice_settings).
// A key that no longer decrypts (changed COACH_SECRET_KEY) reads as missing.
import { eq } from "drizzle-orm";
import { db } from "@todalo/db";
import { voiceSettings } from "@todalo/db/schema";
import { openSecret, sealSecret } from "./coach-secret";

export interface VoiceSettings { apiKey: string | null; keyLast4: string | null; voiceId: string | null }

export async function getVoiceSettings(userId: string): Promise<VoiceSettings> {
  const [row] = await db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId));
  if (!row) return { apiKey: null, keyLast4: null, voiceId: null };
  let apiKey: string | null = null;
  try { apiKey = row.encryptedKey ? openSecret(row.encryptedKey) : null; } catch { apiKey = null; }
  return { apiKey, keyLast4: apiKey ? row.keyLast4 : null, voiceId: row.voiceId };
}

/** `apiKey`: a string replaces it, null removes it, undefined keeps it. Throws CoachSecretError without COACH_SECRET_KEY. */
export async function saveVoiceSettings(userId: string, change: { apiKey?: string | null; voiceId: string | null }) {
  const values = {
    voiceId: change.voiceId,
    ...change.apiKey !== undefined && {
      encryptedKey: change.apiKey ? sealSecret(change.apiKey) : null,
      keyLast4: change.apiKey ? change.apiKey.slice(-4) : null,
    },
  };
  await db.insert(voiceSettings).values({ userId, ...values })
    .onConflictDoUpdate({ target: voiceSettings.userId, set: { ...values, updatedAt: new Date() } });
}
