// The level-up moment, full screen: the XP bar fills and pops, grows until it is the screen,
// and the level number lands on it and rolls over. Under it runs a haptic score: light ticks
// that close in and grow as the bar fills, then one heavy one as the new number lands.
// Prototype (with three other takes): .scratch/gamification/level-up.html
import { useEffect, useRef, type ReactNode } from "react";
import { nativeFeedback, type FeedbackEvent } from "./feedback";
import { levelFloor, levelFor, type LevelUp } from "./progress";
import { Button } from "./ui";
import "./level-up.css";

/**
 * The score, borrowed from the + button's vocabulary (feedback.rs): soft, light, medium, rigid.
 * Eight ticks under the filling bar, closer together and heavier as it goes; the last is the full bar's pop.
 */
const RISE: FeedbackEvent[] = ["slideStep", "slideStep", "slideStepNear", "slideStepNear", "slideStepNear", "press", "press", "release"];
/** The one heavy impact, as the new number settles. */
const LAND: FeedbackEvent = "morph";

const POP = "cubic-bezier(.34,1.56,.64,1)", OUT = "cubic-bezier(.1,.7,.2,1)", FILL = "cubic-bezier(.3,0,.1,1)";
const dropIn = [{ opacity: 0, transform: "translateY(-14px) scale(.8)" }, { opacity: 1, transform: "none" }];
const riseIn = [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }];
const popIn = [{ opacity: 0, transform: "scale(.5)" }, { opacity: 1, transform: "none" }];
const pct = (share: number) => `${(share * 100).toFixed(1)}%`;

interface Moment { to: number; startXp: number; fullXp: number; share: number }

/** Plays the sequence on the rendered dialog. Every await throws once `run.live` is off, which ends it. */
async function play(root: HTMLElement, { to, startXp, fullXp, share }: Moment, run: { live: boolean }) {
  const $ = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    root.classList.add("lu-still");
    $(".lu-hero span").textContent = $(".lu-pip b").textContent = String(to);
    nativeFeedback.play(LAND);
    return;
  }
  const ok = () => { if (!run.live) throw new Error("stale"); };
  const a = (el: Element, frames: Keyframe[], options: KeyframeAnimationOptions = {}) => {
    ok();
    const done = el.animate(frames, { duration: 400, easing: "ease-out", fill: "both", ...options }).finished.then(ok);
    done.catch(() => {}); // fire-and-forget calls must not report; awaited ones still throw
    return done;
  };
  const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms)).then(ok);
  const at = (ms: number, then: () => void) => { sleep(ms).then(then).catch(() => {}); };
  const col = $(".lu-col"), fx = $(".lu-fx");
  const effect = (className: string, css: string, frames: Keyframe[], options: KeyframeAnimationOptions) => {
    const mark = document.createElement("i"); mark.className = className; mark.style.cssText = css; fx.append(mark);
    a(mark, frames, options).then(() => mark.remove()).catch(() => {});
  };
  const shock = (x: number, y: number, size: number) => effect("lu-shock", `left:${x}px;top:${y}px;width:${size}px;height:${size}px;margin:${-size / 2}px 0 0 ${-size / 2}px`,
    [{ transform: "scale(.5)", opacity: .6 }, { transform: "scale(1.9)", opacity: 0 }], { duration: 700, easing: OUT });
  const spark = (x: number, y: number, dx: number, dy: number, x0 = 0, y0 = 0) => {
    const turn = Math.atan2(dy, dx) * 180 / Math.PI;
    effect("lu-spark", `left:${x}px;top:${y}px`, [{ transform: `translate(${x0}px,${y0}px) rotate(${turn}deg)`, opacity: 1 },
      { transform: `translate(${x0 + dx}px,${y0 + dy}px) rotate(${turn}deg) scaleX(.2)`, opacity: 0 }], { duration: 480 + Math.random() * 240, easing: OUT });
  };
  /** Old text leaves upward, the new one lands with a bounce. `box` is a one-child grid. */
  const roll = (box: HTMLElement, text: string) => {
    const old = box.lastElementChild as HTMLElement, next = old.cloneNode() as HTMLElement; next.textContent = text; box.append(next);
    a(old, [{ transform: "none", opacity: 1 }, { transform: "translateY(-55%)", opacity: 0 }], { duration: 220, easing: "ease-in" }).then(() => old.remove()).catch(() => {});
    return a(next, [{ transform: "translateY(60%) scale(.7)", opacity: 0 }, { transform: "translateY(-4%) scale(1.2)", opacity: 1, offset: .55 },
      { transform: "translateY(1%) scale(.96)", offset: .8 }, { transform: "none", opacity: 1 }], { duration: 560, delay: 90 });
  };
  /** A point's place inside the column, where the effects are drawn. */
  const center = (el: Element) => { const r = el.getBoundingClientRect(), c = col.getBoundingClientRect(); return { x: r.left + r.width / 2 - c.left, y: r.top + r.height / 2 - c.top }; };

  // 1. The avatar and the bar arrive.
  const bar = $(".lu-bar"), gain = root.querySelector(".lu-gain");
  await sleep(250);
  a($(".lu-who"), dropIn, { duration: 520, easing: POP });
  await a($(".lu-barwrap"), riseIn, { duration: 420, delay: 120 });
  await sleep(380);
  if (gain) a(gain, popIn, { duration: 380, easing: POP });
  await sleep(280);

  // 2. The bar fills, the XP counts with it, and the ticks close in.
  const xp = $(".lu-n"), t0 = performance.now();
  (function count(now: number) {
    if (!run.live) return;
    const p = Math.min(1, (now - t0) / 820);
    xp.textContent = Math.round(startXp + (fullXp - startXp) * (1 - (1 - p) ** 3)).toLocaleString();
    if (p < 1) requestAnimationFrame(count);
  })(t0);
  RISE.forEach((event, i) => at(820 * ((i + 1) / RISE.length) ** .7, () => nativeFeedback.play(event)));
  await a($(".lu-fill"), [{ width: pct(share) }, { width: "100%" }], { duration: 820, easing: FILL });

  // 3. Full: it swells, then squeezes. The squeeze is the wind-up, so the flood leaves from it without a rest in between.
  const full = center(bar), box = bar.getBoundingClientRect(), left = box.left - col.getBoundingClientRect().left;
  shock(full.x, full.y, 80);
  for (let i = 0; i < 16; i++) { const up = i % 2 ? 1 : -1; spark(left + Math.random() * box.width, full.y + up * 12, (Math.random() - .5) * 26, up * (18 + Math.random() * 30)); }
  a($(".lu-shine"), [{ transform: "translateX(-120%)" }, { transform: "translateX(320%)" }], { duration: 560 });
  for (const selector of [".lu-xp", ".lu-gain", ".lu-who small"]) { const el = root.querySelector(selector); if (el) a(el, [{ opacity: 0 }], { duration: 200, delay: 200 }); }
  await a(bar, [{ transform: "scale(1)" }, { transform: "scale(1.07,2.2)", offset: .45, easing: "ease-in-out" }, { transform: "scale(.95,.7)" }], { duration: 440 });

  // 4. The flood: a box growing from the squeezed bar to the whole screen, in one ease.
  const flood = $(".lu-flood"), r = bar.getBoundingClientRect(), s = root.getBoundingClientRect();
  flood.style.visibility = "visible"; root.classList.add("inv");
  const grown = a(flood, [{ top: `${r.top - s.top}px`, right: `${s.right - r.right}px`, bottom: `${s.bottom - r.bottom}px`, left: `${r.left - s.left}px`, borderRadius: "8px" },
    { top: 0, right: 0, bottom: 0, left: 0, borderRadius: "0px" }], { duration: 680, easing: "cubic-bezier(.4,0,.1,1)" });
  bar.style.visibility = "hidden";
  await sleep(300);
  const hero = $(".lu-hero");
  await a(hero, popIn, { duration: 420, easing: POP });
  await grown; await sleep(240);

  // 5. The number rolls over, and lands.
  const mid = center(hero);
  shock(mid.x, mid.y, 210);
  for (let i = 0; i < 18; i++) { const t = (i + Math.random() * .7) / 18 * Math.PI * 2, reach = 46 * (.6 + Math.random() * .7);
    spark(mid.x, mid.y, Math.cos(t) * reach, Math.sin(t) * reach, Math.cos(t) * 108, Math.sin(t) * 108); }
  at(400, () => nativeFeedback.play(LAND));
  roll($(".lu-pip"), String(to));
  await roll(hero, String(to));
  await sleep(120);

  // 6. The words, then the way out.
  a($(".lu-copy h2"), riseIn, { duration: 380 }); await sleep(120);
  a($(".lu-copy p"), riseIn, { duration: 380 }); await sleep(240);
  await a($(".lu-cta"), [{ opacity: 0, transform: "translateY(44px)" }, { opacity: 1, transform: "none" }], { duration: 460, easing: "cubic-bezier(.3,1.3,.6,1)" });
}

/** `avatar` fills a 64px circle. Closes itself (Continue, Escape), then calls `onClose`. */
export function LevelUpScreen({ level, avatar, onClose }: { level: LevelUp; avatar: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const previous = levelFor(levelFloor(level.level - 1));
  // The bar starts where this device last saw it; from empty when that is unknown or more than a level back.
  const startXp = Math.max(level.before ?? 0, previous.floor);
  const share = (startXp - previous.floor) / (level.floor - previous.floor);
  const gained = level.before === null ? null : level.xp - level.before;
  const moment = useRef<Moment>({ to: level.level, startXp, fullXp: level.floor, share });
  useEffect(() => {
    const root = dialog.current!, run = { live: true };
    if (!root.open) root.showModal();
    root.focus(); // not the button: no focus ring through the sequence, and Enter cannot skip it
    play(root, moment.current, run).catch(() => {});
    return () => { run.live = false; };
  }, []);
  return <dialog ref={dialog} tabIndex={-1} className="level-up" aria-label={`Level ${level.level} reached`} onClose={onClose}>
    <div className="lu-flood" />
    <div className="lu-col">
      <div className="lu-who">
        <div className="lu-ava">{avatar}<span className="lu-pip" aria-hidden><b>{previous.level}</b></span></div>
        <small>Level {previous.level} · {previous.name}</small>
      </div>
      <div className="lu-barwrap" aria-hidden>
        {gained !== null && <span className="lu-gain">+{gained.toLocaleString()} XP</span>}
        <div className="lu-bar"><div className="lu-fill" style={{ width: pct(share) }}><span className="lu-shine" /></div></div>
        <div className="lu-xp"><span><b className="lu-n">{startXp.toLocaleString()}</b> XP</span><span>Level {level.level} at {level.floor.toLocaleString()}</span></div>
      </div>
      <div className="lu-hero" aria-hidden><span>{previous.level}</span></div>
      <div className="lu-copy">
        <h2>New level reached</h2>
        <p>{level.name === previous.name ? `${(level.next - level.xp).toLocaleString()} XP to level ${level.level + 1}.` : `You’re ${/^[aeiou]/i.test(level.name) ? "an" : "a"} ${level.name} now.`}</p>
      </div>
      <div className="lu-fx" aria-hidden />
      <div className="lu-cta"><Button size="xl" className="h-[50px] w-full rounded-[14px] text-base" onClick={() => dialog.current?.close()}>Continue</Button></div>
    </div>
  </dialog>;
}
