// Settings › Appearance's design controls (mode, background, accent, style), shared by the
// settings screen and onboarding's "Make it yours" step. No runtime here: the caller owns the
// account's document and passes `update` (usePersonalization in the app, local state in the lab).
import { useRef, useState, type ComponentProps, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Image as ImageIcon, ImagePlus, Minus, Monitor, Moon, Palette, Plus, Sun, X } from "lucide-react";
import {
  defaultDesign, fieldColor, fieldPoint, grainStrength, wallpaperFromFile,
  type DesignBackground, type DesignBorders, type DesignCorners, type DesignDto, type DesignFont, type DesignMode, type PersonalizationDto,
} from "./personalization";
import { Button, Hint, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SliderControl, SwatchPicker, Tabs, TabsContent, TabsList, TabsTrigger, ToggleGroup, ToggleGroupItem, cn, type Swatch } from "./ui";

/** A design without its mode: what a preset sets (the device keeps its mode). */
type Look = Omit<DesignDto, "mode">;
const lookKeys = (Object.keys(defaultDesign) as (keyof DesignDto)[]).filter((key): key is keyof Look => key !== "mode");
const plain = Object.fromEntries(lookKeys.map(key => [key, defaultDesign[key]])) as Look;
/** A whole look: anything a preset leaves out is the default (today's font, corners, borders, no glass). */
const look = (design: Partial<Look>): Look => ({ ...plain, ...design });

/** Ready-made designs: one click, then tune. */
export const presets: { name: string; design: Look }[] = [
  { name: "Todalo", design: look({}) },
  { name: "Sage", design: look({ colors: ["#a8c3a0", "#d6e2c9"], intensity: 55, grain: 25, accent: "#4f7a55" }) },
  { name: "Ocean", design: look({ colors: ["#7fb3d5", "#a9c9e8"], intensity: 55, grain: 15, accent: "#2f6fa6" }) },
  { name: "Dusk", design: look({ colors: ["#b9a3d6", "#e3a6b8"], intensity: 60, grain: 30, accent: "#8a5cc2" }) },
  { name: "Ember", design: look({ colors: ["#f0a873", "#e9757a"], intensity: 50, grain: 35, accent: "#d2552f" }) },
  { name: "Sand", design: look({ colors: ["#e6d3b3"], intensity: 65, grain: 45, accent: "#9b6b35" }) },
  { name: "Forest", design: look({ colors: ["#6f9a7a", "#3f6b5a"], intensity: 60, grain: 40, accent: "#3d7a57" }) },
  { name: "Slate", design: look({ colors: ["#9aa5b4"], intensity: 45, grain: 20, accent: "#4a5a73" }) },
  // Riced-desktop looks: monospace, lined panels and glass over the colours (or a wallpaper).
  { name: "Terminal", design: look({ colors: ["#b3a679", "#6f6448"], intensity: 60, grain: 15, accent: "#6b5c1f", font: "jetbrains-mono", corners: "sharp", borders: "strong", borderColor: "#8f8458", glass: 50 }) },
  { name: "Harbor", design: look({ colors: ["#5d6b85", "#8fa9c4"], intensity: 55, accent: "#4f7cac", font: "plex-mono", borders: "subtle", borderColor: "#7f98b5", glass: 45 }) },
];

export const sameDesign = (a: Look, b: Look) => lookKeys.every(key => JSON.stringify(a[key]) === JSON.stringify(b[key]));

/** Todalo's own red: no accent (`accent: null`). */
export const TODALO_ACCENT = "todalo";
const accents: Swatch<string>[] = [
  { value: TODALO_ACCENT, label: "Todalo red", color: "#dc4c3e" },
  { value: "#e07a2f", label: "Orange", color: "#e07a2f" }, { value: "#c9a227", label: "Gold", color: "#c9a227" },
  { value: "#3d8b5a", label: "Green", color: "#3d8b5a" }, { value: "#2c8c8c", label: "Teal", color: "#2c8c8c" },
  { value: "#2f6fa6", label: "Blue", color: "#2f6fa6" }, { value: "#6a5acd", label: "Indigo", color: "#6a5acd" },
  { value: "#a04ab4", label: "Purple", color: "#a04ab4" }, { value: "#c2457a", label: "Pink", color: "#c2457a" },
  { value: "#505a66", label: "Graphite", color: "#505a66" },
];

/** The default's swatch red, for previews that must not follow the current accent (onboarding's Todalo look). */
export const todaloRed = accents[0]!.color;
const modes: { value: DesignMode; label: string; icon: ReactNode }[] = [
  { value: "system", label: "System", icon: <Monitor /> }, { value: "light", label: "Light", icon: <Sun /> }, { value: "dark", label: "Dark", icon: <Moon /> },
];

// Names only, never previews in each font: showing them would download every font's files.
const fonts: { value: DesignFont; label: string }[] = [
  { value: "system", label: "System" }, { value: "geist", label: "Geist" }, { value: "serif", label: "Source Serif" },
  { value: "jetbrains-mono", label: "JetBrains Mono" }, { value: "plex-mono", label: "IBM Plex Mono" },
];
const backgrounds: { value: DesignBackground; label: string; icon: ReactNode }[] = [{ value: "color", label: "Colour", icon: <Palette /> }, { value: "image", label: "Image", icon: <ImageIcon /> }];
const cornerOptions: { value: DesignCorners; label: string }[] = [{ value: "sharp", label: "Sharp" }, { value: "soft", label: "Soft" }, { value: "round", label: "Round" }];
const borderOptions: { value: DesignBorders; label: string }[] = [{ value: "none", label: "None" }, { value: "subtle", label: "Subtle" }, { value: "strong", label: "Strong" }];

/** Glass's track: a checkerboard (see-through) that shows more of itself towards 100. */
const glassTrack = "linear-gradient(to right, var(--color-muted), transparent), repeating-conic-gradient(var(--color-border-hover) 0 25%, transparent 0 50%) 0 0 / 8px 8px";

// The field's hues at mid depth, as gradient stops (no "longer hue" interpolation: older WebKit lacks it).
const hues = `linear-gradient(to right, ${Array.from({ length: 13 }, (_, i) => fieldColor(i / 12, 0.5)).join(", ")})`;

/**
 * Grain's track: specks that thicken from none (left) to full grain (right) along the grain's own
 * strength curve (grainStrength), so the strip reads like the texture it sets. A fixed
 * seed, so they never jump between renders. x and y are 0-1 across the track, r in px.
 */
export const grainSpecks = (() => {
  let seed = 42;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  return Array.from({ length: 420 }, () => ({ x: random(), y: random(), r: 0.8 + random() * 0.6, keep: random() }))
    .filter(speck => speck.keep < grainStrength(speck.x * 100));
})();

/** The specks up to the value are inked: the track's fill. */
function GrainTrack({ value }: { value: number }) {
  return <svg className="size-full" data-grain-track="">
    {grainSpecks.map((speck, i) => <circle key={i} cx={`${speck.x * 100}%`} cy={`${18 + speck.y * 64}%`} r={speck.r}
      className={speck.x * 100 <= value ? "fill-foreground/85" : "fill-muted-foreground/60"} />)}
  </svg>;
}

/**
 * A slider whose track pictures what it sets. The picture is decoration (hidden from
 * screen readers); the slider keeps its own name, value and keys.
 */
function PictureSlider({ picture, ...props }: { picture: ReactNode } & ComponentProps<typeof SliderControl>) {
  return <div className="relative isolate">
    {/* ponytail: sits under the slider's 18px control (h-4, 1px up = same centre); follow the primitive if it changes height. */}
    <div aria-hidden="true" className="absolute inset-x-0 bottom-px -z-10 h-4 overflow-hidden rounded-full bg-muted">{picture}</div>
    <SliderControl {...props} className="[&_[data-slot=slider-dot]]:ring-2 [&_[data-slot=slider-dot]]:ring-background [&_[data-slot=slider-range]]:hidden [&_[data-slot=slider-track]]:bg-transparent" />
  </div>;
}

/** The colour field: a dot grid of hues (left to right) from pale (top) to deep (bottom); each colour is a handle. */
function ColorField({ colors, onChange }: { colors: string[]; onChange: (colors: string[]) => void }) {
  const field = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const pick = (event: ReactPointerEvent, index: number) => {
    const box = field.current!.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    onChange(colors.map((color, i) => i === index ? fieldColor(x, y) : color));
  };
  const nudge = (index: number, dx: number, dy: number) => {
    const point = fieldPoint(colors[index]!);
    onChange(colors.map((color, i) => i === index ? fieldColor((point.x + dx + 1) % 1, point.y + dy) : color));
  };
  return <div ref={field} className="design-field" data-design-field="" style={{ "--design-hues": hues } as CSSProperties}
    onPointerDown={(event) => { if ((event.target as Element).closest("[data-design-handle]")) return; event.currentTarget.setPointerCapture(event.pointerId); setDragging(0); pick(event, 0); }}
    onPointerMove={(event) => { if (dragging !== null) pick(event, dragging); }}
    onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}>
    {colors.map((color, index) => { const point = fieldPoint(color); return <button key={index} type="button" data-design-handle={index}
      className="absolute size-7 -translate-1/2 cursor-grab rounded-full border-[3px] border-white shadow-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-muted" style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%`, background: color, zIndex: dragging === index ? 2 : 1 }}
      aria-label={`Colour ${index + 1} of ${colors.length}: ${color}. Arrow keys move it.`}
      onPointerDown={(event) => { event.stopPropagation(); field.current!.setPointerCapture(event.pointerId); setDragging(index); }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 0.1 : 0.02;
        const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        const move = moves[event.key];
        if (move) { event.preventDefault(); nudge(index, ...move); }
      }} />; })}
  </div>;
}

/** Mode, background (colours or a picture, grain, glass), accent and style: every part of a design. */
export function AppearanceControls({ document, update }: { document: PersonalizationDto; update: (next: PersonalizationDto) => void }) {
  const design = document.design;
  const picker = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [wallpaperNote, setWallpaperNote] = useState<string | null>(null);
  const set = (change: Partial<DesignDto>) => update({ ...document, design: { ...design, ...change } });
  const chooseWallpaper = async (file: File | undefined) => {
    if (!file) return;
    setPreparing(true);
    setWallpaperNote(null);
    try {
      const wallpaper = await wallpaperFromFile(file);
      // A new picture is what the user wants to see: the image background, with some glass to see it through.
      update({ ...document, wallpaper, design: { ...design, background: "image", glass: design.glass || 40 } });
    } catch { setWallpaperNote("That image couldn't be used. Try a JPEG, PNG or WebP."); }
    finally { setPreparing(false); }
  };
  const preset = presets.find(preset => sameDesign(preset.design, design));
  const accent = design.accent ?? TODALO_ACCENT;
  const customAccent = !accents.some(swatch => swatch.value === accent);
  const label = "text-xs-plus font-semibold";
  const image = design.background === "image";
  return <>
    <section className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5" aria-labelledby="design-mode">
      <h3 id="design-mode" className={label}>Mode</h3>
      <ToggleGroup aria-labelledby="design-mode" variant="outline" value={[design.mode]} onValueChange={(next) => { const mode = next[0] as DesignMode | undefined; if (mode) set({ mode }); }}>
        {modes.map(mode => <ToggleGroupItem key={mode.value} value={mode.value} className="gap-1.5 px-2.5">{mode.icon}{mode.label}</ToggleGroupItem>)}
      </ToggleGroup>
    </section>

    <section className="flex flex-col gap-3 rounded-xl border border-border-subtle p-3" aria-labelledby="design-background" data-design-background="">
      <div className="-mb-1 flex min-h-7 items-center justify-between gap-2">
        <h3 id="design-background" className={label}>Background</h3>
        {image ? <div className="flex items-center">
          {document.wallpaper && <Button type="button" variant="ghost" size="sm" disabled={preparing} onClick={() => picker.current?.click()}><ImagePlus />{preparing ? "Preparing…" : "Replace"}</Button>}
          {document.wallpaper && <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove the wallpaper" onClick={() => update({ ...document, wallpaper: null })}><X /></Button>}
        </div> : <div className="flex items-center">
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove a colour" disabled={design.colors.length <= 1}
            onClick={() => set({ colors: design.colors.slice(0, -1) })}><Minus /></Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Add a colour (a gradient)" disabled={design.colors.length >= 3}
            onClick={() => { const last = fieldPoint(design.colors.at(-1)!); set({ colors: [...design.colors, fieldColor((last.x + 0.12) % 1, last.y)], intensity: design.intensity || 50 }); }}><Plus /></Button>
        </div>}
        <input ref={picker} type="file" accept="image/*" hidden
          onChange={(event) => { void chooseWallpaper(event.target.files?.[0]); event.target.value = ""; }} />
      </div>
      {/* One backdrop at a time: the tabs switch it (both stay stored), only the active one renders in the app. */}
      <Tabs value={design.background} className="relative gap-3"
        onValueChange={(next) => { const background = next as DesignBackground; set({ background, ...(background === "image" && document.wallpaper && !design.glass && { glass: 40 }) }); }}>
        <TabsList aria-label="Background" className="absolute top-2 left-1/2 z-10 h-auto -translate-x-1/2 gap-0.5 rounded-full bg-[color-mix(in_oklch,var(--color-popover)_82%,transparent)] p-0.5 shadow-sm backdrop-blur-sm">
          {backgrounds.map(item => <TabsTrigger key={item.value} value={item.value} data-design-background-tab={item.value}
            className="h-6 flex-none rounded-full border-transparent px-2.5 data-active:border-transparent data-active:bg-[color-mix(in_oklch,var(--color-foreground)_12%,transparent)]">{item.icon}{item.label}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="color" className="flex flex-col gap-3">
          <ColorField colors={design.colors} onChange={(colors) => set({ colors, intensity: design.intensity || 50 })} />
          <div className="flex items-center gap-3">
            {/* ponytail: ten presets scroll sideways in the narrowest pane (w-0: they never widen it). Sharp-cornered looks get square swatches. */}
            <div className="-m-1 flex w-0 min-w-0 flex-1 gap-2 overflow-x-auto p-1" role="group" aria-label="Ready-made designs">
              {presets.map(item => <button key={item.name} type="button" title={item.name} aria-label={`Use ${item.name}`} aria-pressed={item === preset}
                className={cn("size-6 shrink-0 cursor-pointer shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--color-foreground)_14%,transparent)] outline-none transition-shadow hover:ring-2 hover:ring-border-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-2 aria-pressed:ring-offset-background",
                  item.design.corners === "sharp" ? "rounded-[3px]" : "rounded-full")}
                style={{ background: item.design.colors.length > 1 ? `linear-gradient(135deg, ${item.design.colors.join(", ")})` : item.design.colors[0] }}
                onClick={() => set(item.design)} />)}
            </div>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground" aria-hidden="true">{preset?.name ?? "Custom"}</span>
          </div>
          <PictureSlider name="Intensity" value={design.intensity} valueLabel={design.intensity === 0 ? "Off" : undefined} min={0} max={100} step={1} unit="%"
            onValueChange={(intensity: number) => set({ intensity })}
            picture={<div className="size-full" style={{ background: `linear-gradient(to right, transparent, ${design.colors.join(", ")})` }} />} />
        </TabsContent>
        <TabsContent value="image">
          {document.wallpaper
            ? <div aria-hidden="true" className="h-34 rounded-[calc(.625rem*var(--design-corners,1))] bg-muted bg-cover bg-center" data-wallpaper-preview="" style={{ backgroundImage: `url("${document.wallpaper}")` }} />
            : <button type="button" className="flex h-34 w-full cursor-pointer rounded-[calc(.625rem*var(--design-corners,1))] bg-muted flex-col items-center justify-center gap-1 pt-6 text-xs-plus text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5"
              disabled={preparing} onClick={() => picker.current?.click()}><ImagePlus />{preparing ? "Preparing…" : "Choose an image"}</button>}
        </TabsContent>
      </Tabs>
      <PictureSlider name="Grain" value={design.grain} valueLabel={design.grain === 0 ? "Off" : undefined} min={0} max={100} step={1} unit="%"
        onValueChange={(grain: number) => set({ grain })} picture={<GrainTrack value={design.grain} />} />
      <PictureSlider name="Glass" value={design.glass} valueLabel={design.glass === 0 ? "Off" : undefined} min={0} max={100} step={1} unit="%"
        onValueChange={(glass: number) => set({ glass })} picture={<div className="size-full" style={{ background: glassTrack }} />} />
      <Hint role="status">{wallpaperNote ?? (!image ? "Intensity tints the sidebar and page; glass lets the colours show through the panels."
        : !document.wallpaper ? "Choose a picture to show behind the app."
        : design.glass === 0 ? "Raise glass to see your wallpaper."
        : "Glass lets your wallpaper show through the sidebar, page and dialogs.")}</Hint>
    </section>

    <section className="flex flex-col gap-2" aria-labelledby="design-accent">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="design-accent" className={label}>Accent</h3>
        <Hint className="truncate">Buttons, links, selection and today</Hint>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <SwatchPicker aria-labelledby="design-accent" swatches={accents} value={customAccent ? "" : accent} onValueChange={(next) => set({ accent: next === TODALO_ACCENT ? null : next })} />
        <label title="Any colour" data-active={customAccent || undefined}
          className="relative block size-6 cursor-pointer rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background data-active:ring-2 data-active:ring-foreground data-active:ring-offset-2 data-active:ring-offset-background">
          <input type="color" className="absolute inset-0 size-full cursor-pointer rounded-full opacity-0" aria-label="Any accent colour" value={design.accent ?? "#dc4c3e"} onChange={(event) => set({ accent: event.target.value })} />
        </label>
      </div>
    </section>

    <section className="flex flex-col gap-2" aria-labelledby="design-style">
      <h3 id="design-style" className={label}>Style</h3>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span id="design-font" className="text-sm">Font</span>
        <Select items={fonts} value={design.font} onValueChange={(font) => { if (font) set({ font: font as DesignFont }); }}>
          <SelectTrigger size="sm" aria-labelledby="design-font" className="w-40" data-design-font=""><SelectValue /></SelectTrigger>
          <SelectContent>{fonts.map(font => <SelectItem key={font.value} value={font.value}>{font.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span id="design-corners" className="text-sm">Corners</span>
        <ToggleGroup aria-labelledby="design-corners" variant="outline" value={[design.corners]} onValueChange={(next) => { const corners = next[0] as DesignCorners | undefined; if (corners) set({ corners }); }}>
          {cornerOptions.map(option => <ToggleGroupItem key={option.value} value={option.value} className="px-2.5">{option.label}</ToggleGroupItem>)}
        </ToggleGroup>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span id="design-borders" className="text-sm">Borders</span>
        <div className="flex items-center gap-2">
          {design.borderColor && <Button type="button" variant="ghost" size="icon-sm" aria-label="Use the theme's border colour" onClick={() => set({ borderColor: null })}><X /></Button>}
          <label title="Border colour" className="relative block size-6 shrink-0 cursor-pointer rounded-full shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--color-foreground)_14%,transparent)] focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background"
            style={{ background: design.borderColor ?? "conic-gradient(var(--color-border-strong) 0 50%, var(--color-border) 0)" }}>
            {/* Picking a colour with borders off turns subtle ones on, so the colour shows. */}
            <input type="color" className="absolute inset-0 size-full cursor-pointer rounded-full opacity-0" aria-label="Border colour" value={design.borderColor ?? "#808080"}
              onChange={(event) => set({ borderColor: event.target.value, borders: design.borders === "none" ? "subtle" : design.borders })} />
          </label>
          <ToggleGroup aria-labelledby="design-borders" variant="outline" value={[design.borders]} onValueChange={(next) => { const borders = next[0] as DesignBorders | undefined; if (borders) set({ borders }); }}>
            {borderOptions.map(option => <ToggleGroupItem key={option.value} value={option.value} className="px-2.5">{option.label}</ToggleGroupItem>)}
          </ToggleGroup>
        </div>
      </div>
    </section>
  </>;
}
