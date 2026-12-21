// Profile: who you are in todalo and how you are growing, as an overview with subpages
// (like Duolingo's): your level and the bar toward the next, the numbers at a glance, this
// week's streak, a row of your best badges and the ones you are closest to.
// "See all" opens /profile/badges, the whole collection with filters.
// The Today chip (ProgressChip) and the unlock moment (ProgressCelebrations) live here too.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Award, Camera, Check, ChevronLeft, ChevronRight, CircleCheck, Lock, Moon, Zap } from "lucide-react";
import type { Account } from "./session";
import { BADGES, RARITIES, badgeById, markLevelSeen, newWins, progressQuery, type BadgeDto, type DayState, type LevelDto, type LevelUp, type ProgressDto, type Rarity } from "./progress";
import { LevelUpScreen } from "./level-up";
import { ProgressBadge, RARITY_LABEL, RARITY_TEXT } from "./progress-badge";
import { StreakFlame, flameState } from "./progress-flame";
import { useProfilePhoto } from "./profile-photo";
import { useSheetDrag } from "./sheet-drag";
import {
  Avatar, AvatarFallback, AvatarImage, Button, Dialog, DialogContent, DialogDescription, DialogTitle, PageHeader, PageSection, cn,
} from "./ui";

const earnedOn = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/** `titled`: the page's own header (the phone's sheet has its own). */
export function ProfileScreen({ account, titled = true }: { account: Account; titled?: boolean }) {
  const query = useQuery(progressQuery(account.user.id));
  const [open, setOpen] = useState<string | null>(null);
  const progress = query.data;

  return <div className="ui flex flex-col pb-10" data-profile="">
    {titled && <PageHeader title="Profile" />}
    <ProfileHero account={account} progress={progress} />
    {query.isError && <LoadError onRetry={() => void query.refetch()} />}
    {progress && <>
      <Overview progress={progress} />
      <WeekCard progress={progress} />
      <BadgeRow badges={progress.badges} onOpen={setOpen} />
      <AlmostThere badges={progress.badges} onOpen={setOpen} />
    </>}
    {!progress && !query.isError && <div className="mt-6 h-40 animate-pulse rounded-xl bg-muted" aria-label="Loading your progress" />}
    <BadgeDialog badge={open ? progress?.badges.find(badge => badge.id === open) ?? null : null} onClose={() => setOpen(null)} />
  </div>;
}

/**
 * The phone's Profile (the Browse pill): a sheet over Browse, so pulling it down (or Done) is the
 * way back. A link inside leaves for its page and closes Browse too (`onLeave`).
 */
export function ProfileSheet({ account, onClose, onLeave }: { account: Account; onClose: () => void; onLeave: () => void }) {
  const { ref, close, handlers } = useSheetDrag<HTMLDivElement>(onClose, ".settings-grab, .settings-nav-head");
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    return () => previous?.focus?.();
  }, [ref]);
  return <div className="dialog-backdrop settings-backdrop" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="profile-sheet-title" tabIndex={-1} className="settings-dialog profile-sheet" {...handlers}
      onKeyDown={(event) => { if (event.key === "Escape") close(); }} onClick={(event) => { if ((event.target as Element).closest("a")) onLeave(); }} data-region="profile">
      <div className="settings-grab" aria-hidden="true" />
      <div className="settings-nav-head"><h2 id="profile-sheet-title" className="settings-title">Profile</h2>
        <button type="button" className="icon-button settings-close-narrow" aria-label="Done" onClick={close}><Check /></button></div>
      <div className="profile-sheet-body"><ProfileScreen account={account} titled={false} /></div>
    </div>
  </div>;
}

/** /profile/badges: the whole collection, filterable, collected apart from still-to-find. */
export function BadgesScreen({ account }: { account: Account }) {
  const query = useQuery(progressQuery(account.user.id));
  const [open, setOpen] = useState<string | null>(null);
  const progress = query.data;
  return <div className="ui flex flex-col pb-10" data-profile-badges="">
    <Button variant="ghost" size="sm" className="-ml-2 self-start text-muted-foreground" nativeButton={false} render={<Link to="/profile" />}>
      <ChevronLeft aria-hidden />Profile
    </Button>
    <PageHeader title="Badges" actions={progress && <span className="text-sm text-muted-foreground tabular-nums">{progress.badges.filter(badge => badge.earnedAt).length} / {BADGES.length} collected</span>} />
    {query.isError && <LoadError onRetry={() => void query.refetch()} />}
    {progress && <Collection badges={progress.badges} onOpen={setOpen} />}
    {!progress && !query.isError && <div className="mt-6 h-40 animate-pulse rounded-xl bg-muted" aria-label="Loading your badges" />}
    <BadgeDialog badge={open ? progress?.badges.find(badge => badge.id === open) ?? null : null} onClose={() => setOpen(null)} />
  </div>;
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return <p className="mt-6 text-sm text-muted-foreground">Your progress could not load. <Button variant="link" size="xs" onClick={onRetry}>Try again</Button></p>;
}

const RANK = Object.fromEntries(RARITIES.map((rarity, at) => [rarity, at])) as Record<Rarity, number>;
const rarityOf = (badge: BadgeDto) => badgeById(badge.id)?.rarity ?? "common";

function UserAvatar({ account, className, fontSize }: { account: Account; className?: string; fontSize: number }) {
  return <Avatar className={className}>
    {account.user.image && <AvatarImage src={account.user.image} alt="" />}
    <AvatarFallback className="font-semibold" style={{ fontSize }}>{account.user.name.slice(0, 1).toUpperCase()}</AvatarFallback>
  </Avatar>;
}

/** The account menu's avatar, everywhere but the Profile: a ring that fills toward the next level, the level on a pip. */
export function LevelAvatar({ account }: { account: Account }) {
  const { data } = useQuery(progressQuery(account.user.id));
  const level = data?.level;
  const round = 2 * Math.PI * 14;
  const share = level ? (level.xp - level.floor) / (level.next - level.floor) : 0;
  return <span className="level-avatar relative flex-none">
    <svg viewBox="0 0 30 30" className="absolute inset-0 size-full -rotate-90" aria-hidden>
      <circle cx={15} cy={15} r={14} fill="none" strokeWidth={2} className="stroke-muted" />
      {level && <circle cx={15} cy={15} r={14} fill="none" strokeWidth={2} strokeLinecap="round" className="stroke-foreground transition-[stroke-dasharray] duration-700"
        strokeDasharray={`${round * share} ${round}`} />}
    </svg>
    <UserAvatar account={account} className="absolute inset-[3px] size-auto" fontSize={12} />
    {level && <span className="absolute -right-1 -bottom-1 rounded-full border border-sidebar bg-foreground px-1 text-[9px] leading-[13px] font-bold text-background tabular-nums"
      aria-label={`Level ${level.level}`}>{level.level}</span>}
  </span>;
}

function ProfileHero({ account, progress }: { account: Account; progress?: ProgressDto }) {
  const level = progress?.level;
  const share = level ? Math.round(((level.xp - level.floor) / (level.next - level.floor)) * 100) : 0;
  const photo = useProfilePhoto();
  const [replaying, setReplaying] = useState(false);
  return <section className="mt-2 flex flex-col items-center gap-2 text-center sm:flex-row sm:gap-5 sm:text-left" aria-label="Level">
    {/* The photo is its own button: tap it to pick a new one (library, camera or Files on iOS). */}
    <button type="button" className="group relative flex-none cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-60"
      aria-label="Change photo" title="Change photo" disabled={photo.saving} onClick={photo.pick}>
      <UserAvatar account={account} className="size-20" fontSize={30} />
      <span aria-hidden className="absolute right-0 bottom-0 flex size-7 items-center justify-center rounded-full border-2 border-background bg-foreground text-background"><Camera className="size-3.5" /></span>
    </button>
    <input {...photo.input} />
    <div className="w-full min-w-0 flex-1">
      <p className="truncate text-xl font-semibold">{account.user.name}</p>
      <p className="text-xs-plus text-muted-foreground">
        {/* Tap the level to see its level-up again (there is none before level 2). */}
        {level ? <button type="button" className="cursor-pointer font-semibold text-foreground disabled:cursor-default" title="Replay the level-up" disabled={level.level < 2}
          onClick={() => setReplaying(true)}>Level {level.level} · {level.name}</button> : " "}
        {account.member && <> · since {new Date(account.member.since).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</>}
      </p>
      {level && <div className="mt-3 sm:max-w-sm">
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={level.floor} aria-valuemax={level.next} aria-valuenow={level.xp} aria-label={`${share}% to level ${level.level + 1}`}>
          <div className="h-full rounded-full bg-foreground transition-[width] duration-500" style={{ width: `${share}%` }} />
        </div>
        <p className="mt-1.5 flex justify-between gap-3 text-xs text-muted-foreground tabular-nums"
          title="Tasks give 10 XP, rituals 15 to 60, milestones 40.">
          <span>{level.xp.toLocaleString()} XP</span><span>{(level.next - level.xp).toLocaleString()} XP to level {level.level + 1}</span>
        </p>
      </div>}
      {photo.error && <p role="alert" className="mt-2 text-xs-plus text-destructive">{photo.error}</p>}
    </div>
    {replaying && level && <LevelUpScreen level={{ ...level, before: null }} avatar={<UserAvatar account={account} className="size-full" fontSize={24} />} onClose={() => setReplaying(false)} />}
  </section>;
}

/** The numbers at a glance, two by two. */
function Overview({ progress }: { progress: ProgressDto }) {
  const { level, streak, totals, badges } = progress;
  const tiles: [ReactNode, ReactNode, string][] = [
    [<StreakFlame state={flameState(streak)} size={22} />, streak.current.toLocaleString(), "Day streak"],
    [<Zap className="size-5 text-badge-gold-1" aria-hidden />, level.xp.toLocaleString(), "Total XP"],
    [<CircleCheck className="size-5 text-badge-uncommon" aria-hidden />, (totals.tasks + totals.milestones).toLocaleString(), "Tasks done"],
    [<Award className="size-5 text-badge-silver-3" aria-hidden />, <>{badges.filter(badge => badge.earnedAt).length}<span className="text-sm font-normal text-muted-foreground"> / {BADGES.length}</span></>, "Badges"],
  ];
  return <PageSection title="Overview">
    <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {tiles.map(([icon, value, label]) => <li key={label} className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
        <span className="flex size-6 flex-none items-center justify-center">{icon}</span>
        <span className="min-w-0"><span className="block text-lg leading-tight font-semibold tabular-nums">{value}</span>
          <span className="block text-xs text-muted-foreground">{label}</span></span>
      </li>)}
    </ul>
  </PageSection>;
}

/**
 * Four badges (six on wider screens) and "See all": the rarest collected (newest first within a rarity), topped up
 * with the ones closest to done so the row is never empty.
 */
function BadgeRow({ badges, onOpen }: { badges: BadgeDto[]; onOpen: (id: string) => void }) {
  const collected = badges.filter(badge => badge.earnedAt)
    .sort((a, b) => RANK[rarityOf(b)] - RANK[rarityOf(a)] || b.earnedAt!.localeCompare(a.earnedAt!));
  const next = badges.filter(badge => !badge.earnedAt).sort((a, b) => b.value / b.target - a.value / a.target);
  const shown = [...collected, ...next].slice(0, 6);
  return <PageSection title="Badges" actions={<SeeAll to="/profile/badges" label="See all badges" />}>
    <ul className="mt-3 grid grid-cols-4 gap-1 sm:grid-cols-6">
      {shown.map((badge, i) => <li key={badge.id} className={cn(i >= 4 && "max-sm:hidden")}><BadgeButton badge={badge} size={68} onOpen={onOpen} /></li>)}
    </ul>
  </PageSection>;
}

function SeeAll({ to, label }: { to: string; label: string }) {
  return <Button variant="ghost" size="xs" className="-mr-2 text-muted-foreground" nativeButton={false} render={<Link to={to} aria-label={label} />}>
    See all<ChevronRight aria-hidden />
  </Button>;
}

/** The locked badges closest to done, for a "what's next" pull. Only counted ones already started. */
function AlmostThere({ badges, onOpen }: { badges: BadgeDto[]; onOpen: (id: string) => void }) {
  const close = badges.filter(badge => !badge.earnedAt && badge.target > 1 && badge.value > 0)
    .sort((a, b) => b.value / b.target - a.value / a.target).slice(0, 3);
  if (!close.length) return null;
  return <PageSection title="Almost there">
    <ul className="mt-3 divide-y divide-border-subtle rounded-xl border border-border bg-card">
      {close.map(badge => {
        const definition = badgeById(badge.id)!;
        return <li key={badge.id}>
          <button type="button" onClick={() => onOpen(badge.id)} data-badge={badge.id}
            className="flex w-full items-center gap-3 p-3 text-left outline-none first:rounded-t-xl last:rounded-b-xl hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <ProgressBadge badge={definition} earned={false} size={44} />
            <span className="min-w-0 flex-1">
              <span className="flex justify-between gap-3 text-sm font-semibold">{definition.name}
                <span className="text-xs font-normal text-muted-foreground tabular-nums">{badge.value.toLocaleString()} / {badge.target.toLocaleString()}</span></span>
              <span className="block truncate text-xs text-muted-foreground"><span className={cn("font-semibold", RARITY_TEXT[definition.rarity])}>{RARITY_LABEL[definition.rarity]}</span> · {definition.description}</span>
              <span className={cn("mt-1.5 block h-1 overflow-hidden rounded-full bg-muted", RARITY_TEXT[definition.rarity])} aria-hidden>
                <span className="block h-full rounded-full bg-current" style={{ width: `${Math.round(badge.value / badge.target * 100)}%` }} />
              </span>
            </span>
          </button>
        </li>;
      })}
    </ul>
  </PageSection>;
}

type Filter = "all" | "earned" | Rarity;

function Collection({ badges, onOpen }: { badges: BadgeDto[]; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const byId = new Map(badges.map(badge => [badge.id, badge]));
  const state = (id: string) => byId.get(id) ?? { id, earnedAt: null, value: 0, target: 1 };
  const earned = (id: string) => Boolean(byId.get(id)?.earnedAt);
  const inFilter = BADGES.filter(badge => filter === "all" || filter === "earned" || badge.rarity === filter)
    .sort((a, b) => RANK[a.rarity] - RANK[b.rarity]);
  // Two shelves, so collected and not-yet never mix: collected (newest first), then the rest (closest first).
  const collected = inFilter.filter(badge => earned(badge.id))
    .sort((a, b) => RANK[b.rarity] - RANK[a.rarity] || byId.get(b.id)!.earnedAt!.localeCompare(byId.get(a.id)!.earnedAt!));
  const locked = filter === "earned" ? [] : inFilter.filter(badge => !earned(badge.id))
    .sort((a, b) => { const sa = state(a.id), sb = state(b.id); return sb.value / sb.target - sa.value / sa.target || RANK[a.rarity] - RANK[b.rarity]; });
  const count = (rarity: Rarity) => { const of = BADGES.filter(badge => badge.rarity === rarity); return `${of.filter(badge => earned(badge.id)).length}/${of.length}`; };
  const filters: [Filter, ReactNode][] = [["all", "All"], ["earned", "Collected"],
    ...RARITIES.map(rarity => [rarity, <>{RARITY_LABEL[rarity]} <span className="tabular-nums opacity-70">{count(rarity)}</span></>] as [Filter, ReactNode])];
  const shelf = (title: string, list: typeof BADGES, isEarned: boolean) => list.length > 0 && <div className="mt-4" data-shelf={isEarned ? "collected" : "locked"}>
    <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
      {isEarned ? <Check className="size-3.5 text-foreground" strokeWidth={3} aria-hidden /> : <Lock className="size-3.5" aria-hidden />}
      {title} <span className="font-normal tabular-nums">{list.length}</span>
    </p>
    <ul className={cn("mt-2 grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2", !isEarned && "gap-y-3")}>
      {list.map(badge => <li key={badge.id}><BadgeButton badge={state(badge.id)} size={64} onOpen={onOpen} tile /></li>)}
    </ul>
  </div>;
  return <div className="mt-2">
    {/* Scrolls sideways on narrow screens; the edge fades so it reads as more to the right. */}
    <div className="no-scrollbar -mx-4 mt-3 flex snap-x gap-1.5 overflow-x-auto scroll-px-4 px-4 pb-1 [mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-2.5rem),transparent)]"
      role="group" aria-label="Filter badges">
      {filters.map(([value, text]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
        className={cn("shrink-0 snap-start rounded-full px-3 py-1 text-xs whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring",
          filter === value ? "bg-foreground text-background" : "bg-muted hover:bg-accent")}>{text}</button>)}
    </div>
    {shelf("Collected", collected, true)}
    {shelf("Still to find", locked, false)}
    {!collected.length && !locked.length && <p className="mt-3 text-sm text-muted-foreground">None collected yet.</p>}
  </div>;
}

/**
 * A badge in the case. `tile` (the collection) makes the difference loud: collected ones sit
 * on a card in full colour with their date; locked ones are a faded outline with a lock and a bar.
 */
function BadgeButton({ badge, size, onOpen, withRarity = false, tile = false }: { badge: BadgeDto; size: number; onOpen: (id: string) => void; withRarity?: boolean; tile?: boolean }) {
  const definition = badgeById(badge.id)!;
  const earnedIt = Boolean(badge.earnedAt);
  const share = Math.min(1, badge.value / badge.target);
  return <button type="button" onClick={() => onOpen(badge.id)} data-badge={badge.id} data-earned={earnedIt || undefined}
    className={cn("flex h-full w-full flex-col items-center gap-1.5 rounded-xl p-1.5 text-center outline-none focus-visible:ring-2 focus-visible:ring-ring",
      tile && earnedIt && "border border-border bg-card pt-2.5 pb-2 shadow-xs hover:border-border-hover",
      tile && !earnedIt && "border border-dashed border-border pt-2.5 pb-2 hover:bg-accent",
      !tile && "hover:bg-accent")}>
    <span className="relative">
      <ProgressBadge badge={definition} earned={earnedIt} size={size} className={cn(tile && !earnedIt && "opacity-60 grayscale")} />
      {tile && !earnedIt && <span className="absolute right-0 bottom-0 flex size-5 items-center justify-center rounded-full border-2 border-background bg-muted text-muted-foreground" aria-hidden>
        <Lock className="size-2.5" strokeWidth={2.5} /></span>}
    </span>
    <span className={cn("text-xs leading-tight", earnedIt ? "font-semibold" : "text-muted-foreground")}>{definition.name}</span>
    {withRarity && <span className={cn("-mt-1 text-[10px] font-semibold", RARITY_TEXT[definition.rarity])}>{RARITY_LABEL[definition.rarity]}</span>}
    {tile && earnedIt && <span className={cn("-mt-1 text-[10px] font-medium", RARITY_TEXT[definition.rarity])}>{RARITY_LABEL[definition.rarity]}</span>}
    {tile && !earnedIt && <span className="mt-auto flex w-full flex-col items-center gap-1 px-1">
      {badge.target > 1 && <span className="block h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden><span className="block h-full rounded-full bg-muted-foreground/60" style={{ width: `${Math.round(share * 100)}%` }} /></span>}
      <span className="text-[10px] text-muted-foreground tabular-nums">{badge.target > 1 ? `${badge.value.toLocaleString()} / ${badge.target.toLocaleString()}` : "Not yet"}</span>
    </span>}
    {!tile && !earnedIt && badge.target > 1 && <span className="text-[10px] text-muted-foreground tabular-nums">{badge.value.toLocaleString()} / {badge.target.toLocaleString()}</span>}
  </button>;
}

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_LABEL: Record<DayState, string> = { done: "active", rest: "rest day", missed: "missed", open: "today, not yet", ahead: "ahead" };

/** This week's days (the gentle streak), the best run and the rest day. */
function WeekCard({ progress }: { progress: ProgressDto }) {
  const { current, longest, restLeft, week } = progress.streak;
  return <PageSection title="This week" actions={<span className="text-xs text-muted-foreground">
    {restLeft ? "1 rest day left" : "Rest day used"}{longest > current ? ` · Best ${longest}` : ""}</span>}>
    <ol className="mt-3 flex justify-between gap-1 rounded-xl border border-border bg-card px-4 py-3" aria-label="This week">
      {week.map(({ day, state }, at) => <li key={day} className="flex flex-col items-center gap-1" aria-label={`${WEEKDAYS[at]}: ${DAY_LABEL[state]}`}>
        <span className={cn("flex size-6 items-center justify-center rounded-full",
          state === "done" && "bg-foreground text-background",
          state === "rest" && "border border-dashed border-muted-foreground text-muted-foreground",
          state === "open" && "border border-foreground",
          (state === "missed" || state === "ahead") && "bg-muted")}>
          {state === "done" && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
          {state === "rest" && <Moon className="size-3" aria-hidden />}
        </span>
        <span className="text-[10px] text-muted-foreground" aria-hidden>{WEEKDAYS[at]}</span>
      </li>)}
    </ol>
  </PageSection>;
}

function BadgeDialog({ badge, onClose, celebrating = false }: { badge: BadgeDto | null; onClose: () => void; celebrating?: boolean }) {
  const definition = badge ? badgeById(badge.id) : undefined;
  return <Dialog open={Boolean(definition)} onOpenChange={(open) => { if (!open) onClose(); }}>
    {definition && badge && <DialogContent className="justify-items-center text-center" data-badge-dialog={badge.id}>
      {celebrating && <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Badge unlocked</p>}
      <ProgressBadge badge={definition} earned={Boolean(badge.earnedAt)} size={148} animate
        className={cn(celebrating && "motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:fade-in-0 motion-safe:duration-500")} />
      <div className="grid gap-1">
        <DialogTitle className="text-lg font-semibold">{definition.name}</DialogTitle>
        <p className={cn("text-xs font-semibold tracking-wide uppercase", RARITY_TEXT[definition.rarity])}>{RARITY_LABEL[definition.rarity]}</p>
      </div>
      <DialogDescription className="text-sm text-muted-foreground">
        {definition.description}.{" "}
        {badge.earnedAt ? `Earned ${earnedOn(badge.earnedAt)}.` : badge.target > 1 ? `${badge.value.toLocaleString()} of ${badge.target.toLocaleString()} so far.` : "Not yet."}
      </DialogDescription>
      {celebrating && <Button autoFocus onClick={onClose}>Nice</Button>}
    </DialogContent>}
  </Dialog>;
}

/** The Today header's quiet chip: the streak, opens the Profile (on the phone, `onOpen` raises the Profile sheet instead). */
export function ProgressChip({ userId, onOpen }: { userId: string; onOpen?: () => void }) {
  const { data } = useQuery(progressQuery(userId));
  if (!data) return null;
  const { current, today } = data.streak;
  return <Button variant="ghost" size="sm" {...(onOpen ? { onClick: onOpen } : { nativeButton: false, render: <Link to="/profile" /> })} data-progress-chip=""
    aria-label={`${current}-day streak${today ? "" : ", nothing done yet today"}. Open your profile.`}
    className="gap-1 text-muted-foreground tabular-nums no-underline hover:no-underline">
    <StreakFlame state={flameState(data.streak)} size={16} className="size-4" />{current}
  </Button>;
}

/**
 * Mounted once in the Shell: when the progress query shows a new badge, it opens
 * the unlock dialog (several at once, one after another); a new level takes the whole
 * screen first (level-up.tsx), then come the badges it brought.
 */
export function ProgressCelebrations({ account }: { account: Account }) {
  const userId = account.user.id;
  const { data } = useQuery(progressQuery(userId));
  const [queue, setQueue] = useState<BadgeDto[]>([]);
  const [levelUp, setLevelUp] = useState<LevelUp | null>(null);
  useEffect(() => {
    if (!data) return;
    const wins = newWins(userId, data);
    if (wins.badges.length) setQueue(queue => [...queue, ...data.badges.filter(badge => wins.badges.includes(badge.id))]);
    if (wins.levelUp) setLevelUp(wins.levelUp);
    // Right away, so another device opening now skips it; a failure retries on the next look.
    if (wins.levelSeen) markLevelSeen(wins.levelSeen).catch(() => { /* this device's own record still holds */ });
  }, [userId, data]);
  if (levelUp) return <LevelUpScreen level={levelUp} avatar={<UserAvatar account={account} className="size-full" fontSize={24} />} onClose={() => setLevelUp(null)} />;
  return <BadgeDialog badge={queue[0] ?? null} celebrating onClose={() => setQueue(queue => queue.slice(1))} />;
}

/** The account menu's Profile row hint: just the level, muted, like a shortcut. */
export function ProfileMenuLevel({ userId, className }: { userId: string; className?: string }) {
  const { data } = useQuery(progressQuery(userId));
  return data ? <span className={className}>Lv {data.level.level}</span> : null;
}
