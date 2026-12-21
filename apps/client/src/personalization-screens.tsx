import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePhone } from "./mobile-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CalendarDays, CalendarClock, CalendarRange, ChevronDown, Copy, Eye, EyeOff, FileUp, Hash, Inbox, LineChart, ListFilter, RotateCcw, Search, Star, Target, Trash2 } from "lucide-react";
import { personalization, personalizationReads } from "./runtime";
import { theme } from "./theme";
import { CUSTOM_CSS_MAX_LENGTH, applyDesign, applyWallpaper, defaultDesign, defaultPersonalization, designCode, personalizationKeys, readDesignCode, sidebarOrder, type PersonalizationDto, type SidebarEntry } from "./personalization";
import { SAFE_MODE, TOGGLE_CUSTOM_CSS_EVENT, applyCustomCss, sanitizeCss } from "./custom-css";
import { customCssPrompt } from "./theme-reference";
import { helpLink } from "./help";
import { toasts } from "./toasts";
import { SortableRow, SortableTasks } from "./bulk-views";
import { Badge, Button, Hint, Input, Label, Select, Switch, Textarea, cn } from "./ui";
import { AppearanceControls } from "./appearance-controls";

// ---- The account's document ----------------------------------------------------

/** Saves wait for a pause (sliders and drags send many changes); the latest wins. */
const SAVE_DELAY = 600;

/**
 * The account's design and sidebar. Until the account saves one, the defaults with
 * this device's current mode, so nothing changes for people who never open the settings.
 * `update` shows the change at once and saves it after a short pause.
 */
export function usePersonalization(userId: string) {
  const cache = useQueryClient();
  const query = useQuery(personalizationReads.document(userId));
  const save = useMutation({ mutationFn: personalization.save, meta: { action: () => "save your design" } });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const document: PersonalizationDto = query.data ?? { ...defaultPersonalization, design: { ...defaultDesign, mode: theme.mode() } };
  const update = (next: PersonalizationDto) => {
    // A read still in flight would land on top of this change (and the next edit would save its stale copy).
    void cache.cancelQueries({ queryKey: personalizationKeys.document(userId) });
    cache.setQueryData(personalizationKeys.document(userId), next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save.mutate(next), SAVE_DELAY);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return { document, loaded: query.status !== "pending", saved: query.data !== undefined && query.data !== null, update };
}

/**
 * In the shell: paints the account's design (and its mode) whenever it changes, and
 * keeps the mode in step when it changes elsewhere (the theme shortcut, the OS in System).
 */
export function PersonalizationSync({ userId }: { userId: string }) {
  const { document, loaded, saved, update } = usePersonalization(userId);
  const design = document.design;
  // By value: without a saved design the fallback is a new object each render, and repainting
  // the root's variables forces a style recalc of the whole page.
  const designKey = JSON.stringify(design);
  useEffect(() => {
    if (!loaded) return;
    if (saved && theme.mode() !== design.mode) theme.setMode(design.mode);
    applyDesign(design);
  }, [loaded, saved, designKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Only the image background shows the picture (the colours one keeps it stored, not painted).
  const wallpaper = design.background === "image" ? document.wallpaper : null;
  useEffect(() => { if (loaded) applyWallpaper(wallpaper); }, [loaded, wallpaper]);
  const customCss = document.customCss;
  useEffect(() => { if (loaded) applyCustomCss(customCss); }, [loaded, customCss]);
  const latest = useRef({ document, loaded, saved, update });
  latest.current = { document, loaded, saved, update };
  useEffect(() => { if (SAFE_MODE) toasts.add({ title: "Safe mode", description: "Custom CSS is off for this visit. Reload without ?safe to use it again." }); }, []);
  // The keyboard command (keyboard-screens.tsx): custom CSS off or on, saved like the settings switch.
  useEffect(() => {
    const toggle = () => {
      const { document: current, loaded: ready, update: write } = latest.current;
      if (!ready) return;
      if (!current.customCss) return void toasts.add({ title: "No custom CSS", description: "Add one in Settings › Appearance › Custom CSS." });
      const enabled = !current.customCss.enabled;
      write({ ...current, customCss: { ...current.customCss, enabled } });
      toasts.add({ title: enabled ? "Custom CSS on" : "Custom CSS off", description: enabled && SAFE_MODE ? "Safe mode: it shows after a reload without ?safe." : undefined });
    };
    window.addEventListener(TOGGLE_CUSTOM_CSS_EVENT, toggle);
    return () => window.removeEventListener(TOGGLE_CUSTOM_CSS_EVENT, toggle);
  }, []);
  useEffect(() => theme.subscribe(() => {
    const { document: current, saved: stored, update: write } = latest.current;
    // Light and dark have their own base colours: repaint the design on top of the new ones.
    applyDesign(current.design);
    if (stored && theme.mode() !== current.design.mode) write({ ...current, design: { ...current.design, mode: theme.mode() } });
  }), []);
  return null;
}

// ---- Settings › Appearance -----------------------------------------------------------

// The design controls live in appearance-controls.tsx (onboarding shows them too).
export { grainSpecks, presets, todaloRed } from "./appearance-controls";

export function AppearanceSettingsScreen({ userId }: { userId: string }) {
  const { document, loaded, update } = usePersonalization(userId);
  const design = document.design;
  const [code, setCode] = useState("");
  const [shared, setShared] = useState<string | null>(null);
  const label = "text-xs-plus font-semibold";
  // Editing before the saved document arrives would save the defaults over it (wallpaper included).
  if (!loaded) return null;
  return <div className="ui flex flex-col gap-5" data-appearance-settings="">
    <AppearanceControls document={document} update={update} />

    <section className="flex flex-col gap-2 border-t border-border-subtle pt-4" aria-labelledby="design-share">
      <div className="flex items-center justify-between gap-3">
        <h3 id="design-share" className={label}>Design code</h3>
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => { void navigator.clipboard?.writeText(designCode(design)).then(() => setShared("Design code copied."), () => setShared("Could not copy. Select the code instead.")); }}><Copy />Copy</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => update({ ...document, design: { ...defaultDesign, mode: design.mode } })}><RotateCcw />Reset</Button>
        </div>
      </div>
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); const pasted = readDesignCode(code); if (!pasted) { setShared("That isn't a Todalo design code."); return; } update({ ...document, design: pasted }); setCode(""); setShared("Design applied."); }}>
        <Input aria-label="Paste a design code" placeholder="Paste a design code" value={code} onChange={(event) => setCode(event.target.value)} />
        <Button type="submit" variant="outline" disabled={!code.trim()}>Apply</Button>
      </form>
      {shared && <Hint role="status">{shared}</Hint>}
    </section>

    <CustomCssSection document={document} update={update} />
  </div>;
}

/**
 * Appearance › Custom CSS (advanced, collapsed until there is some): a stylesheet of the
 * account's own, pasted or uploaded, applied over the design (custom-css.ts). The switch is
 * the settings' way to turn it off; ?safe and the keyboard toggle work when a theme hides it.
 */
function CustomCssSection({ document, update }: { document: PersonalizationDto; update: (next: PersonalizationDto) => void }) {
  const custom = document.customCss;
  const [open] = useState(custom !== null);
  const [note, setNote] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const setCss = (css: string, enabled = custom?.enabled ?? true) => update({ ...document, customCss: css ? { css, enabled } : null });
  const removed = useMemo(() => custom ? sanitizeCss(custom.css).removed : 0, [custom]);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.css$/i.test(file.name) && file.type !== "text/css") return setNote("Choose a .css file.");
    if (file.size > CUSTOM_CSS_MAX_LENGTH) return setNote("That file is over 64 KB.");
    try { setCss(await file.text(), true); setNote(null); } catch { setNote("That file couldn't be read."); }
  };
  const copyPrompt = () => void navigator.clipboard?.writeText(customCssPrompt()).then(
    () => toasts.add({ title: "Prompt copied", description: "Paste it into any AI assistant, then describe your theme." }),
    () => toasts.add({ title: "Couldn't copy the prompt", description: "Your browser blocked the clipboard. Try again." }));
  const hint = SAFE_MODE && custom?.enabled ? "Safe mode: custom CSS is off for this visit."
    : note ?? (removed ? `${removed === 1 ? "One part was" : `${removed} parts were`} left out: only data: URLs load, and no @import.`
      : <>Applied over the design above; only data: URLs load. Stuck? Open todalo with <span className="whitespace-nowrap">?safe</span> in the address.</>);
  return <section className="border-t border-border-subtle pt-4" aria-labelledby="design-custom-css" data-custom-css-settings="">
    <details open={open} className="group/advanced">
      <summary className="-m-1 flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2"><h3 id="design-custom-css" className="text-xs-plus font-semibold">Custom CSS</h3><Badge variant="outline">Advanced</Badge></span>
        <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-open/advanced:rotate-180" />
      </summary>
      <div className="mt-3 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <Label className="flex cursor-pointer items-center gap-2 font-normal">
            <Switch checked={Boolean(custom?.enabled)} disabled={!custom} onCheckedChange={(enabled) => { if (custom) update({ ...document, customCss: { ...custom, enabled } }); }} data-custom-css-switch="" />
            Use custom CSS
          </Label>
          <div className="flex items-center">
            <Button type="button" variant="ghost" size="sm" onClick={() => picker.current?.click()}><FileUp />Upload .css</Button>
            <Button type="button" variant="ghost" size="sm" onClick={copyPrompt}><Copy />Copy prompt</Button>
          </div>
          <input ref={picker} type="file" accept=".css,text/css" hidden onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
        </div>
        <Textarea aria-label="Custom CSS" spellCheck={false} autoCapitalize="off" autoCorrect="off" rows={5} maxLength={CUSTOM_CSS_MAX_LENGTH}
          className="field-sizing-fixed max-h-64 resize-y font-mono text-xs/relaxed" placeholder={"/* Paste or upload CSS, for example: */\n:root { --color-brand: #2f6fa6; }\n:root.dark { --color-brand: #7fb3d5; }"}
          value={custom?.css ?? ""} onChange={(event) => setCss(event.target.value)} data-custom-css-editor="" />
        <div className="flex items-start justify-between gap-3">
          <Hint role="status">{hint}</Hint>
          {custom && <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => { update({ ...document, customCss: null }); setNote(null); }}><Trash2 />Remove</Button>}
        </div>
        <a {...helpLink("custom-css")} className="w-fit text-xs-plus text-link hover:underline">How custom CSS works</a>
      </div>
    </details>
  </section>;
}

// ---- Settings › Sidebar --------------------------------------------------------------

/** sidebarOrder never yields a retired entry ("more"). */
type Shown = Exclude<SidebarEntry, "more">;
export const sidebarLabels: Record<Shown, { label: string; icon: ReactNode; hint?: string }> = {
  rituals: { label: "Due rituals", icon: <CalendarCheck />, hint: "Only while one is due" },
  season: { label: "Season", icon: <CalendarRange /> },
  goals: { label: "Goals", icon: <Target /> },
  search: { label: "Search", icon: <Search /> },
  inbox: { label: "Inbox", icon: <Inbox /> },
  today: { label: "Today", icon: <CalendarClock /> },
  upcoming: { label: "Upcoming", icon: <CalendarDays /> },
  filters: { label: "Filters & Labels", icon: <ListFilter /> },
  reporting: { label: "Reporting", icon: <LineChart /> },
  favorites: { label: "Favorites", icon: <Star />, hint: "When you have favourites" },
  projects: { label: "My Projects", icon: <Hash /> },
};

export function SidebarSettingsScreen({ userId }: { userId: string }) {
  const phone = usePhone();
  const { document, loaded, update } = usePersonalization(userId);
  const order = sidebarOrder(document.sidebar);
  const hidden = new Set(document.sidebar.hidden);
  const setSidebar = (next: { order?: SidebarEntry[]; hidden?: SidebarEntry[] }) => update({ ...document, sidebar: { order: next.order ?? order, hidden: next.hidden ?? [...hidden] } });
  const move = (id: SidebarEntry, overId: SidebarEntry, position: "before" | "after") => {
    const without = order.filter(item => item !== id);
    const at = without.indexOf(overId) + (position === "after" ? 1 : 0);
    setSidebar({ order: [...without.slice(0, at), id, ...without.slice(at)] });
  };
  if (!loaded) return null;
  return <div className="ui flex flex-col gap-4" data-sidebar-settings="">
    <Hint>Choose what {phone ? "Browse" : "the sidebar"} shows, and drag to reorder. Views next to each other share one list; Season, Goals, Favorites and My Projects each keep their heading.</Hint>
    <SortableTasks ids={order} label={(id) => sidebarLabels[id as Shown].label} onReorder={(id, overId, position) => move(id as SidebarEntry, overId as SidebarEntry, position)}>
      <ul className="flex flex-col" aria-label="Sidebar entries">{order.map(id => { const entry = sidebarLabels[id as Shown]; const shown = !hidden.has(id); return <li key={id}>
        <SortableRow id={id} title={entry.label} className="sidebar-setting group/row" handleClassName="inline-grid size-6 cursor-grab place-items-center text-muted-foreground [&_svg]:size-4">
          <span className={cn("flex min-w-0 flex-1 items-center gap-2.5 [&_svg]:size-4 [&_svg]:text-subtle-foreground", !shown && "text-muted-foreground")}>
            {entry.icon}<span className="truncate">{entry.label}</span>{entry.hint && <span className="text-xs text-subtle-foreground">{entry.hint}</span>}
          </span>
          <Button type="button" variant="ghost" size="sm" aria-pressed={shown} data-sidebar-toggle={id}
            aria-label={`${shown ? "Hide" : "Show"} ${entry.label}`} onClick={() => setSidebar({ hidden: shown ? [...hidden, id] : [...hidden].filter(item => item !== id) })}>
            {shown ? <Eye /> : <EyeOff />}{shown ? "Shown" : "Hidden"}
          </Button>
        </SortableRow>
      </li>; })}</ul>
    </SortableTasks>
    <div><Button type="button" variant="ghost" size="sm" onClick={() => setSidebar({ order: [...defaultPersonalization.sidebar.order], hidden: [] })}><RotateCcw />Reset to default</Button></div>
  </div>;
}

/** The sidebar's entries: Search pinned first (right under Add task), then the account's order without hidden ones (shell.tsx renders them). */
export function useSidebarLayout(userId: string): SidebarEntry[] {
  const { document } = usePersonalization(userId);
  const hidden = new Set(document.sidebar.hidden);
  return ["search", ...sidebarOrder(document.sidebar).filter(entry => !hidden.has(entry))];
}
