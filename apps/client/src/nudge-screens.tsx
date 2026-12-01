// Goals ticket 27: the nudge in context. Today and Upcoming show a banner while
// no task of a current-season primary goal has a time today (or in the next
// seven days); it goes as soon as one is scheduled. Hidden with Goals.
import { useQuery } from "@tanstack/react-query";
import { Target } from "lucide-react";
import { primaryTimePlanned } from "../../../packages/server/src/nudges";
import { goalReads, seasonReads } from "./runtime";
import { useGoalsShown } from "./goal-screens";
import { addDays, startOfDay } from "./schedule";
import { localZone } from "./seasons";
import type { TaskDto } from "./tasks";
import { Alert, AlertDescription, AlertTitle } from "./ui";

/** "A", "A or B", "A, B or C". */
const either = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;

export function PrimaryTimeBanner({ userId, tasks, days, now = new Date() }: { userId: string; tasks: readonly TaskDto[]; days: 1 | 7; now?: Date }) {
  const shown = useGoalsShown(userId);
  const season = useQuery({ ...seasonReads.current(userId), enabled: shown }).data?.season;
  const links = useQuery({ ...goalReads.links(userId), enabled: shown }).data;
  if (!shown || !season || season.progress.phase !== "running" || !links) return null;
  const primary = season.goals.filter(goal => goal.tier === "primary" && !goal.archived);
  const from = startOfDay(now);
  if (!primary.length || primaryTimePlanned({ tasks, goalIds: primary.map(goal => goal.goalId), links, from, to: addDays(from, days), zone: localZone() })) return null;
  return <Alert className="ui mb-4" data-primary-time-banner="">
    <Target />
    <AlertTitle>No time planned for your primary goals {days === 1 ? "today" : "in the next 7 days"}</AlertTitle>
    <AlertDescription>Give {either(primary.map(goal => goal.title))} a slot on your schedule.</AlertDescription>
  </Alert>;
}
