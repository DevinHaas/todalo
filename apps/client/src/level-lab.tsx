// Lab for the level-up moment (level.html, dev server only): pick a level, play it, replay it.
// ?level=10 picks the level reached; the bar starts 85% of the way there with +130 XP gained.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "./ui/styles.css";
import { Button } from "./ui";
import { LevelUpScreen } from "./level-up";
import { levelFloor, levelFor } from "./progress";

function Lab() {
  const [reached, setReached] = useState(() => Math.max(2, Number(new URLSearchParams(location.search).get("level")) || 10));
  const [playing, setPlaying] = useState(true);
  const floor = levelFloor(reached), before = Math.round(floor - (floor - levelFloor(reached - 1)) * .15);
  return <main className="grid min-h-svh place-content-center justify-items-center gap-3">
    <p className="text-sm text-muted-foreground">Level reached</p>
    <div className="flex items-center gap-2">
      <Button variant="outline" onClick={() => setReached(level => Math.max(2, level - 1))}>−</Button>
      <span className="w-10 text-center text-lg font-semibold tabular-nums">{reached}</span>
      <Button variant="outline" onClick={() => setReached(level => level + 1)}>+</Button>
    </div>
    <Button onClick={() => setPlaying(true)}>Play</Button>
    {playing && <LevelUpScreen level={{ ...levelFor(before + 130), before }} onClose={() => setPlaying(false)}
      avatar={<span className="grid size-full place-items-center rounded-full bg-muted text-2xl font-semibold text-foreground">D</span>} />}
  </main>;
}

createRoot(document.getElementById("root")!).render(<Lab />);
