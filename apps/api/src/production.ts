import { auth } from "@todalo/auth";
import { db } from "@todalo/db";
import { labels, projects, userSettings } from "@todalo/db/schema";
import { eq } from "drizzle-orm";
import { connectSpeech } from "./speech";
import { commitRambleTodos } from "./commit";
import { createSemanticProcessor, pickSemantic } from "./semantic-llm";
import { getVoiceSettings } from "@todalo/server/voice-store";
import { getCoachProvider } from "@todalo/server/coach-store";
import { createCoachModel } from "@todalo/server/coach";
import { recordHostedUsage } from "@todalo/server/ai-usage";
import type { SemanticProcessor } from "@todalo/ramble/semantic";
import type { ApiDependencies } from "./app";

/** The shared server processor, with each call counted toward this user's hosted usage. */
const metered = (server: SemanticProcessor, userId: string): SemanticProcessor => ({
  ...server,
  process: (input, signal) => server.process(input, signal, (model, tokens) => recordHostedUsage(userId, "ramble", model, tokens)),
});

export function productionDependencies(): ApiDependencies {
  const authUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
  const origins = (process.env.RAMBLE_ALLOWED_ORIGINS ?? new URL(authUrl).origin).split(",").map((origin) => origin.trim());
  const semantic = createSemanticProcessor();
  return {
    allowedOrigins: new Set(origins),
    verify: async (headers) => (await auth.api.getSession({ headers }))?.user.id ?? null,
    preferences: async (userId) => {
      const [settings, owned, ownedLabels, voice, own] = await Promise.all([
        db.select().from(userSettings).where(eq(userSettings.userId, userId)),
        db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.userId, userId)),
        db.select({ id: labels.id, name: labels.name }).from(labels).where(eq(labels.userId, userId)),
        getVoiceSettings(userId).catch(() => null),
        getCoachProvider(userId).catch(() => null),
      ]);
      // voice.hosted is the paid-plan check (Pro, Lifetime, trial), shared with hosted voice.
      const hosted = voice?.hosted ?? false;
      return { smartRecognition: settings[0]?.smartDateRecognitionEnabled ?? true, projectIds: new Set(owned.map((project) => project.id)), projects: owned, labels: ownedLabels, speechKey: voice?.apiKey ?? null, speechHosted: hosted,
        semantic: pickSemantic(metered(semantic, userId), hosted, own && createCoachModel(own)) };
    },
    speech: connectSpeech,
    semantic,
    commit: commitRambleTodos,
  };
}
