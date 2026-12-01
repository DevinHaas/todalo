# Onboarding best practices for Todalo (macOS + iOS to-do app)

Research date: 2026-11-24. Most completion and conversion numbers come from onboarding-tool vendors and are directional. Apple HIG pages were read via search excerpts only.

## 1. Evidence-backed principles

- **Time to value.** Every step between signup and the aha moment (the first realization of core value) is a drop-off risk. Cut fields, modals, and tutorials that don't lead there. https://www.appcues.com/blog/aha-moment-examples
- **Progressive, not upfront.** Guide users through the minimum path to value; avoid comprehensive feature tours. Same source.
- **Interactive beats passive.** Click-triggered tours finish at 67% vs 31% for delay-triggered ones (Chameleon, 61% average). Self-triggered tours finish 123% more often (Supademo). Userpilot recommends A/B testing. https://www.chameleon.io/blog/mastering-product-tours , https://supademo.com/blog/customer-success/create-interactive-onboarding-demos , https://userpilot.com/blog/interactive-walkthrough-vs-product-tour
- **Progress indicators** lift tour completion 12% (Chameleon, vendor data).
- **Personalization that changes the product works.** Headspace's quiz builds a concrete plan (when and how to meditate): app opens +7.5%, open days +4%. https://irrationallabs.com/case-studies/headspace-doubled-course-starts/ Appcues says a three-question survey routing users to different paths can cut time to value.
- **Commitment.** Duolingo asks for a specific learning-goal pre-commitment before the first lesson (behavioral framing, not a measured result). https://www.choicehacking.com/2023/05/25/how-duolingo-used-psychology-to-make-learning-addictive/
- **Checklists.** Widely recommended with the Zeigarnik framing, but I found no sourced completion data and did not verify endowed-progress (pre-checked item) effects. https://productfruits.com/blog/how-to-improve-user-activation

## 2. Permission priming (microphone)

- **Apple HIG, Privacy:** "Ideally, wait to request permission until people actually use an app feature that requires access." Vague purpose strings ("Microphone access is needed for a better experience") and imperatives ("Turn on microphone access") are flagged as bad. Don't offer incentives for granting. https://developer.apple.com/design/human-interface-guidelines/privacy
- **Apple HIG, Onboarding:** Asking during onboarding lets you explain "why your app ... needs their permission and the benefits of granting it"; otherwise request "when people first access the specific function." https://developer.apple.com/design/human-interface-guidelines/onboarding
- **Requirements:** iOS needs `NSMicrophoneUsageDescription`; macOS needs `com.apple.security.device.audio-input`. https://developer.apple.com/documentation/avfoundation/requesting-authorization-to-capture-and-save-media . Todalo has the Info.plist key on both targets and the macOS entitlement in `apps/client/src-tauri/Entitlements.plist`.
- **After denial:** iOS lists an app under Microphone only after it has asked once, so only send users to Settings after a real denial. Use `UIApplication.openSettingsURLString` behind a `canOpenURL` check; forum reports conflict on TestFlight and iOS 18 builds. https://discussions.apple.com/thread/254861211 , https://developer.apple.com/forums/thread/721854
- **macOS deep link:** `x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone` is common; `com.apple.settings.PrivacySecurity.extension?Privacy_Microphone` may be the newer form. Unverified against current docs; test both on target macOS.

## 3. Examples

- **Todoist:** Onboarding template and sample natural-language task entries. https://todoist.com/help/articles/205378051-Quick-Guide
- **Things 3:** Opens to a tutorial project on first launch, reopenable later. https://culturedcode.com/things/support/articles/2803553
- **Headspace:** Survey-driven personalized plan; aha at the end of onboarding. https://www.appcues.com/blog/aha-moment-examples
- **Canva:** First value before signup. Same source.
- **Tiimo:** Personalization quiz then a hard paywall; one secondhand review calls prefilled suggestions generic and rating prompts intrusive. https://neurolaunch.com/tiimo-review/
- **Not verified:** Duolingo, Opal, Structured, Sunsama, Linear, Amie, Notion. Searches did not surface primary onboarding breakdowns.

## 4. Reward and delight

- Apple: reusing one haptic pattern for different outcomes confuses users; pair haptics with visual cues. https://developer.apple.com/design/human-interface-guidelines/playing-haptics.md (search excerpt)
- Celebrations should be brief and lead into the next action (one review). No study I found measures confetti's effect on completion.
- Haptic benefits in secondhand summaries of academic work: unverified. Live previews and plan reveals have no rigorous evidence; Headspace is the closest case.

## 5. Anti-patterns

- Feature tours before the aha moment; permission prompts before value (Appcues; HIG).
- Vague or imperative purpose strings (HIG).
- Generic prefilled content and repeated rating prompts (Tiimo review, secondhand).
- Dead-end "You're done!" screens (https://emergen.io/blog/ux-best-practices-for-onboarding-flows-designing-seamless-first-time-experiences-in-2025).
- Hard paywalls before value (Tiimo, secondhand).

## Recommendations for Todalo

1. Define the aha as "first task completed in Today" and track 7-day activation, not tour completion. (Appcues)
2. Seed a real "Getting started" project with 3–4 starter tasks that teach Inbox, Today, dates, and projects by doing. (Todoist; Things)
3. Keep pre-task onboarding to about three skippable, interactive steps. The count is my judgment, not sourced. (Appcues, remove friction)
4. Make the tour interactive: the user taps the real UI, not a passive walkthrough. (Chameleon; Supademo)
5. Show a progress indicator on the starter checklist. (Chameleon, +12%, vendor)
6. Ask two or three questions that change the first Today view and suggest a morning-ritual time. (Headspace; Appcues; Irrational Labs)
7. A/B test a pre-checked first checklist item (endowed progress). Unverified here. (Product Fruits)
8. Request the microphone the first time the user taps Ramble, after an in-context primer that names the purpose. Confirm the audio-handling claim before shipping the copy. (Apple HIG Privacy)
9. Never request microphone access on launch, and never reward granting it. (Apple HIG Privacy)
10. On denial, explain and offer a button to Settings: `openSettingsURLString` on iOS; on macOS, the `x-apple.systempreferences` URL, testing both pane IDs. Verify on TestFlight. (Apple forums)
11. Pair haptics with visuals and use distinct patterns for success and error. Keep celebrations short and non-blocking. (Apple haptics guidance)
12. Don't put a paywall before the first value moment. (Tiimo critique, secondhand)
13. A/B test each onboarding element; judge by activation and day-7 retention. (Appcues; Chameleon/Userpilot)

## Caveats

- Apple HIG evidence is from search excerpts; re-read the full pages before finalizing copy.
- Vendor benchmarks define "completion" differently; treat them as directional.
- Not covered: Structured, Sunsama, Linear, Amie, Notion, Opal flow details, Duolingo primary sources.
