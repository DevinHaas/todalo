# Onboarding redesign spec (agreed 2026-11-27)

Reference: `reference-teardown.md` (Linear onboarding recording). We copy the *feel*
(motion, pacing, living scene), not the two-column layout or Linear's assets.

## Scope
- One flow for web + desktop (Tauri) + iOS: `apps/client/src/onboarding-screen.tsx`, `onboarding.ts`.
- Follows system theme (light/dark).
- Animation: add `gsap` + `@gsap/react` (`useGSAP`). DrawSVG for the logo intro.
- Iterate first in a standalone prototype page `apps/client/onboarding.html` (like `footer.html`),
  with toggles for scene/timing, then wire into the real flow.

## Layout: form over a scene
- Full-bleed backdrop: the landing footer WebGL2 shader (`apps/web/components/landing/footer-shader.ts`),
  default variant **Mist**, inverted per theme. Shifts slowly between steps (~1.2s).
  Static frame fallback when WebGL is missing or `prefers-reduced-motion`.
- Centered form column floating on the backdrop.
- Per-step mini-scene around the form: monochrome real Todalo UI fragments, Todalo red only on
  active/checked details.
- Headlines: Sanela (landing display font). Body: app font.
- Progress: dots bottom-center, active dot stretches to a pill.

## Steps
| # | Step | Input | Mini-scene |
|---|---|---|---|
| 0 | Intro | - | Logo draws in (DrawSVG), holds, shrinks into place above Welcome title while backdrop fades up. ~1.4s, click skips, reduced motion = fade |
| 1 | Welcome | - | Halftone bonsai **seedling** illustration, first name types itself |
| 2 | Goals ("What brings you to todalo?") | multi-select | Matching task rows appear and tick off |
| 3 | Source ("How did you hear about us?") | single-select, auto-advance | Faint cards drift (friend message, search result, post); picked one comes forward |
| 4 | Import ("Coming from another app?") | chips: Todoist, Things, TickTick, Apple Reminders, Notion, Google Tasks, Other, Starting fresh | App logo, tasks stream into a todalo list |
| 5 | Appearance | theme picker | Mini app window updates live |
| 6 | Rituals | morning/evening/weekly + times | Ritual cards on a sun-to-moon arc, times follow input |
| 7 | Ready | - | Halftone **full bonsai** illustration; Getting started card flies into place |
| - | Widget | iOS only, after Ready | (unchanged) |

Dropped: the separate "previous app" step (merged into Import) and the microphone step
(ask permission just-in-time on first voice capture).

### Import step detail
- Todoist: existing inline import.
- Any other app: inline (not dialog) FeatureSpace `requestForm` from `featurespace` (already a
  client dep), board `todalo`, group `integration`, that app preselected, `user` = signed-in user,
  email + name hidden, optional "What would you use it for?", submit "Request <app>",
  success "Thanks, we'll let you know", then advance. Same board/keys as
  `apps/web/components/landing/integration-request.tsx`.
- Starting fresh: advance.

## Motion
- Step change: form blur-fade (out ~250ms, in ~400ms, ease-out); mini-scene elements stagger
  out/in; backdrop drifts ~1.2s. Back/forward mirrored.
- Scenes never fully still: slow drift.
- Primary button loading: "...ing" label, dimmed.
- Finish: flow fades out, app fades in, Getting started card animates in.

## Assets
- Bonsai seedling + grown tree: generated as halftone images, then sliced into horizontal rounded
  strokes in the logo's style (user call, 2026-11-27: "same slices as the logo").
  Data in `apps/client/src/onboarding-art.ts`; slicer `apps/client/scripts/slice-art.py`.
  Both draw in bottom-up with DrawSVG, like the logo intro.

## Prototype (built 2026-11-27)
- Lab: `apps/client/onboarding.html` -> `src/onboarding-lab.tsx` (mocked state, panel: backdrop
  variant/intensity/speed, motion speed, theme, replay).
- Shared stage: `src/onboarding-stage.tsx` + `.css` (Backdrop, Intro, LineArtSvg, Scene, StepDots,
  useStepMotion). The real flow will reuse these.
- Shader: `footer-shader.ts` gained an optional `invert` param for dark themes.
- Intro lands the logo in the top-left brand mark (not above the Welcome title, which shows the seedling).

## Round 2 feedback (2026-11-27), done in the lab
- Column centred vertically; dots float at the bottom.
- Dark mist has its own, lower intensity (`darkIntensity`, default 0.18).
- Scene cards: tilt carries its own `perspective()`, so fading/blurring parents no longer snap the 3D.
- Import step: no scene around the form.
- Make it yours: the real Settings › Appearance controls (extracted to `src/appearance-controls.tsx`,
  shared with Settings) with a live slice of the app below (sidebar, Today, calendar) drawn from theme tokens.
- Rituals arc: markers placed on the arc by time of day (06:00 left … 22:00 right).
- Line art grows like a tree (`growthPlan`): pot, then the trunk climbs, slices grow out from the trunk.
- Ready button: "Get started". Stage red follows the accent (`--color-brand`).
