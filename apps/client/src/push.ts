// Goals ticket 27: accountability nudges while todalo is closed. The Mac
// registers for APNs through native commands; the browser subscribes to Web
// Push through public/sw.js (service workers do not exist in the Tauri webview).
// Never throws: without push, an open todalo shows them from the live stream.
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { NudgeDto } from "../../../packages/server/src/nudges";
import { canNotify } from "./ritual-notify";

/** Whether the server pushes to this device (the last registerPush succeeded, no sign-out since). */
let pushed = false;
/** Whether the server pushes to this device (it then also pushes ritual notifications). */
export const isPushed = () => pushed;
/** The window event useNudges shows (ritual-screens). */
export const NUDGE = "todalo:nudge";
/** A live-stream nudge: shown here unless the server pushes to this device, whose push already shows it. */
export function streamNudge(nudge: NudgeDto, target: EventTarget = window) {
  if (!pushed) target.dispatchEvent(new CustomEvent(NUDGE, { detail: nudge }));
}

/** A base64url VAPID key as the bytes `applicationServerKey` takes. */
export function base64UrlBytes(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), char => char.charCodeAt(0));
}

const webPush = () => typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof PushManager !== "undefined";
const json = { "content-type": "application/json" };

/** True once the server can push to this device; false when unsupported, not permitted or failing. */
export async function registerPush(timeZone: string): Promise<boolean> {
  pushed = await register(timeZone);
  return pushed;
}

async function register(timeZone: string): Promise<boolean> {
  try {
    if (isTauri()) return await invoke<boolean>("register_push", { timeZone }) === true;
    if (!webPush() || !await canNotify()) return false;
    const registration = await navigator.serviceWorker.register("/sw.js");
    const config = await fetch("/api/v1/push/config", { cache: "no-store" });
    const key = config.ok ? ((await config.json()) as { vapidPublicKey: string | null }).vapidPublicKey : null;
    if (!key) return false;
    // ponytail: reuses the existing subscription even if the VAPID key was rotated; unsubscribe first if that ever happens.
    const subscription = await registration.pushManager.getSubscription()
      ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlBytes(key) });
    const { endpoint, keys } = subscription.toJSON();
    const response = await fetch("/api/v1/push", {
      method: "PUT", credentials: "same-origin", cache: "no-store", headers: json,
      body: JSON.stringify({ kind: "web", endpoint, p256dh: keys?.p256dh, auth: keys?.auth, timeZone }),
    });
    return response.ok;
  } catch { return false; }
}

/** Sign-out: this device stops getting the account's nudges. Gives up after 3 seconds; never throws. */
export async function unregisterPush() {
  pushed = false;
  const work = async () => {
    if (isTauri()) return invoke<void>("unregister_push");
    if (!webPush()) return;
    const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (!subscription) return;
    await fetch("/api/v1/push", { method: "DELETE", credentials: "same-origin", cache: "no-store", headers: json, body: JSON.stringify({ endpoint: subscription.endpoint }) }).catch(() => undefined);
    // Even if the server was unreachable: the push service then refuses the old endpoint.
    await subscription.unsubscribe();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work().catch(() => undefined), new Promise(resolve => { timer = setTimeout(resolve, 3_000); })]);
  clearTimeout(timer);
}
