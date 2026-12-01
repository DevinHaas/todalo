# Theming: customize almost everything (spec, 2026-11-22)

Goal: users can make todalo look like a "riced" desktop (references: wallpaper behind
translucent panels with thin borders, monospace fonts, earthy or base16 palettes) and
advanced users can upload their own CSS. Built in waves by separate agents; each owns
the files named in its ticket. Do not commit.

## Decisions (made with the user)
- No real see-through window yet: the Mac app ships on the App Store and Tauri's
  transparent webview needs `macOSPrivateApi` (App Store ineligible). Real transparency
  comes later in a direct-download Mac build. Now: an **in-app wallpaper** behind
  **translucent, blurred panels** on web, Mac and iPhone.
- Custom CSS is an **advanced** feature: tucked under an "Advanced" part of Appearance,
  flagged as advanced in the docs.
- Keep the compact Appearance layout that was just redesigned
  (apps/client/src/personalization-screens.tsx); new controls must fit that style.

## Current system (read before changing)
- Types/zod: packages/server/src/personalization-dto.ts (`DesignDto`, `defaultDesign`,
  `designInput`, `PersonalizationDto { version: 1, design, sidebar }`).
- Stored as jsonb `user_personalization.document`; GET/PUT /api/v1/settings/personalization;
  native uses the existing Rust commands `personalization` / `update_personalization`
  (no Rust change is needed if the document just gains fields).
- Applied by `designProperties()` / `applyDesign()` in apps/client/src/personalization.ts
  (inline CSS vars on <html>, `data-design`, cached in localStorage `todalo-design`), and
  before first paint by apps/client/public/theme.js.
- Design code: `todalo-design:` + base64 JSON of DesignDto.
- Tokens: apps/client/src/ui/theme.css (`@theme static`, dark block `:root.dark`), legacy
  apps/client/src/styles.css in `@layer legacy`; layer order
  `legacy, theme, base, components, utilities` (apps/client/src/ui/styles.css).
- Tauri CSP: `font-src 'self'`, `img-src 'self' data: blob:` → fonts must be self-hosted
  (@fontsource), images must be data/blob URLs.

## Wave 1, ticket A1: theme engine + Appearance controls
New `DesignDto` fields (zod-validated, defaults keep today's look exactly):
- `font`: id from a small curated, open-licensed, self-hosted set (≈5–6: system sans,
  Geist (already installed, unused), one serif, at least two monospace for the terminal
  look). Only the chosen font's files may load.
- `corners`: "sharp" | "soft" | "round" (maps the radius tokens).
- `borders`: "none" | "subtle" | "strong", plus `borderColor`: hex | null (null = theme).
- `glass`: 0–100. 0 = opaque panels as today; higher = translucent panels with
  `backdrop-filter` blur so the wallpaper/colour wash shows through.
Document-level (NOT in DesignDto, so design codes stay short): `wallpaper`: data URL |
null. The client downsizes uploads (max ~2560px, JPEG/WebP, keep the string under ~1 MB);
zod caps the length. Shown behind the whole app (with a dim/scrim for legibility).
`// ponytail:` note: move to object storage if documents grow.
Also: first-paint support in theme.js for the new vars, design code includes the new
DesignDto fields (old codes still import), 1–2 new presets that use the new fields (e.g. a
terminal-style one: mono font, sharp corners, strong borders, glass), light + dark, narrow
width, accessible controls, tests.

## Wave 1, ticket A2a: stable theming hooks + reference + prompt
- Add `data-region="…"` to the major regions (app shell, sidebar, sidebar nav, toolbar,
  main content, task list, task row, task sheet, dialogs, settings, calendar, composer /
  quick add, coach panel, ritual panel, command palette — whatever exists). Names are a
  public API from now on: short, kebab-case, documented.
- New apps/client/src/theme-reference.ts exporting:
  - `themeVariables`: `{ name, group, description }[]` — the CSS custom properties users
    should override (colour, text, radius, font, spacing, shadow, design vars).
  - `themeRegions`: `{ region, description }[]`.
  - `customCssPrompt(): string` — a prompt a user pastes into any AI assistant, then adds
    their wish + references. It explains: output one plain CSS file; prefer overriding
    variables on `:root` and `:root.dark`; use `[data-region=…]` hooks for structure;
    no `@import`, no remote `url()` (data: URLs only), keep contrast/readability, both
    light and dark; lists every variable and region from the two arrays.
  - A test that every listed variable exists in theme.css (or the design vars) and every
    region is used somewhere in apps/client/src.

## Wave 2, ticket A2b: custom CSS (advanced)
- Document-level `customCss: { css: string, enabled: boolean } | null`, max 64 KB.
- Pure sanitizer (tested): drop `@import`, drop `@font-face` with non-data sources, replace
  any `url()` that is not a `data:` URL, strip `</style`. Users' CSS only affects
  themselves, but it must never make network requests (exfiltration via selectors).
- Applied as one unlayered `<style id="todalo-custom-css">` at the end of <head> (beats the
  layered app CSS); cached for first paint like the design.
- Escape hatches: `?safe` in the URL skips it for that load; a keyboard command toggles it
  (check packages/ramble/src/keyboard.ts for clashes); a clear "Turn off" in settings.
- UI in Appearance › Advanced: upload a .css file, small editor/paste area, enable switch,
  "Copy prompt" (uses `customCssPrompt()`), remove, link to the docs article. Marked
  "Advanced".

## Wave 3, ticket A3: docs (apps/docs, Fumadocs, see WRITING.md)
- Update content/apps-account/change-your-theme-and-sounds.mdx (it wrongly says the design
  stays on the device; it now syncs) to cover the new Appearance controls.
- New article on custom CSS, flagged advanced (extend the frontmatter badge schema with
  "advanced" if needed): what it is, upload, safe mode, the copy-prompt workflow,
  variables + regions reference (from theme-reference.ts), what is blocked and why.
