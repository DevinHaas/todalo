// Goals ticket 14b: "Your Evening review is ready" notifications. Mac through
// tauri-plugin-notification (the capability allows only the permission check,
// the permission request and showing one), the browser Notification API on web.
import { isTauri } from "@tauri-apps/api/core";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";

const browser = () => typeof Notification === "undefined" ? null : Notification;

/** Asks once (the OS remembers the answer); a refusal only means no notifications. */
export async function askNotificationPermission() {
  try {
    if (isTauri()) { if (!await isPermissionGranted()) await requestPermission(); return; }
    if (browser()?.permission === "default") await browser()!.requestPermission();
  } catch { /* no notifications on this device */ }
}

/** canNotify in the browser, synchronously (the live stream's URL). */
export const browserNotifies = () => browser()?.permission === "granted";

/** Ticket 27: whether this device may show notifications now (claiming one it cannot show would use up the day's cap). */
export async function canNotify() {
  try { return isTauri() ? await isPermissionGranted() : browserNotifies(); }
  catch { return false; }
}

/**
 * Shows one notification; clicking it brings todalo forward and calls `onOpen`.
 * In the browser, a `tag` shows one notification for all open tabs.
 * ponytail: the desktop has a single window, so the native one needs no tag.
 */
export async function notifyReady(title: string, body: string, onOpen: () => void, tag?: string) {
  try {
    if (isTauri()) {
      if (!await isPermissionGranted()) return;
      sendNotification({ title, body });
      // ponytail: the desktop plugin reports no click; clicking activates the app,
      // so the next window focus within 10 minutes opens the ritual.
      const open = () => { window.removeEventListener("focus", open); clearTimeout(expire); onOpen(); };
      const expire = setTimeout(() => window.removeEventListener("focus", open), 10 * 60_000);
      window.addEventListener("focus", open);
      return;
    }
    if (browser()?.permission !== "granted") return;
    const shown = new Notification(title, { body, tag });
    shown.onclick = () => { window.focus(); onOpen(); shown.close(); };
  } catch { /* no notifications on this device */ }
}

const notifiedKey = (userId: string, kind: string) => `todalo:ritual-notified:${userId}:${kind}`;

/** Whether this device already notified the ritual for `period` (read only; false without storage). */
export function notifiedFor(userId: string, kind: string, period: string) {
  try { return localStorage.getItem(notifiedKey(userId, kind)) === period; } catch { return false; }
}

/** One notification per ritual per period, remembered on this device. */
export function firstTimeFor(userId: string, kind: string, period: string) {
  const key = notifiedKey(userId, kind);
  try {
    if (localStorage.getItem(key) === period) return false;
    localStorage.setItem(key, period);
  } catch { /* storage unavailable: may repeat after a reload */ }
  return true;
}

const dismissedKey = (userId: string, kind: string) => `todalo:ritual-dismissed:${userId}:${kind}`;

/** Whether the ritual was dismissed from the phone's Today card for `period` on this device. */
export function dismissedFor(userId: string, kind: string, period: string) {
  try { return localStorage.getItem(dismissedKey(userId, kind)) === period; } catch { return false; }
}

/** Hides the ritual from the phone's Today card until its next period, on this device. */
export function dismissFor(userId: string, kind: string, period: string) {
  try { localStorage.setItem(dismissedKey(userId, kind), period); } catch { /* storage unavailable: the card's own state hides it */ }
}
