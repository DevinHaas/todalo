// Server push: nudges reach a device while todalo is closed. Web Push (VAPID,
// RFC 8291 via web-push) for browsers, APNs token auth over HTTP/2 for the
// Mac and iPhone app. Each sender is off while its env is unset.
import { sign } from "node:crypto";
import { connect, type ClientHttp2Session } from "node:http2";
import { generateRequestDetails } from "web-push";
import { z } from "zod";

// Browsers' push services; the server POSTs to whatever endpoint is saved.
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;
const timeZone = z.string().min(1).max(100);
export const pushInput = z.union([
  z.strictObject({
    // No explicit port: a dead one would stall the job for every user.
    kind: z.literal("web"), endpoint: z.url({ protocol: /^https$/, hostname: PUSH_HOSTS }).max(1000).refine(value => new URL(value).port === ""),
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/), timeZone,
  }),
  z.strictObject({ kind: z.literal("apns"), token: z.string().regex(/^[0-9a-f]{64,200}$/), environment: z.enum(["production", "development"]), timeZone }),
]);
export type PushSubscriptionInput = z.infer<typeof pushInput>;
export const pushRemoval = z.union([z.strictObject({ endpoint: z.string().min(1).max(1000) }), z.strictObject({ token: z.string().min(1).max(200) })]);
export interface PushConfigDto { vapidPublicKey: string | null }

/**
 * What a notification shows; `url` opens in todalo, `tag` (the nudge key) replaces an earlier one.
 * `image` names a picture the device already has (public/notifications/<image>.jpg on the web,
 * bundled in the iPhone's NotificationService extension): the payload never carries a URL to fetch.
 */
export interface PushMessage { title: string; body: string; url: string; tag: string; image?: string }
/** A saved subscription: a Web Push endpoint with its keys, or an APNs token (`endpoint`) with its environment. */
export interface PushDevice { kind: "web" | "apns"; endpoint: string; p256dh: string | null; auth: string | null; environment: "production" | "development" | null }
/** "gone": the device unsubscribed; drop it. */
export type PushResult = "ok" | "gone" | "error";
export type Send = (device: PushDevice, message: PushMessage) => Promise<PushResult>;

export interface WebPushConfig { publicKey: string; privateKey: string; subject: string }
export interface ApnsConfig { keyId: string; teamId: string; privateKey: string; topic: string }

export function pushConfig(env: Record<string, string | undefined> = process.env) {
  const web: WebPushConfig | null = env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || "https://todalo.app" } : null;
  const apns: ApnsConfig | null = env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_PRIVATE_KEY
    ? { keyId: env.APNS_KEY_ID, teamId: env.APNS_TEAM_ID, privateKey: env.APNS_PRIVATE_KEY.replace(/\\n/g, "\n"), topic: env.APNS_TOPIC || "app.todalo.client" } : null;
  return { web, apns };
}

/** A nudge is about today: undelivered after this long, the push service drops it. */
const TTL_SECONDS = 12 * 3600;
const TIMEOUT_MS = 10_000;
const failed = (service: string, detail: unknown) => { console.error(`${service} push failed`, String(detail).slice(0, 200)); return "error" as const; };

type Fetch = (url: string, init: RequestInit) => Promise<{ status: number }>;

export function webSender(config: WebPushConfig, transport: Fetch = fetch): Send {
  return async (device, message) => {
    try {
      const { endpoint, method, headers, body } = generateRequestDetails(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh ?? "", auth: device.auth ?? "" } },
        JSON.stringify(message), { vapidDetails: config, TTL: TTL_SECONDS },
      );
      delete headers["Content-Length"]; // fetch sets it
      // No redirects: the endpoint's host was checked on save.
      const { status } = await transport(endpoint, { method, headers, body: body && new Uint8Array(body), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (status === 404 || status === 410) return "gone";
      return status >= 200 && status < 300 ? "ok" : failed("Web", status);
    } catch (error) { return failed("Web", error); }
  };
}

/** ES256 provider token: header kid, claims iss and iat (seconds). */
export function apnsJwt(config: ApnsConfig, at: number) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({ alg: "ES256", kid: config.keyId })}.${part({ iss: config.teamId, iat: Math.floor(at / 1000) })}`;
  return `${unsigned}.${sign("sha256", Buffer.from(unsigned), { key: config.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

export interface ApnsTransport {
  post(origin: string, path: string, headers: Record<string, string>, body: string): Promise<{ status: number; body: string }>;
  close(): void;
}

/**
 * One HTTP/2 session per APNs host, opened on first use and dropped by
 * close(): Bun's http2 client has open GOAWAY bugs, so the job closes it after
 * every tick rather than keeping it for hours.
 */
export function http2Transport(): ApnsTransport {
  const sessions = new Map<string, ClientHttp2Session>();
  return {
    post: (origin, path, headers, body) => new Promise((resolve, reject) => {
      let session = sessions.get(origin);
      if (!session || session.closed || session.destroyed) {
        session = connect(origin);
        session.on("error", () => sessions.delete(origin)); // its streams fail with it
        sessions.set(origin, session);
      }
      const stream = session.request({ ":method": "POST", ":path": path, ...headers });
      const timer = setTimeout(() => { stream.close(); reject(new Error("APNs timed out")); }, TIMEOUT_MS);
      let status = 0, text = "";
      stream.setEncoding("utf8");
      stream.on("response", response => { status = Number(response[":status"]); });
      stream.on("data", (chunk: string) => { text += chunk; });
      stream.on("end", () => { clearTimeout(timer); resolve({ status, body: text }); });
      stream.on("error", error => { clearTimeout(timer); reject(error); });
      stream.end(body);
    }),
    close: () => { for (const session of sessions.values()) session.destroy(); sessions.clear(); },
  };
}

export function apnsSender(config: ApnsConfig, transport: ApnsTransport = http2Transport(), now = Date.now) {
  // Apple wants a token refreshed within the hour and not more than every 20 minutes.
  let token: { jwt: string; at: number } | null = null;
  const send: Send = async (device, message) => {
    try {
      if (!token || now() - token.at > 50 * 60_000) token = { jwt: apnsJwt(config, now()), at: now() };
      const origin = device.environment === "development" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
      const response = await transport.post(origin, `/3/device/${device.endpoint}`, {
        authorization: `bearer ${token.jwt}`, "apns-topic": config.topic, "apns-push-type": "alert", "apns-priority": "10",
        "apns-expiration": String(Math.floor(now() / 1000) + TTL_SECONDS),
      }, JSON.stringify({ aps: { alert: { title: message.title, body: message.body }, sound: "default", "thread-id": "nudges", "mutable-content": 1 }, url: message.url, image: message.image }));
      if (response.status === 200) return "ok";
      // Not DeviceTokenNotForTopic: a wrong APNS_TOPIC would delete every device. It stays an error, logged.
      if (response.status === 410 || (response.status === 400 && JSON.parse(response.body).reason === "BadDeviceToken")) return "gone";
      return failed("APNs", `${response.status} ${response.body}`);
    } catch (error) { return failed("APNs", error); }
  };
  return { send, close: () => transport.close() };
}
