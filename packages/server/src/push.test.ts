import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { apnsSender, pushConfig, webSender, type ApnsTransport, type PushDevice } from "./push";

const message = { title: "Missed: run", body: "Planned at 08:00 for Become fit.", url: "/tasks/run", tag: "task:run:2026-02-22T08:00:00.000Z" };
const text = (value: string) => new TextEncoder().encode(value);
type Bytes = Uint8Array<ArrayBuffer>;
const hkdf = async (salt: Bytes, ikm: ArrayBuffer, info: Bytes, bytes: number) =>
  crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), bytes * 8);

/** A browser's side of RFC 8291: decrypts an aes128gcm body. */
async function decrypt(body: Bytes, ua: CryptoKeyPair, uaPublic: Bytes, auth: Bytes) {
  const salt = body.slice(0, 16), length = body[20]!, asPublic = body.slice(21, 21 + length);
  const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256);
  const ikm = await hkdf(auth, secret, new Uint8Array([...text("WebPush: info\0"), ...uaPublic, ...asPublic]), 32);
  const key = await crypto.subtle.importKey("raw", await hkdf(salt, ikm, text("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: await hkdf(salt, ikm, text("Content-Encoding: nonce\0"), 12) }, key, body.slice(21 + length)));
  return JSON.parse(new TextDecoder().decode(plain.slice(0, plain.lastIndexOf(2))));
}

describe("web push", async () => {
  const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const device: PushDevice = {
    kind: "web", endpoint: "https://fcm.googleapis.com/fcm/send/abc", environment: null,
    p256dh: Buffer.from(uaPublic).toString("base64url"), auth: Buffer.from(auth).toString("base64url"),
  };
  const config = { ...generateVAPIDKeys(), subject: "https://todalo.app" };

  it("sends the message encrypted to the subscription, signed with VAPID", async () => {
    const requests: { url: string; init: RequestInit }[] = [];
    const send = webSender(config, async (url, init) => { requests.push({ url, init }); return { status: 201 }; });
    expect(await send(device, message)).toBe("ok");
    const [{ url, init }] = requests as [typeof requests[0]];
    const headers = new Headers(init.headers);
    expect(url).toBe(device.endpoint);
    expect([headers.get("content-encoding"), headers.get("ttl"), headers.get("content-length")]).toEqual(["aes128gcm", "43200", null]);
    expect(headers.get("authorization")).toMatch(new RegExp(`^vapid t=.+, k=${config.publicKey}$`));
    expect(await decrypt(init.body as Bytes, ua, uaPublic, auth)).toEqual(message);
  });

  it("reports unsubscribed devices as gone and anything else as an error", async () => {
    const answer = (status: number) => webSender(config, async () => ({ status }))(device, message);
    expect([await answer(404), await answer(410), await answer(500), await answer(429)]).toEqual(["gone", "gone", "error", "error"]);
    expect(await webSender(config, async () => { throw new Error("offline"); })(device, message)).toBe("error");
    expect(await webSender(config, async () => ({ status: 201 }))({ ...device, p256dh: null }, message)).toBe("error");
  });
});

describe("APNs", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const config = { keyId: "KEY1234567", teamId: "TEAM123456", privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), topic: "app.todalo.client" };
  const device: PushDevice = { kind: "apns", endpoint: "ab".repeat(32), environment: "development", p256dh: null, auth: null };
  const fake = (status = 200, body = "") => {
    const posts: { origin: string; path: string; headers: Record<string, string>; body: string }[] = [];
    const transport: ApnsTransport & { closed: number } = {
      closed: 0,
      post: async (origin, path, headers, sent) => { posts.push({ origin, path, headers, body: sent }); return { status, body }; },
      close() { this.closed++; },
    };
    return { posts, transport };
  };
  const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());

  it("posts an alert with an ES256 provider token, cached for 50 minutes", async () => {
    let clock = Date.parse("2026-02-22T13:00:00Z");
    const { posts, transport } = fake();
    const apns = apnsSender(config, transport, () => clock);
    expect(await apns.send(device, message)).toBe("ok");
    const [post] = posts as [typeof posts[0]];
    expect(post.origin).toBe("https://api.sandbox.push.apple.com");
    expect(post.path).toBe(`/3/device/${device.endpoint}`);
    expect(post.headers).toMatchObject({ "apns-topic": "app.todalo.client", "apns-push-type": "alert", "apns-priority": "10" });
    expect(JSON.parse(post.body)).toEqual({ aps: { alert: { title: message.title, body: message.body }, sound: "default", "thread-id": "nudges", "mutable-content": 1 }, url: "/tasks/run" });

    const jwt = post.headers.authorization!.replace("bearer ", "");
    const [header, claims, signature] = jwt.split(".") as [string, string, string];
    expect(decode(header)).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(decode(claims)).toEqual({ iss: "TEAM123456", iat: clock / 1000 });
    expect(verify("sha256", Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);

    clock += 49 * 60_000;
    await apns.send({ ...device, environment: "production" }, message);
    expect(posts[1]!.origin).toBe("https://api.push.apple.com");
    expect(posts[1]!.headers.authorization).toBe(post.headers.authorization);
    clock += 2 * 60_000;
    await apns.send(device, message);
    expect(posts[2]!.headers.authorization).not.toBe(post.headers.authorization);
    apns.close();
    expect(transport.closed).toBe(1);
  });

  it("drops unregistered and bad tokens, reports the rest (a wrong topic too) as errors", async () => {
    const answer = (status: number, body = "") => apnsSender(config, fake(status, body).transport).send(device, message);
    expect(await answer(410, `{"reason":"Unregistered"}`)).toBe("gone");
    expect(await answer(410, `{"reason":"ExpiredToken"}`)).toBe("gone");
    expect(await answer(400, `{"reason":"BadDeviceToken"}`)).toBe("gone");
    expect(await answer(400, `{"reason":"DeviceTokenNotForTopic"}`)).toBe("error");
    expect(await answer(400, `{"reason":"PayloadTooLarge"}`)).toBe("error");
    expect(await answer(403, `{"reason":"InvalidProviderToken"}`)).toBe("error");
    expect(await apnsSender(config, { post: async () => { throw new Error("GOAWAY"); }, close() {} }).send(device, message)).toBe("error");
  });
});

it("reads push settings from the environment; each sender is off while unset", () => {
  expect(pushConfig({})).toEqual({ web: null, apns: null });
  expect(pushConfig({ VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv", APNS_KEY_ID: "k", APNS_TEAM_ID: "t", APNS_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----" })).toEqual({
    web: { publicKey: "pub", privateKey: "priv", subject: "https://todalo.app" },
    apns: { keyId: "k", teamId: "t", privateKey: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----", topic: "app.todalo.client" },
  });
});
