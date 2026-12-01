# Onboarding reference teardown (Linear, screen recording 2026-11-27, 70s)

## Flow
0. Intro: logo sphere flies in from right with heavy motion blur, decelerates to center, scales down, sheen sweeps across, holds ~1s, fades. (~2.5s total)
1. Set up your profile: avatar + name, title (placeholder "Software engineer"). Skip / Continue.
2. Invite teammates: comma-separated emails textarea, "Copy invite link". Skip / Send invitations.
3. Connect GitHub: 3 benefit rows (title + one-line sub), divider lines. Skip / Authenticate with GitHub.
   - Returning from OAuth without finishing shows toast bottom-right: "Didn't finish on GitHub? Try again, or skip and connect later in Settings".
4. Connect Slack: same pattern as 3.
5. Subscribe to updates: toggles (changelog, onboarding emails), follow on X. Finish -> "Finishing..." (dimmed, disabled).
6. Handoff: form fades out, app shell fades in; seeded starter issues (Get familiar / Set up teams / Connect tools / Import data) stagger in top to bottom.

## Visual system
- Dark only, near-black bg (#0f0f10-ish), Inter, ~13px body, 20px title, muted grey subtitles.
- Form column ~280px wide, left third, top-aligned at ~30% height. Lots of empty space.
- Right ~65%: low-opacity (~10-20%) illustrative scene per step built from real product UI fragments
  (inbox list, code diff with green/red line highlights + "Merge" button, Slack thread, changelog cards).
  Scenes are in 3D perspective (rotateX/Y tilt), edges vignette into bg, slow continuous drift/pan.
- Progress: 5 dots bottom-center, active dot is an elongated pill.
- Buttons: ghost "Skip" + filled pill primary. Inputs: dark filled, 1px border, accent focus ring.

## Motion
- Step change: outgoing form opacity->0 with slight blur, incoming fades up; scene crossfades (~400-600ms, ease-out).
- Scenes never fully stop: slow parallax drift, gives "alive" feel without distracting.
- Primary button loading: label swaps to "...ing", opacity drops.
- Finish: cross-fade into app + staggered list item reveal (~60ms stagger).
