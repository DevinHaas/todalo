import { createSessionAuth, configuredOrigins } from "./config";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "@todalo/db";
import { syncChanges } from "@todalo/db/schema";
import { eq } from "drizzle-orm";
import { Resend } from "opensend";

// Forgot password mail goes through OpenSend (Resend-style API). The link opens the browser client's
// reset screen on APP_URL, so a Mac or iPhone user resets there and signs back in to the app.
// Self-hosted OpenSend (Coolify service "opensend"): dashboard mail.bleat.ch, API mail-api.bleat.ch.
const mail = process.env.OPENSEND_API_KEY ? new Resend(process.env.OPENSEND_API_KEY, { baseUrl: process.env.OPENSEND_BASE_URL ?? "https://mail-api.bleat.ch" }) : null;
const appUrl = process.env.APP_URL ?? "https://app.todalo.app";
/** One email from todalo (password resets, trial reminders). Without a key outside production it only logs. */
export async function sendMail(message: { to: string; subject: string; text: string; html: string }) {
  if (!mail) {
    // ponytail: no key in dev, so the mail goes to the server log instead; never in production.
    if (process.env.NODE_ENV === "production") throw new Error("OPENSEND_API_KEY is not set");
    console.warn(`Mail to ${message.to}: ${message.subject}\n${message.text}`);
    return;
  }
  const { error } = await mail.emails.send({ from: process.env.EMAIL_FROM ?? "todalo <noreply@mail.todalo.app>", ...message });
  if (error) throw new Error(error.message);
}
async function sendResetPassword(user: { email: string }, token: string) {
  const link = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  await sendMail({
    to: user.email,
    subject: "Reset your todalo password",
    text: `Someone asked to reset the password for your todalo account.\n\nChoose a new password here (the link works for one hour):\n${link}\n\nDidn't ask? Ignore this email; your password stays the same.`,
    html: `<p>Someone asked to reset the password for your todalo account.</p><p><a href="${link}">Choose a new password</a> (the link works for one hour).</p><p>Didn't ask? Ignore this email; your password stays the same.</p>`,
  });
}

const authUrl = process.env.BETTER_AUTH_URL;
export const auth = createSessionAuth({
  database: drizzleAdapter(db, { provider: "pg" }),
  // The browser client on app.todalo.app (served by the API) runs Google sign-in on its own
  // host, so the callback and the session cookie land there. Every other host keeps
  // BETTER_AUTH_URL, and its protocol keeps the cookie names (__Secure- or not) unchanged.
  baseURL: authUrl ? { allowedHosts: ["app.todalo.app"], fallback: authUrl, protocol: authUrl.startsWith("https://") ? "https" : "http" } : undefined,
  trustedOrigins: configuredOrigins(process.env.AUTH_TRUSTED_ORIGINS),
  // The cascade's sync_touch() triggers leave change rows behind (sync_changes has no FK to user).
  onUserDeleted: async (userId) => { await db.delete(syncChanges).where(eq(syncChanges.userId, userId)); },
  sendResetPassword,
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      accessType: "offline",
      prompt: "consent",
      // The narrowest scopes for what calendar-sync.ts calls (Google verification asks for
      // that): events list/watch/insert/update/delete, and the calendar list.
      scope: [
        "https://www.googleapis.com/auth/calendar.events",
        "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
      ],
    },
  },
});
