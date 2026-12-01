# Talk with Sprout: voice in the Evening review and in planning

Status: proposal, 2026-12-01. Branch `feat/voice-review`.

## The idea in one line

One way of talking to Sprout, used everywhere: a **conversation stage** (Sprout big, what it
asks, what you said, a voice bar at the bottom). The Evening review already is a stage; planning
gets one when you choose "Talk it through". Typing stays as the default and as the fallback.

## What is shared and what differs

| | Evening review | Planning |
|---|---|---|
| Sprout asks | each step's question (fixed) + follow-ups from the Coach | the Coach's question + its 2-4 options |
| You answer | free speech → notes (Better/Stop), taps for sliders | free speech → matched to an option or "Something else" |
| Sprout's brain | `POST /coach/review-turn` (new) | `POST /coach/planning` (existing, unchanged) |
| Tone | adapts to the Feel rating and the words | encouraging, focused; adapts to the words |
| Ends with | "Done for today" + spoken goodnight | the draft read aloud (summary), accept by tap |

The two flows keep their own Coach endpoints, since each returns different structured data
(notes, or a question or a draft). Voice is a layer on top, not a third backend.

## Technical shape

### 1. One client conversation layer (`talk.ts`, replaces the review's ad-hoc wiring)

A small state machine both screens use:

```
idle → speaking → listening → thinking → speaking → … → idle
```

- `say(line)`: speaks through `/voice/speak` (Eleven v4 Turbo, audio tags), caption shows
  the line without tags. One voice at a time; a new line or the mic cuts it off (barge-in by tap).
- `listen()`: Ramble's capture (Scribe realtime, server key or later the user's key), with a
  live caption of what is heard.
- **End of turn**: today you tap stop. Next: stop by itself after ~1.2 s of silence once
  something was said (Scribe already commits phrases on silence; add a client silence timer
  and keep "tap to stop" as the override). Tuning knob, not hard-coded.
- `ask(line)`: `say` then `listen`, the hands-free loop. A setting chooses **hands-free**
  (mic opens after Sprout speaks) or **push to talk** (you tap the mic). Default: hands-free
  on the stage, push to talk everywhere else.
- Cut-offs: changing step or closing stops audio and drops late Coach answers (already done
  in the review via the step ref; moves into the layer).

### 2. Planning by voice (no server change needed for v1)

- Sprout reads the question and its options as one sentence:
  "When can you train? Mornings, evenings, or weekends?" (composed on the client).
- Your spoken answer is sent as the `answer` **verbatim**; the Coach already accepts free text
  ("Something else…"). The screen highlights the option it seems to match (simple word
  match), for feedback only; the Coach decides.
- "Draft it now" / "that's enough" → `finish: true` (a tiny phrase check, plus the button).
- The draft: Sprout reads `summary` aloud (2-3 sentences, already written for people).
  Accepting stays a **tap**: a plan writes tasks, so no voice "yes" in v1.

### 3. Review by voice (built on this branch)

Already works: Sprout reads every step, Better/Stop go through the Coach with follow-ups and
mood-adapted audio tags, notes update from what you say.
Missing: sliders by voice ("pretty good" → Feel 4) and energy ratings by voice. Later: one
Coach call that maps speech to a slider value; until then, tap.

### 4. Server

- `/voice/speak`, `/voice/voices`, `/voice/settings` are generic already (any flow can speak).
- Add `source: "review" | "planning"` to `/voice/speak` only for usage numbers (cost per flow).
- Cost guard before launch: per-user daily character cap on todalo's key (users with their
  own key are uncapped).
- Coach on todalo's account (no own AI key): a server fallback provider (Haiku 5.5 for
  review turns), same cap idea. Not built.

### 5. Later, if the loop feels too "walkie-talkie"

ElevenLabs Agents (WebRTC, real turn-taking, interrupt by talking, emotion from the voice
itself) with our Coach as a "custom LLM". Real-time feel, but per-minute pricing
(~$0.08/min connected audio) and a second place where the conversation logic lives. Only
worth it after the DIY loop proves people want to talk.

## Layout

Drawn with the app's own pieces in a dev-only lab: `apps/client/talk.html`
(`src/talk-lab.tsx`, `src/talk-lab.css`; `?screen=review|planning|draft|states`,
`&theme=dark`). It uses evening-review.css, the real Sprout drop and its states
(listen / think / speak), Sanela headings and the review's say bar. Screenshots in `shots/`.

- **One stage for both flows**: the Evening review's full-window layout (Sprout left on
  Mac and web, small top-left on the phone; the step on the right). Planning's
  "Talk it through" opens the same stage; typing keeps today's planning dialog.
- **Voice bar** = the review's say bar: type instead · mic · live caption · Next. The mic
  shows the conversation's state: ready (brand tint), Sprout speaking (stop, waveform,
  "tap to interrupt"), listening (pulsing brand), thinking (dots). Sprout's face matches.
- **What Sprout says** sits in a bubble marked "Sprout" under the question; what you said
  shows as the review's transcript card ("You said: …").
- **Planning options** are large chips; the one your words match inverts (like Kept it /
  Slipped). "Draft now" replaces Skip in the top bar.
- **The draft** uses the review's list rows with ticks and times; Sprout reads the summary;
  the brand button says what accepting does ("Add 3 to my week").
- **Accessibility**: every spoken line is also on screen; every voice action has a button;
  nothing depends on hearing.

### Normal planning (the dialog of today), with voice where it fits

Lab screens `dialog-ramble`, `dialog-question`, `dialog-draft` (shots `dialog-*.png`):

- **Header**: one new control, a speaker toggle "Sprout reads aloud" next to the title
  (remembered, shared with the review's toggle).
- **First step**: unchanged (goal, ramble, Speak). Below it a small card
  "Rather talk it through?" with a brand **Talk it through** button that opens the stage.
- **Questions**: with reading aloud on, Sprout reads each question and its options; the
  compact voice row (same mic states as the stage) listens. The spoken answer picks the
  closest option, or "Something else…" with the words; the words always go to the Coach.
  Typing and tapping work exactly as today.
- **Draft**: Sprout reads the summary (the compact row shows "Reading the plan to you ·
  tap to stop"); deciding stays the existing draft panel (Accept all / per item).
- Found while drawing it: a long one-line caption inside the dialog's grid makes it wider
  than a phone screen unless the dialog body has `min-w-0` (fixed in the lab; the real
  build needs the same).

## Open decisions

1. Hands-free by default on the stage, or push to talk? (Proposal: hands-free.)
2. Planning voice: full-window stage (proposal) or a voice bar inside the existing dialog?
3. Accept a plan by voice ("sounds good") or keep it a tap? (Proposal: tap in v1.)
4. Who pays for the Coach when users have no AI key: todalo (Haiku, capped) or require a key?

## Build order

1. `talk.ts` + `VoiceBar` component, review moved onto it (no behaviour change). ~0.5 day
2. Auto end-of-turn on silence. ~0.5 day
3. Planning stage: read question + options, spoken answers, draft summary aloud. ~1 day
4. Per-user cap + usage logging on `/voice/speak`. ~0.5 day
5. Optional: Coach fallback provider (Haiku) for users without an AI key. ~0.5 day
