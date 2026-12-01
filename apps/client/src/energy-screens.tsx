// Goals ticket 26: rating one occurrence of a task or calendar event Energizing
// or Draining, with one tap or key: the task sheet's Energy field, the
// right-click menu (tasks and events) and b then e / b then d on a focused task.
// Choosing the current rating again clears it. Failures toast (toasts.ts).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BatteryLow, Zap } from "lucide-react";
import { energyValues } from "../../../packages/server/src/energy";
import { canRate, energyLabels, energyQuery, ratingFor, rateEnergy, taskOccurrence, type EnergyTarget, type EnergyValue } from "./energy";
import type { CalendarEventDto } from "./calendar";
import type { TaskDto } from "./tasks";
import { ToggleGroup, ToggleGroupItem } from "./ui";

export const energyIcons = { energizing: Zap, draining: BatteryLow } as const;
export const energyChoices = energyValues.map(value => ({ value, label: energyLabels[value], Icon: energyIcons[value] }));

export interface EnergySlots { value: EnergyValue | null; rate(rating: EnergyValue): void }

/** Slots for a task's or event's current occurrence; undefined until it has started (a done task always). */
export function useEnergy(userId: string, enabled = true) {
  const cache = useQueryClient();
  const ratings = useQuery({ ...energyQuery(userId), enabled }).data?.ratings ?? [];
  const write = useMutation({ mutationFn: rateEnergy(cache, userId) });
  const slots = (target: EnergyTarget, occurrence: string | null, ready: boolean): EnergySlots | undefined => {
    if (!ready) return undefined;
    const value = ratingFor(ratings, target, occurrence);
    return { value, rate: rating => write.mutate({ target, rating, current: value }) };
  };
  return {
    task: (task: TaskDto, now = new Date()) => slots({ taskId: task.id }, taskOccurrence(task), canRate(taskOccurrence(task), now, task.status === "done")),
    event: (event: CalendarEventDto, now = new Date()) => slots({ eventId: event.id }, event.start, canRate(event.start, now)),
  };
}

/** The task sheet's Energy field. */
export function EnergyToggle({ slots }: { slots: EnergySlots }) {
  return <ToggleGroup aria-label="Energy" variant="outline" size="sm" data-field="energy" value={slots.value ? [slots.value] : []}
    onValueChange={(next) => { const rating = (next[0] as EnergyValue | undefined) ?? slots.value; if (rating) slots.rate(rating); }}>
    {energyChoices.map(({ value, label, Icon }) => <ToggleGroupItem key={value} value={value} data-energy={value} className="gap-1 px-1.5"><Icon />{label}</ToggleGroupItem>)}
  </ToggleGroup>;
}
