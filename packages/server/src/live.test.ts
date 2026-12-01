import { expect, it } from "vitest";
import { hasNudgeStream, publish, subscribe, subscribeNudges } from "./live";

it("a stale or repeated unsubscribe leaves a newer stream's subscription alone", () => {
  const first = subscribe("live-user", () => {});
  first();
  const seen: string[] = [];
  const second = subscribe("live-user", change => seen.push(change.topic));
  first();
  publish("live-user", "sync");
  expect(seen).toEqual(["sync"]);
  second();

  const nudges = subscribeNudges("live-user", () => {});
  nudges();
  subscribeNudges("live-user", () => {});
  nudges();
  expect(hasNudgeStream("live-user")).toBe(true);
});

it("a task write's frame carries what it wrote; a bare topic stays a bare frame", () => {
  const frames: unknown[] = [];
  const stop = subscribe("frame-user", change => frames.push(change));
  publish("frame-user", "calendar");
  publish("frame-user", { topic: "sync", tasks: [{ id: "t1" }] });
  publish("frame-user", { topic: "sync", deleted: ["t2"] });
  stop();
  expect(frames).toEqual([{ topic: "calendar" }, { topic: "sync", tasks: [{ id: "t1" }] }, { topic: "sync", deleted: ["t2"] }]);
});
