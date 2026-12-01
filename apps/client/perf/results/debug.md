# Perf run: debug

2026-11-24T05:54:57.918Z · git 152dd40+wip · runs 1 · CPU ×1 · 404 tasks

## Scenarios (ms, input → first frame after the change; loads from navigation start)

| scenario | p50 | p95 | INP | TBT | extra |
|---|---|---|---|---|---|
| load:cold | 2882 | 2882 | – | 74.0 | fcp 152, lcp 200, ttfb 4.3, jsKB 803, apiCount 14.0, domNodes 3744 |
| load:warm | 2840 | 2840 | – | 15.0 | fcp 220, lcp 220, ttfb 128, jsKB 1.0, apiCount 16.0, domNodes 3744 |
| tab:inbox (first) | 266 | 266 | 32.0 | 131 |  |
| tab:today (first) | 71.4 | 71.4 | 0.0 | 0.0 |  |
| tab:upcoming (first) | 449 | 449 | 32.0 | 165 |  |
| tab:inbox | 156 | 156 | 32.0 | 35.0 |  |
| tab:today | 85.4 | 85.4 | 32.0 | 0.0 |  |
| tab:upcoming | 380 | 380 | 32.0 | 200 |  |
| sheet:open | 108 | 108 | 0.0 | 26.0 |  |
| sheet:type | 38.7 | 38.7 | 24.0 | 0.0 |  |
| edit:title | 84.9 | 84.9 | 40.0 | 0.0 |  |
| complete | 116 | 116 | 40.0 | 0.0 | server 1373 |
| composer:open | 20.3 | 20.3 | 0.0 | 0.0 |  |
| composer:type40 | 61.5 | 61.5 | 32.0 | 0.0 | perKey 1.5 |
| composer:add | 95.5 | 95.5 | 32.0 | 0.0 |  |
| scroll:today | 16.9 | 16.9 | – | – | janky 2.0, max 54.3 |
| quickadd:open | 124 | 124 | 0.0 | 67.0 |  |
| quickadd:add | 175 | 175 | 40.0 | 28.0 | savedAt 2463 |
| upcoming:cold | 2941 | 2941 | – | – | apiCount 16.0, domNodes 11577 |
| upcoming:warm | 2969 | 2969 | – | – | apiCount 16.0, domNodes 11577 |
| scroll:upcoming | 31.2 | 31.2 | – | – | janky 7.0, max 70.6 |
| sync:other-device | 2854 | 2854 | – | – |  |

Cold load API waterfall (start→end ms): /api/v1/account 153→962, /api/v1/settings/keyboard 1006→1620, /api/v1/rituals 1007→1614, /api/v1/goals 1007→1606, /api/v1/metadata 1008→1615, /api/v1/projects 1008→2004, /api/v1/coach 1008→1817, /api/v1/today 1008→2807, /api/v1/calendar/events 1009→2218, /api/v1/settings/personalization 1011→2218, /api/v1/imports/todoist 1019→2619, /api/v1/settings 1019→2419, /api/v1/seasons/current 1624→2813, /api/v1/seasons/past 1624→2810

## React renders per interaction (React Scan, scan build, worst pass)

| scenario | renders | unnecessary | top components |
|---|---|---|---|
| tab:inbox (first) | 0 | 0 |  |
| tab:today (first) | 0 | 0 |  |
| tab:upcoming (first) | 0 | 0 |  |
| tab:inbox | 0 | 0 |  |
| tab:today | 0 | 0 |  |
| tab:upcoming | 0 | 0 |  |
| sheet:open | 0 | 0 |  |
| sheet:type | 0 | 0 |  |
| edit:title | 0 | 0 |  |
| complete | 0 | 0 |  |
| composer:open | 0 | 0 |  |
| composer:type40 | 0 | 0 |  |
| composer:add | 0 | 0 |  |
| quickadd:open | 0 | 0 |  |
| quickadd:add | 0 | 0 |  |

## API routes (direct to the API, p50/p95 ms over 10 calls; body KB raw / gzip / brotli; served encoding)

| route | p50 | p95 | KB | gzip | br | served |
|---|---|---|---|---|---|---|
| /api/v1/account | 788 | 791 | 0.2 | 0.2 | 0.2 | none |
| /api/v1/calendar/events | 597 | 601 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/coach | 791 | 793 | 0.2 | 0.2 | 0.1 | none |
| /api/v1/coach/chat | 592 | 595 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/coach/drafts?timeZone=Europe%2FZurich | 593 | 595 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/goal-links | 593 | 595 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/goals | 592 | 596 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/imports/todoist?timeZone=Europe%2FZurich | 592 | 594 | 0.0 | 0.1 | 0.0 | none |
| /api/v1/metadata | 593 | 597 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/projects | 599 | 601 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/rituals?timeZone=Europe%2FZurich | 603 | 605 | 0.5 | 0.2 | 0.2 | none |
| /api/v1/seasons/current?timeZone=Europe%2FZurich | 597 | 600 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/seasons/past | 597 | 602 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/settings | 595 | 597 | 0.1 | 0.1 | 0.1 | none |
| /api/v1/settings/keyboard | 594 | 597 | 0.1 | 0.1 | 0.1 | none |
| /api/v1/settings/personalization | 595 | 595 | 0.0 | 0.0 | 0.0 | none |
| /api/v1/sync | 593 | 596 | 0.2 | 0.1 | 0.1 | none |
| /api/v1/today | 990 | 1187 | 167 | 14.7 | 11.0 | none |

## Bundle (prod build)

Initial JS 2716 KB (811 gz) · initial CSS 367 KB (53.6 gz) · all JS 2737 KB in 2 chunks

- index-3vB64m30.js 2716KB (811 gz)
- index-CWuIw0g-.css 367KB (54 gz)
- dist-BoHMOFax.js 22KB (8 gz)
