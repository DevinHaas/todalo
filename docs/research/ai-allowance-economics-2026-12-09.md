# Hosted AI allowance: tiers and unit economics (2026-12-09)

## What exists today (code + prod)

- **Coach**: own keys only (OpenAI, Anthropic, OpenRouter, Ollama, ChatGPT sign-in). There is no hosted Coach model in `packages/server/src/coach.ts`.
- **Ramble**: speech to text plus task understanding run only on server keys (`ELEVENLABS_API_KEY`, `RAMBLE_LLM_*`/`GEMINI_API_KEY`). Prod `todalo-api` has neither key, so Ramble cannot run in prod.
- **Voice review**: the user's own ElevenLabs key, else the server's. Prod has no server key.
- The landing page (`apps/web/components/landing/pricing.tsx`) and the paywall already promise a "hosted AI allowance". Free even promises "a small monthly" one. No usage metering exists.

## Proposed tiers

| | Free | Pro | Lifetime |
|---|---|---|---|
| Hosted AI from todalo | none | monthly allowance | monthly allowance, smaller cap (see below) |
| Own AI keys / ChatGPT sign-in | yes, unlimited | yes, unlimited | yes, unlimited |
| Own ElevenLabs key (voice + dictation) | yes | yes | yes |
| Hosted voice | no | inside the allowance | inside the allowance |

**Gap to fix for Free:** Ramble's task understanding has no own-key path. On Free it would need to run on the user's Coach provider, or Free has no Ramble.

## Unit prices used (USD; from third-party pages, check against the official ones)

- ElevenLabs Eleven v4 Turbo TTS: $0.04 per 1k characters. Scribe v2 Realtime STT: $0.39 per hour. Sources disagree on Scribe; this is the higher figure.
- Gemini 3.5 Flash-Lite (Ramble): $0.30 in / $2.50 out per 1M tokens.
- Gemini 3.8 Flash (assumed hosted Coach model): $0.75 in / $3.75 out per 1M tokens.

## Cost per action

Token sizes are estimates, not measured.

| Action | Assumption | Cost |
|---|---|---|
| Ramble session | 2 min audio, about 6 phrases | $0.020 |
| Coach call | 6k in, 3k out including reasoning | $0.016 |
| Voice evening review | 1k chars TTS, 3 min STT, 2 Coach turns | $0.070 |

## Hosted cost per user per month (CHF, $1 = CHF 0.80)

| Profile | Rambles / Coach calls / voice reviews | Text only | Voice | Total |
|---|---|---|---|---|
| Light | 8 / 20 / 0 | 0.38 | 0 | **0.38** |
| Average | 20 / 60 / 8 | 1.08 | 0.45 | **1.53** |
| Heavy | 60 / 150 / 30 | 2.86 | 1.68 | **4.54** |
| Maxed | 90 / 300 / 30 | 5.23 | 1.68 | **6.91** |

## Net revenue

Net means after Swiss VAT 8.1%, App Store 15% (Small Business Program), and Stripe 2.9% + 0.30.

| Plan | App Store | Stripe (web) |
|---|---|---|
| Pro yearly (CHF 48) | 3.15 / mo | 3.57 / mo |
| Pro monthly (CHF 6) | 4.72 / mo | 5.09 / mo |
| Lifetime founders (CHF 75) | 58.97 once | 67.07 once |
| Lifetime full (CHF 149) | 117.16 once | 133.54 once |

## Margins (AI cost only; servers, Neon and R2 not included)

- **Average user:** yearly via App Store ~51%, monthly via Stripe ~70%.
- **Heavy user, uncapped:** yearly via App Store **−44%** (a loss), monthly via Stripe 11%.
- **Lifetime:** the founders' price covers an average user for **39 months** and a heavy user for **13 months**. Full price covers 77 and 26 months.

## Recommendation

1. **Cap the allowance in money, not per feature.** Charge each hosted call to a monthly budget of **CHF 1.50 for Pro**. That covers the average user, and the worst-case margin on the cheapest plan (yearly via App Store) stays at about 52%. Past the cap: "Use your own key, or wait until <date>."
2. **Lifetime: CHF 0.75 per month cap.** Even founders' App Store revenue then covers about 6.5 years of a user who hits the cap every month. Hosted voice ("we bring the ElevenLabs key") counts against the same cap.
3. **Free: zero hosted cost.** Replace "A small monthly hosted AI allowance" with "Bring your own AI: ChatGPT sign-in or your API keys".
4. Show the allowance to users as roughly "about 40 Rambles or 60 Coach answers a month", backed by a meter. Don't show it as a credit number.
5. Before any of this ships: meter hosted calls per user (a table with provider, units and cost), and set the prod keys.
6. EU VAT (about 20%) lowers net revenue by about 10% compared with Switzerland. Re-run this before EUR pricing goes live.

## Buying more usage (decided direction, 2026-12-09)

- **Founders:** it's acceptable if the founders' price only covers about one year of hosted cost. That is the early-buyer deal.
- **Past the cap: prepaid top-ups, not billing after the fact at API price.**
  - On iOS, in-app digital usage must be bought through Apple (consumable in-app purchases), and those can only be prepaid. Apple has no way to bill usage at the end of the month.
  - Selling at exact API price loses money: Apple keeps 15% (Small Business Program; 30% without it), and Stripe charges 2.9% + CHF 0.30 per payment. Selling at cost means the payment fees come out of our pocket.
  - Billing afterwards also means unpaid bills, chargebacks and surprise invoices, which a consumer app should avoid.
- **Example pack:** CHF 5 buys CHF 2.50 of hosted usage at our cost. Net after Swiss VAT and fees is CHF 3.93 via App Store and CHF 4.19 via Stripe, so a margin of about 36–40%. At these prices, CHF 2.50 ≈ about 40 voice reviews or about 190 Coach answers.
- **Top-up credits never expire.** The monthly allowance is spent first, then top-up credit. Own keys are always free and unlimited. Users who want API pricing bring their own key.
- **To build:**
  - a usage ledger per hosted call (also needed for the cap);
  - a credit balance;
  - App Store consumables, checked on the server through the App Store Server API, plus Stripe one-time payments on the web.

## Revision: pooled distribution, Lifetime ≥ Pro (2026-12-09)

The caps above priced every user as "average". In practice cost is heavy-tailed: most paid users use little hosted AI, and a cap only bites the tail. This revision models that. Charts: `ai-allowance-distribution-2026-12-09.html`.

**Model** (an assumption until metering exists):
- 30% of paid users use only their own keys.
- The rest follow a log-normal curve with a median of CHF 0.90 per month (σ = 1). That puts P90 at CHF 2.6 and P99 at CHF 8.
- Lifetime engagement decays: 30% + 70% × e^(−month/10).

| Monthly cap | Users who hit it | Expected cost per paid user | Pro yearly margin (App Store) |
|---|---|---|---|
| CHF 2 | 15% | CHF 0.73 | 77% |
| CHF 3 | 8% | CHF 0.84 | 73% |
| CHF 4 | 5% | CHF 0.90 | 71% |

**Lifetime with a CHF 3 cap: cost per buyer over 5 years, and months until the hosted cost uses up what we keep from the sale (App Store net)**

| Scenario | 5-year cost | Founders (CHF 59) used up after | Full (CHF 117) used up after |
|---|---|---|---|
| Typical user | CHF 21 | ~210 months | ~440 months |
| Lifetime buyers are power users (median 1.4, 85% use hosted) | CHF 48 | 77 months | 162 months |
| Stress: twice our usage guess | CHF 67 | 53 months | 111 months |

**Decision:**
- Lifetime gets the larger allowance: **Pro CHF 2, Lifetime CHF 3** per month of our cost.
- No price increase is needed. Even the stress case leaves founders well past the one year the user accepted.
- Pro's low-usage majority subsidizes the tail.
- Top-ups cover the 8–15% who hit the cap.
- Lifetime's terms must say the hosted allowance is fair use and can change if provider prices change. Without that, "lifetime" is an uncapped promise.
- Re-fit the model on 4–8 weeks of metered usage before Lifetime leaves founders' pricing.

## Price against the competitor (2026-12-09)

The competitor charges 14 per month or 54 per year. The user wants todalo clearly cheaper and accepts a lower margin. Below: the margin per month from yearly plans, after App Store fees and Swiss VAT, with the CHF 2 Pro cap. Server, Neon and R2 costs are not included.

| Yearly price | Per month | Cheaper than 54 | Typical | Power users | Stress |
|---|---|---|---|---|---|
| CHF 24 | 2.00 | 56% | 54% | 29% | 16% |
| **CHF 30** | **2.50** | **44%** | **63%** | **43%** | **33%** |
| CHF 36 | 3.00 | 33% | 69% | 53% | 44% |
| CHF 48 (today) | 4.00 | 11% | 77% | 64% | 58% |

| Monthly price | Cheaper than 14 | Typical | Stress |
|---|---|---|---|
| CHF 4 | 71% | 77% | 58% |
| **CHF 5** | **64%** | **81%** | **66%** |
| CHF 6 (today) | 57% | 85% | 72% |

**Recommendation:**
- **Pro:** CHF 30 a year (shown as "save 50%" against monthly) and CHF 5 a month.
- **Lifetime:** CHF 99, founders' CHF 49. That is about 3.3 years of yearly Pro. Founders still covers power users for about 4 years with the CHF 3 cap.
- Keep the Pro CHF 2 / Lifetime CHF 3 allowances.
- Don't go to CHF 24 a year: in the stress case only 16% is left before server costs.

## Competitor prices (USD, checked 2026-12-09 via third-party roundups, not vendor pages)

| App | Kind | Monthly | Yearly | Lifetime |
|---|---|---|---|---|
| Akiflow | daily planner + inbox | 34 | 228 | — |
| Motion | AI auto-scheduler | 29 | 228 | — |
| Sunsama | daily planner + reviews | 22 | 204 (sources also say 20/mo yearly) | — |
| Reclaim Starter | AI calendar scheduler | 12 | 120 | — (free tier) |
| Todoist Pro | to-do | — | 60 | — (free tier) |
| Tiimo | ADHD visual planner | 14 | 54 | — |
| Lifestack | AI day planner | 7 | 50 | 120 |
| TickTick Premium | to-do + calendar | — | 49.99 (some say 35.99) | — (free tier) |
| Llama Life | ADHD timeboxing | 6 | 39 | — |
| Structured Pro | time-blocking day planner | — | 29.99 | 99.99 |
| **todalo Pro** | planner + AI coach + voice | **5** | **30** | **179 (founders' 89)** |

**Takeaways:**
- On yearly, todalo ties Structured as the cheapest. On monthly, it's the cheapest of all.
- The daily planners closest to todalo (Sunsama, Akiflow, Motion) cost 7–8× more per year.
- Lifetime in USD (179) is the most expensive lifetime here, at 6× the yearly price. Structured charges 99.99 at 3.3× and Lifestack 120 at 2.4×. In CHF, Lifetime is 149 at 5×.
