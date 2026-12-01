import { describe, expect, it, vi } from "vitest";
import { base64UrlBytes, NUDGE, registerPush, streamNudge, unregisterPush } from "./push";
import { notifyReady } from "./ritual-notify";

const native = vi.hoisted(() => ({ on: false, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...await original<typeof import("@tauri-apps/api/core")>(),
  isTauri: () => native.on,
  invoke: native.invoke,
}));

const nudge = { key: "k", kind: "missedTask", title: "Time passed", body: "Write the outline", goalId: "g", taskId: "t" } as const;

describe("push", () => {
  it("decodes a base64url VAPID key, padding it as needed", () => {
    expect([...base64UrlBytes("-_8")]).toEqual([0xfb, 0xff]);
    expect([...base64UrlBytes("AQID")]).toEqual([1, 2, 3]);
    expect(base64UrlBytes("BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U").length).toBe(65);
  });

  it("without service workers there is no push, and nothing throws", async () => {
    await expect(registerPush("Europe/Zurich")).resolves.toBe(false);
    await expect(unregisterPush()).resolves.toBeUndefined();
  });

  it("shows live-stream nudges only while the server does not push to this device", async () => {
    const target = new EventTarget();
    const shown = vi.fn();
    target.addEventListener(NUDGE, event => shown((event as CustomEvent).detail));
    streamNudge(nudge, target);
    expect(shown.mock.calls).toEqual([[nudge]]);

    native.on = true;
    native.invoke.mockResolvedValueOnce(true);
    await expect(registerPush("Europe/Zurich")).resolves.toBe(true);
    expect(native.invoke).toHaveBeenLastCalledWith("register_push", { timeZone: "Europe/Zurich" });
    streamNudge(nudge, target);
    expect(shown).toHaveBeenCalledTimes(1);

    // Signed out: no push for the next account until it registers.
    native.invoke.mockResolvedValueOnce(undefined);
    await unregisterPush();
    streamNudge(nudge, target);
    expect(shown).toHaveBeenCalledTimes(2);

    // A refused or failed registration leaves them to the stream.
    native.invoke.mockRejectedValueOnce(new Error("APNs unavailable"));
    await expect(registerPush("Europe/Zurich")).resolves.toBe(false);
    streamNudge(nudge, target);
    expect(shown).toHaveBeenCalledTimes(3);
    native.on = false;
  });

  it("tags a browser nudge with its key, so open tabs show it once", async () => {
    const shown: unknown[][] = [];
    vi.stubGlobal("Notification", class { static permission = "granted"; constructor(...args: unknown[]) { shown.push(args); } });
    await notifyReady(nudge.title, nudge.body, () => {}, nudge.key);
    expect(shown).toEqual([[nudge.title, { body: nudge.body, tag: nudge.key }]]);
    vi.unstubAllGlobals();
  });
});
