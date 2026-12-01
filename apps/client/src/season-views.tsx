import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { CalendarRange, History, Pencil, Plus } from "lucide-react";
import { Sprout } from "./sprout-face";
import { nextGoalColor, type GoalColor, type GoalDto, type GoalIcon as GoalIconName, type NewGoal } from "./goals";
import { CoachExplanation, CoachRecommendation, ColorPicker, FormError, GoalIcon, GoalStatusBadge, IconPicker, LoadFailure, SeasonTarget } from "./goal-views";
import { TrajectoryChart } from "./trajectory-chart";
import { SeasonSetup, type SeasonPlan } from "./season-setup";
import type { SeasonSetupDto, SeasonSetupInput } from "./coach";
import type { RecommendationSlot } from "./goal-views";
import { primaryGuideline, seasonLengths, tooManyPrimary, type CapacityDto, type CurrentSeasonDto, type GoalStatusDto, type NextSeason, type SeasonDto, type SeasonGoalDto, type SeasonGoalPatch, type SeasonTier } from "./seasons";
import type { ReadState } from "./views";
import { releaseFocus } from "./software-keyboard";
import {
  Alert, AlertAction, AlertDescription, Button, Checkbox, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field,
  FieldLabel, FieldLegend, FieldSet, Hint, Input, Label, List, ListRow, PageHeader, PageSection, Progress, RadioGroup, RadioGroupItem, Select,
  SelectContent, SelectItem, SelectTrigger, SelectValue, SidebarSectionHeader, Switch, Textarea, ToggleGroup, ToggleGroupItem, cn, sidebarItemClassName,
} from "./ui";
import { SeasonSkeleton } from "./skeletons";

// Pure season views (goals tickets 04-05): no runtime imports. Built only from src/ui (docs/agents/ui.md).
type Write = { pending: boolean; error: string | null };
type Season = NonNullable<CurrentSeasonDto["season"]>;

/** Today as the date input's value, in the device's own zone. */
const localToday = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
/** A calendar date plus whole days, without timezone drift. */
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
/** "5 Jan – 29 Mar 2026" (the last day is start + length - 1); the start's year shows when it differs. */
export const seasonRange = (season: Pick<SeasonDto, "startDate" | "lengthDays">) => {
  const end = addDays(season.startDate, season.lengthDays - 1);
  return `${(end.slice(0, 4) === season.startDate.slice(0, 4) ? dayMonth : fullDay).format(at(season.startDate))} – ${fullDay.format(at(end))}`;
};
/** The sidebar's short form: "Day 52 of 84", "Starts in 3 days", "Over". */
export const seasonShortLabel = ({ phase, day, length, startsIn }: Season["progress"]) =>
  phase === "upcoming" ? `Starts in ${plural(startsIn, "day")}` : phase === "over" ? "Over" : `Day ${day} of ${length}`;

const goalPath = (goalId: string) => `/goals/${encodeURIComponent(goalId)}`;

/** The sidebar's Seasons section, separate from Goals: the current season (or a way to start one) and the latest past ones. */
export function SeasonsNav({ current, past }: { current: Season | null; past: SeasonDto[] }) {
  return <section className="ui flex flex-col" aria-label="Seasons">
    <SidebarSectionHeader title="Seasons" />
    {current ? <NavLink to="/season" end className={cn(sidebarItemClassName, "flex-none!")}><CalendarRange /><span className="flex-1 truncate">Current season</span><span className="text-xs text-subtle-foreground">{seasonShortLabel(current.progress)}</span></NavLink>
      : <NavLink to="/season" end className={cn(sidebarItemClassName, "flex-none! text-muted-foreground")}><Plus /><span className="truncate">Start a season</span></NavLink>}
    {/* ponytail: the latest three; the season page lists them all. */}
    {past.slice(0, 3).map(season => <NavLink key={season.id} to={`/season/${encodeURIComponent(season.id)}`} className={cn(sidebarItemClassName, "flex-none! text-muted-foreground")}><History /><span className="truncate">{seasonRange(season)}</span></NavLink>)}
  </section>;
}

/** Primary/Secondary as a two-button switch; `data-season-goal-action="tier"` is the other tier (Shift+P). */
function TierToggle({ value, onChange, disabled, action }: { value: SeasonTier; onChange(tier: SeasonTier): void; disabled?: boolean; action?: boolean }) {
  return <ToggleGroup aria-label="Tier" variant="outline" size="sm" value={[value]} disabled={disabled}
    onValueChange={(next) => { const tier = next[0] as SeasonTier | undefined; if (tier && tier !== value) onChange(tier); }}>
    {(["primary", "secondary"] as const).map(tier => <ToggleGroupItem key={tier} value={tier} className="px-2.5 text-xs-plus"
      data-season-goal-action={action && value !== tier ? "tier" : undefined}>{tier === "primary" ? "Primary" : "Secondary"}</ToggleGroupItem>)}
  </ToggleGroup>;
}

/** "Day 52 of 84 · 32 days left", or when it starts / that its last day passed. */
export function seasonDayLabel({ phase, day, length, daysLeft, startsIn }: Season["progress"]) {
  if (phase === "upcoming") return `Starts in ${plural(startsIn, "day")} · ${plural(length, "day")}`;
  if (phase === "over") return `All ${length} days done`;
  return `Day ${day} of ${length} · ${daysLeft ? `${plural(daysLeft, "day")} left` : "last day"}`;
}

export function SeasonView({ state, goals, past, explanations, recommendations, capacity, onRetry, onSetup, suggest, settingUp, onCreate, onUpdate, onRemove, onEnd, review, onPlan, write }: {
  state: ReadState<CurrentSeasonDto>; goals: GoalDto[]; past: SeasonDto[]; onRetry: () => void;
  /** Ticket 17: the Coach's status explanations by goal ID (empty without a provider). */ explanations?: Record<string, string>;
  /** Ticket 21: the Coach's recommendations by goal ID (none without a provider). */ recommendations?: Record<string, RecommendationSlot>;
  /** Ticket 25: the Coach's capacity estimate (undefined without a provider). */ capacity?: CapacitySlot;
  /** Before the first season (or after one ended): the season setup saves the season, its goals and their starting points. */
  onSetup: (plan: SeasonPlan) => Promise<unknown>;
  /** The Coach's goal suggestions for the setup (undefined without a provider). */
  suggest?: (input: SeasonSetupInput) => Promise<SeasonSetupDto>;
  /** While the setup saves: it stays on screen until its goals are in, even once the season itself is. */
  settingUp?: boolean;
  /** Creates a goal and adds it to this season. */
  onCreate: (goal: NewGoal, tier: SeasonTier, target: string) => Promise<unknown>;
  onUpdate: (goalId: string, patch: SeasonGoalPatch) => Promise<unknown>;
  onRemove: (goalId: string) => Promise<unknown>;
  onEnd: (next: NextSeason | null) => Promise<unknown>;
  /** Ticket 14: while the Season review is on; `due` from the season's last day. */
  review?: { due: boolean; done: boolean; onStart: () => void };
  /** Ticket 23: a planning session with the Coach (only with a provider). */
  onPlan?: () => void;
  write: Write;
}) {
  const [ending, setEnding] = useState(false);
  if (state.status === "pending") return <SeasonSkeleton />;
  if (state.status === "error") return <div className="ui"><LoadFailure error={state.error} onRetry={onRetry} /></div>;
  const season = state.data?.season;
  if (!season || settingUp) return <div className="ui max-w-page">
    <PageHeader title="New season" />
    <SeasonSetup existing={goals.filter(goal => !goal.archived)} suggest={suggest} onStart={onSetup} write={write} />
    <PastSeasons seasons={past} />
  </div>;
  const primary = season.goals.filter(goal => goal.tier === "primary");
  const { day, length, phase } = season.progress;
  return <div className="ui max-w-page" data-season-id={season.id}>
    <PageHeader title="Season" actions={<>
      {onPlan && <Button variant="outline" size="sm" data-season-action="plan" onClick={onPlan}><Sprout size={16} still />Plan with the Coach</Button>}
      {review && <Button variant="outline" size="sm" data-season-action="review" onClick={review.onStart}>Season review</Button>}
      <Button variant="outline" size="sm" data-season-action="end" onClick={() => setEnding(true)}>End season</Button>
    </>} />
    <p className="text-muted-foreground" data-season-phase={phase}><strong className="font-semibold text-foreground">{seasonDayLabel(season.progress)}</strong> · {seasonRange(season)}</p>
    <Progress aria-hidden="true" className="mt-2 mb-4" value={phase === "upcoming" ? 0 : Math.round(day / length * 100)} />
    {season.intention && <p className="mb-4 border-l-2 border-brand pl-3 text-sm text-muted-foreground" data-season-intention="">{season.intention}</p>}
    {review?.due && !review.done && <div role="status" className="mb-4" data-season-review-due=""><Alert><AlertDescription>
      {phase === "over" ? "This season's last day has passed." : "Today is this season's last day."} Look back on it and choose what continues.
    </AlertDescription><AlertAction><Button size="sm" onClick={review.onStart}>Start Season review</Button></AlertAction></Alert></div>}
    {tooManyPrimary(season.goals) && <div role="status" className="mb-4"><Alert><AlertDescription>
      {primary.length} primary goals. Around {primaryGuideline} keeps your best time protected; consider making some secondary.
    </AlertDescription></Alert></div>}
    {write.error && <FormError>{write.error}</FormError>}
    {season.goals.length > 0 && <PageSection title="Trajectory" aria-label="Trajectory">
      {/* The trajectory waits for measurement: no band (all Too early) means no line or projection worth reading yet. */}
      {Object.values(season.statuses).some(status => status.band !== "too_early")
        ? <TrajectoryChart goals={season.goals} statuses={season.statuses} day={phase === "upcoming" ? 0 : day} length={length} />
        : <Hint className="py-2" data-trajectory-pending="">Your trajectory appears after your first Weekly review, once a week of ratings and tasks has been measured. Until then every goal shows Too early.</Hint>}
    </PageSection>}
    {capacity && primary.length > 0 && <Capacity key={capacity.data?.availableMinutes ?? "none"} slot={capacity} goals={primary} />}
    <TierSections goals={season.goals} row={goal => <SeasonGoalRow key={goal.id} goal={goal} status={season.statuses[goal.goalId]} explanation={explanations?.[goal.goalId]} recommendation={recommendations?.[goal.goalId]} onUpdate={onUpdate} onRemove={onRemove} write={write} />}
      empty={{ primary: "No primary goals yet. These get your best time.", secondary: "No secondary goals. These are the first to drop when time runs short." }} />
    {/* Choosing among existing goals belongs to setting up a season (Start / End season); a running season only adds new ones. */}
    <NewSeasonGoal count={goals.length} onCreate={onCreate} write={write} />
    <PastSeasons seasons={past} />
    <Dialog open={ending} onOpenChange={setEnding}>
      <DialogContent size="xl">{ending && <EndSeason season={season} onEnd={onEnd} onCancel={() => setEnding(false)} write={write} />}</DialogContent>
    </Dialog>
  </div>;
}

export interface CapacitySlot { data: CapacityDto | undefined; loading: boolean; saving: boolean; error: string | null; onSave(availableMinutes: number | null): Promise<unknown> }

const hours = (minutes: number) => `${Math.round(minutes / 30) / 2} h`;

/**
 * Ticket 25: what the primary goals need a week (the Coach's estimate) against
 * the time the user says they have; a warning when they need more.
 */
function Capacity({ slot, goals }: { slot: CapacitySlot; goals: SeasonGoalDto[] }) {
  const { data } = slot;
  const saved = data?.availableMinutes ?? null;
  const [value, setValue] = useState(saved === null ? "" : String(saved / 60));
  const parsed = value.trim() === "" ? null : Number(value);
  const valid = parsed === null || (Number.isFinite(parsed) && parsed >= 0 && parsed <= 168);
  async function submit(event: FormEvent) {
    event.preventDefault();
    try { await slot.onSave(parsed === null ? null : Math.round(parsed * 60)); } catch { /* shown through slot.error */ }
  }
  const titles = new Map(goals.map(goal => [goal.goalId, goal.title]));
  return <PageSection title="Capacity" aria-label="Primary goal capacity" data-capacity="">
    {data?.over && <div role="status" className="mb-3" data-capacity-over=""><Alert><AlertDescription>
      Your primary goals need about {hours(data.neededMinutes ?? 0)} a week, more than the {hours(data.availableMinutes ?? 0)} you have. Consider making one secondary or lowering a target.
    </AlertDescription></Alert></div>}
    {slot.loading ? <Hint className="py-1">The Coach is estimating what your primary goals need…</Hint>
      : data?.goals ? <>
        {!data.over && <p className="text-sm" data-capacity-needed={data.neededMinutes}>Your primary goals need about <strong className="font-semibold">{hours(data.neededMinutes ?? 0)} a week</strong>{saved !== null ? `; you have ${hours(saved)}.` : "."}</p>}
        <ul className="mt-1 flex flex-col gap-0.5 text-xs-plus text-muted-foreground">
          {data.goals.map(goal => <li key={goal.goalId}>{titles.get(goal.goalId) ?? "Goal"}: {hours(goal.minutesPerWeek)} · {goal.reason}</li>)}
        </ul>
      </> : <Hint className="py-1">The Coach could not estimate this time. Test the connection in Settings › Coach.</Hint>}
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={submit}>
      <Field className="w-auto"><FieldLabel htmlFor="season-capacity">Time you have for primary goals <span className="font-normal text-muted-foreground">hours a week</span></FieldLabel>
        <Input id="season-capacity" className="w-28" type="number" inputMode="decimal" min={0} max={168} step={0.5} value={value} onChange={event => setValue(event.target.value)} placeholder="e.g. 10" aria-invalid={!valid} /></Field>
      <Button type="submit" variant="outline" data-season-action="capacity" disabled={slot.saving || !valid || (saved === null ? parsed === null : parsed === saved / 60)}>Save</Button>
    </form>
    {slot.error && <FormError>{slot.error}</FormError>}
  </PageSection>;
}

function TierSections({ goals, row, empty }: { goals: SeasonGoalDto[]; row: (goal: SeasonGoalDto) => ReactNode; empty: Record<SeasonTier, string> }) {
  return (["primary", "secondary"] as const).map(tier => {
    const items = goals.filter(goal => goal.tier === tier);
    return <PageSection key={tier} title={tier === "primary" ? "Primary" : "Secondary"} aria-label={tier === "primary" ? "Primary goals" : "Secondary goals"}>
      {items.length ? <List>{items.map(row)}</List> : <Hint className="py-2">{empty[tier]}</Hint>}
    </PageSection>;
  });
}

function PastSeasons({ seasons }: { seasons: SeasonDto[] }) {
  if (!seasons.length) return null;
  return <PageSection title="Past seasons" aria-label="Past seasons" className="mt-9">
    <List>{seasons.map(season => <ListRow key={season.id} className="justify-between">
      <Link className="hover:underline hover:underline-offset-4" to={`/season/${encodeURIComponent(season.id)}`}>{seasonRange(season)}</Link>
      <span className="text-xs-plus text-muted-foreground">{plural(season.goals.length, "goal")}</span>
    </ListRow>)}</List>
  </PageSection>;
}

const GoalTitle = ({ goalId, color, icon, title, archived }: { goalId: string; color: string; icon?: string; title: string; archived?: boolean }) =>
  <Link className="inline-flex min-w-0 items-center gap-2 self-start font-medium [overflow-wrap:anywhere] hover:underline hover:underline-offset-4" to={goalPath(goalId)}>
    <GoalIcon color={color} icon={icon} />{title}{archived && <span className="font-normal text-muted-foreground"> (archived)</span>}
  </Link>;

/** A past season, read-only: its goals with the tiers and targets they had. */
export function PastSeasonView({ state, id, onRetry }: { state: ReadState<SeasonDto[]>; id: string; onRetry: () => void }) {
  if (state.status === "pending") return <SeasonSkeleton />;
  if (state.status === "error") return <div className="ui"><LoadFailure error={state.error} onRetry={onRetry} /></div>;
  const season = state.data?.find(item => item.id === id);
  const back = <Button variant="outline" size="sm" nativeButton={false} render={<Link to="/season" />}>Current season</Button>;
  if (!season) return <div className="ui flex max-w-page flex-col items-start gap-3"><PageHeader title="Season" />
    <Hint>This season does not exist or is still running.</Hint>{back}</div>;
  return <div className="ui max-w-page" data-season-id={season.id}>
    <PageHeader title={`Season ${seasonRange(season)}`} actions={back} />
    <p className="text-muted-foreground">{plural(season.lengthDays, "day")}{season.endedAt && ` · ended ${fullDay.format(new Date(season.endedAt))}`}</p>
    <TierSections goals={season.goals} empty={{ primary: "No primary goals.", secondary: "No secondary goals." }} row={goal => <ListRow key={goal.id} data-season-goal={goal.goalId}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5"><GoalTitle goalId={goal.goalId} color={goal.color} icon={goal.icon} title={goal.title} /><SeasonTarget text={goal.target} /></div>
    </ListRow>} />
  </div>;
}

/** Date and length fields shared by starting a season and starting the next one when ending. */
function useSeasonDates(initialStart: string) {
  const [startDate, setStartDate] = useState(initialStart);
  const [choice, setChoice] = useState<"long" | "short" | "custom">("long");
  const [custom, setCustom] = useState("42");
  const lengthDays = choice === "custom" ? Number(custom) : seasonLengths[choice];
  const valid = Boolean(startDate) && Number.isInteger(lengthDays) && lengthDays >= 1 && lengthDays <= 366;
  const fields = <>
    <Field className="max-w-48"><FieldLabel htmlFor="season-start">Start date</FieldLabel><Input id="season-start" type="date" required value={startDate} onChange={event => setStartDate(event.target.value)} /></Field>
    <FieldSet className="gap-2"><FieldLegend variant="label">Length</FieldLegend>
      <div className="flex min-h-control flex-wrap items-center gap-x-5 gap-y-2">
        <RadioGroup aria-label="Length" value={choice} onValueChange={(value) => setChoice(value as typeof choice)} className="flex w-auto flex-wrap gap-x-5 gap-y-2">
          {([["long", "12 weeks"], ["short", "4 weeks"], ["custom", "Custom"]] as const).map(([value, label]) => <Label key={value} className="flex cursor-pointer items-center gap-2 font-normal"><RadioGroupItem value={value} />{label}</Label>)}
        </RadioGroup>
        {choice === "custom" && <Label className="flex items-center gap-2 font-normal"><Input type="number" aria-label="Days" className="w-20" min={1} max={366} step={1} required value={custom} onChange={event => setCustom(event.target.value)} />days</Label>}
      </div>
    </FieldSet>
  </>;
  return { startDate, lengthDays, valid, fields };
}

/**
 * Which goals continue, each with a fresh tier and target, and the next
 * season's dates: the fields shared by the End season dialog and the Season
 * review's last step (ticket 14). Ending and starting are one server write.
 */
function useEndSeason(season: SeasonDto, onEnd: (next: NextSeason | null) => Promise<unknown>) {
  const dayAfter = addDays(season.startDate, season.lengthDays);
  const dates = useSeasonDates(dayAfter > localToday() ? dayAfter : localToday());
  const [startNext, setStartNext] = useState(true);
  const [carry, setCarry] = useState(() => Object.fromEntries(season.goals.map(goal => [goal.goalId, { on: !goal.archived, tier: goal.tier, target: goal.target }])));
  const set = (goalId: string, patch: Partial<(typeof carry)[string]>) => setCarry(current => ({ ...current, [goalId]: { ...current[goalId]!, ...patch } }));
  const chosen = season.goals.filter(goal => carry[goal.goalId]?.on);
  const valid = !startNext || (dates.valid && chosen.every(goal => carry[goal.goalId]!.target.trim()));
  async function submit(event: FormEvent) {
    event.preventDefault();
    const next = startNext ? { startDate: dates.startDate, lengthDays: dates.lengthDays, goals: chosen.map(goal => ({ goalId: goal.goalId, tier: carry[goal.goalId]!.tier, target: carry[goal.goalId]!.target })) } : null;
    try { await onEnd(next); } catch { /* shown through write.error */ }
  }
  const fields = <>
    <Label className="flex cursor-pointer items-center gap-2 font-normal"><Checkbox checked={startNext} onCheckedChange={setStartNext} />Start the next season now</Label>
    {startNext && <>
      {dates.fields}
      <FieldSet className="gap-0"><FieldLegend variant="label">Goals that continue</FieldLegend>
        {season.goals.length ? season.goals.map(goal => {
          const item = carry[goal.goalId]!;
          return <div key={goal.id} className="flex flex-col gap-2 border-t border-border-subtle py-2.5" data-season-carry={goal.goalId}>
            <Label className="flex cursor-pointer items-center gap-2 font-normal"><Checkbox checked={item.on} disabled={goal.archived} onCheckedChange={(on) => set(goal.goalId, { on })} />
              <GoalIcon color={goal.color} icon={goal.icon} />{goal.title}{goal.archived && <span className="text-muted-foreground"> (archived)</span>}</Label>
            {item.on && <div className="flex flex-wrap items-center gap-2 pl-6">
              <Select items={[{ value: "primary", label: "Primary" }, { value: "secondary", label: "Secondary" }]} value={item.tier} onValueChange={(tier) => { if (tier) set(goal.goalId, { tier: tier as SeasonTier }); }}>
                <SelectTrigger aria-label="Tier" className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="primary">Primary</SelectItem><SelectItem value="secondary">Secondary</SelectItem></SelectContent>
              </Select>
              <Input aria-label="Next target" placeholder="Next target" className="min-w-48 flex-1" value={item.target} onChange={event => set(goal.goalId, { target: event.target.value })} required maxLength={1_000} />
            </div>}
          </div>;
        }) : <Hint>No goals in this season. Add goals to the next one after it starts.</Hint>}
      </FieldSet>
      {tooManyPrimary(chosen.map(goal => carry[goal.goalId]!)) && <div role="status"><Alert><AlertDescription>More than {primaryGuideline} primary goals; consider making some secondary.</AlertDescription></Alert></div>}
    </>}
  </>;
  return { fields, submit, valid, label: startNext ? "End and start next" : "End season" };
}

function EndSeason({ season, onEnd, onCancel, write }: { season: SeasonDto; onEnd: (next: NextSeason | null) => Promise<unknown>; onCancel: () => void; write: Write }) {
  const form = useEndSeason(season, onEnd);
  return <form ref={releaseFocus} className="flex min-h-0 flex-col gap-4" aria-label="End season" onSubmit={form.submit}>
    <DialogHeader><DialogTitle>End season</DialogTitle><DialogDescription>This season and its goals, tiers and targets are kept as history.</DialogDescription></DialogHeader>
    <DialogBody className="flex flex-col gap-4">
      {form.fields}
      {write.error && <FormError>{write.error}</FormError>}
    </DialogBody>
    <DialogFooter>
      <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
      <Button type="submit" data-season-action="confirm-end" disabled={write.pending || !form.valid}>{form.label}</Button>
    </DialogFooter>
  </form>;
}

/** The Season review's last step (ticket 14): the End season fields inline in the ritual panel. */
export function EndSeasonStep({ season, onEnd, write, back }: { season: SeasonDto; onEnd: (next: NextSeason | null) => Promise<unknown>; write: Write; back: ReactNode }) {
  const form = useEndSeason(season, onEnd);
  return <form ref={releaseFocus} className="flex flex-col gap-4" aria-label="End season" onSubmit={form.submit}>
    {form.fields}
    {write.error && <FormError>{write.error}</FormError>}
    <div className="flex items-center justify-between gap-2">
      {back}
      <Button type="submit" size="sm" data-season-action="confirm-end" disabled={write.pending || !form.valid}>{form.label}</Button>
    </div>
  </form>;
}

const escape = (close: () => void) => (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); close(); } };

/** A goal not in the season: switching it on asks for its tier and target, then adds it. */
/** A brand-new goal made here: created with its colour and added to this season in one step. */
function NewSeasonGoal({ count, onCreate, write }: { count: number; onCreate: (goal: NewGoal, tier: SeasonTier, target: string) => Promise<unknown>; write: Write }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState<GoalColor>(() => nextGoalColor(count));
  const [icon, setIcon] = useState<GoalIconName>("target");
  const [tier, setTier] = useState<SeasonTier>("primary");
  const [target, setTarget] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    try { await onCreate({ title, description, color, icon }, tier, target); setTitle(""); setIcon("target"); setDescription(""); setTarget(""); setOpen(false); } catch { /* shown through write.error */ }
  }
  if (!open) return <Button variant="ghost" className="mt-1 -ml-2 font-normal text-muted-foreground hover:text-brand" data-season-action="add-goal" onClick={() => { setColor(nextGoalColor(count)); setOpen(true); }}><Plus className="text-brand" />New goal</Button>;
  return <form ref={releaseFocus} className="mt-3 flex flex-col gap-4 rounded-xl border border-border p-4" aria-label="New goal" onSubmit={submit} onKeyDown={escape(() => setOpen(false))}>
    <Field><FieldLabel htmlFor="season-goal-title">Goal</FieldLabel><Input id="season-goal-title" autoFocus value={title} onChange={event => setTitle(event.target.value)} required maxLength={200} placeholder="e.g. Ship the beta" /></Field>
    <Field><FieldLabel htmlFor="season-goal-description">Description <span className="font-normal text-muted-foreground">optional, shown on the goal page</span></FieldLabel>
      <Textarea id="season-goal-description" value={description} onChange={event => setDescription(event.target.value)} rows={2} maxLength={10_000} placeholder="Why this goal matters" /></Field>
    <div className="flex flex-col gap-4 sm:flex-row sm:gap-8"><ColorPicker value={color} onChange={setColor} /><IconPicker value={icon} color={color} onChange={setIcon} /></div>
    <FieldSet className="gap-2"><FieldLegend variant="label">Tier</FieldLegend><TierToggle value={tier} onChange={setTier} /></FieldSet>
    <Field><FieldLabel htmlFor="season-goal-target">Target this season</FieldLabel><Input id="season-goal-target" value={target} onChange={event => setTarget(event.target.value)} required maxLength={1_000} placeholder="What does done look like by the season's end?" /></Field>
    <div className="flex justify-end gap-2">
      <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
      <Button type="submit" disabled={write.pending || !title.trim() || !target.trim()}>Create and add</Button>
    </div>
  </form>;
}

/** One goal in the season: switch it off to remove it (the goal stays), change its tier, move its target (the text is replaced). */
function SeasonGoalRow({ goal, status, explanation, recommendation, onUpdate, onRemove, write }: {
  goal: SeasonGoalDto; status?: GoalStatusDto; explanation?: string; recommendation?: RecommendationSlot; onUpdate: (goalId: string, patch: SeasonGoalPatch) => Promise<unknown>; onRemove: (goalId: string) => Promise<unknown>; write: Write;
}) {
  const [editing, setEditing] = useState(false);
  const [target, setTarget] = useState(goal.target);
  async function submit(event: FormEvent) {
    event.preventDefault();
    try { await onUpdate(goal.goalId, { target }); setEditing(false); } catch { /* shown through write.error */ }
  }
  return <ListRow data-season-goal={goal.goalId} className="items-start gap-3 py-2.5">
    {/* ponytail: no confirm; only this season's row and target go, the goal itself stays. */}
    <Switch className="mt-1" aria-label={`Include ${goal.title} in this season`} data-season-goal-action="include" checked disabled={write.pending}
      onCheckedChange={() => void onRemove(goal.goalId).catch(() => undefined)} />
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2"><GoalTitle goalId={goal.goalId} color={goal.color} icon={goal.icon} title={goal.title} archived={goal.archived} />{status && <GoalStatusBadge status={status} />}</div>
      {editing ? <form className="flex gap-2" onSubmit={submit} onKeyDown={escape(() => setEditing(false))}>
        <Input aria-label={`Target for ${goal.title}`} autoFocus value={target} onChange={event => setTarget(event.target.value)} required maxLength={1_000} />
        <Button type="submit" disabled={write.pending || !target.trim()}>Save</Button>
      </form> : <SeasonTarget text={goal.target} />}
      {goal.baseline && <span className="text-xs text-muted-foreground" data-season-goal-start="">Started from: {goal.baseline}</span>}
      <CoachExplanation text={explanation} />
      <CoachRecommendation goalId={goal.goalId} title={goal.title} slot={recommendation} />
    </div>
    <div className="flex shrink-0 items-center gap-1">
      <TierToggle value={goal.tier} action disabled={write.pending} onChange={(tier) => void onUpdate(goal.goalId, { tier }).catch(() => undefined)} />
      <Button variant="ghost" size="icon-sm" data-season-goal-action="target" aria-label={`Move target for ${goal.title}`} title="Move target" aria-expanded={editing}
        onClick={() => { setTarget(goal.target); setEditing(!editing); }}><Pencil /></Button>
    </div>
  </ListRow>;
}
