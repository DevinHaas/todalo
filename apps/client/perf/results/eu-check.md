# Perf run: eu-check

2026-11-24T11:29:26.742Z · git 152dd40+wip · runs 1 · CPU ×1 · 404 tasks

## Scenarios (ms, input → first frame after the change; loads from navigation start)

| scenario | p50 | p95 | INP | TBT | extra |
|---|---|---|---|---|---|
| load:cold | 161 | 161 | – | 0.0 | fcp 0.0, lcp 0.0, ttfb 1.8, jsKB 478, apiCount 2.0, domNodes 3730 |
| load:warm | 69.4 | 69.4 | – | 0.0 | fcp 0.0, lcp 0.0, ttfb 2.9, jsKB 1.0, apiCount 0.0, domNodes 3727 |
| tab:inbox (first) | 42.0 | 42.0 | 16.0 | 0.0 |  |
| tab:today (first) | 37.1 | 37.1 | 16.0 | 0.0 |  |
| tab:upcoming (first) | 55.3 | 55.3 | 16.0 | 0.0 |  |
| tab:inbox | 42.5 | 42.5 | 16.0 | 0.0 |  |
| tab:today | 37.3 | 37.3 | 16.0 | 0.0 |  |
| tab:upcoming | 45.0 | 45.0 | 16.0 | 0.0 |  |
| sheet:open | 58.9 | 58.9 | 0.0 | 0.0 |  |
| sheet:type | 19.1 | 19.1 | 16.0 | 0.0 |  |
| edit:title | 28.8 | 28.8 | 16.0 | 0.0 |  |
| complete | 37.2 | 37.2 | 16.0 | 0.0 | server 220 |
| composer:open | 16.9 | 16.9 | 0.0 | 0.0 |  |
| composer:type40 | 49.6 | 49.6 | 24.0 | 0.0 | perKey 1.2 |
| composer:add | 33.8 | 33.8 | 16.0 | 0.0 |  |
| scroll:today | 16.8 | 16.8 | – | – | janky 0.0, max 17.9 |
| quickadd:open | 16.8 | 16.8 | 0.0 | 0.0 |  |
| quickadd:add | 34.6 | 34.6 | 16.0 | 0.0 | savedAt 41.2 |
| upcoming:cold | 158 | 158 | – | – | apiCount 6.0, domNodes 9626 |
| upcoming:warm | 93.7 | 93.7 | – | – | apiCount 0.0, domNodes 9623 |
| scroll:upcoming | 17.0 | 17.0 | – | – | janky 0.0, max 19.3 |
| sync:other-device | 56.1 | 56.1 | – | – |  |

Cold load API waterfall (start→end ms): /api/v1/today 11→37, /api/v1/account 75→111

## React renders per interaction (React Scan, scan build, worst pass)

| scenario | renders | unnecessary | top components |
|---|---|---|---|
| tab:inbox (first) | 4456 | 0 | anonymous 1177, LinkWithRef 413, Inbox 403, TaskRowWrapper 402, TaskRowBody 402, PendingAttachments 402 |
| tab:today (first) | 2385 | 0 | anonymous 522, LinkWithRef 260, Inbox 250, TaskRowWrapper 249, TaskRowBody 249, PendingAttachments 249 |
| tab:upcoming (first) | 4240 | 0 | anonymous 1158, LinkWithRef 360, Inbox 350, CalendarDays 350, TaskRowWrapper 349, TaskRowBody 349 |
| tab:inbox | 4456 | 0 | anonymous 1177, LinkWithRef 413, Inbox 403, TaskRowWrapper 402, TaskRowBody 402, PendingAttachments 402 |
| tab:today | 2385 | 0 | anonymous 522, LinkWithRef 260, Inbox 250, TaskRowWrapper 249, TaskRowBody 249, PendingAttachments 249 |
| tab:upcoming | 4240 | 0 | anonymous 1158, LinkWithRef 360, Inbox 350, CalendarDays 350, TaskRowWrapper 349, TaskRowBody 349 |
| sheet:open | 354 | 0 | anonymous 51, Property 24, Popover 18, Button 14, Plus 12, Bar 12 |
| sheet:type | 206 | 0 | anonymous 34, Property 18, Popover 12, Button 8, Plus 8, ChevronDown 6 |
| edit:title | 465 | 0 | anonymous 76, Property 27, Popover 19, Plus 17, Button 16, LinkWithRef 15 |
| complete | 156 | 0 | anonymous 24, LinkWithRef 11, NavLinkWithRef 7, Plus 6, ContextMenuTrigger 4, Button 4 |
| composer:open | 40 | 0 | anonymous 10, Popover 5, ContextMenuTrigger 3, MenuRoot 2, FloatingTree 2, Dropdown 2 |
| composer:type40 | 404 | 0 | anonymous 120, Composer 40, Dropdown 40, Popover 40, Inbox 40, ChevronDown 40 |
| composer:add | 228 | 0 | anonymous 50, LinkWithRef 16, Popover 13, NavLinkWithRef 7, Plus 6, Dropdown 6 |
| quickadd:open | 182 | 0 | anonymous 38, LinkWithRef 13, Popover 11, NavLinkWithRef 7, Plus 6, Button 4 |
| quickadd:add | 215 | 0 | anonymous 46, LinkWithRef 16, Popover 13, NavLinkWithRef 7, Plus 6, Dropdown 6 |

## API routes (direct to the API: DB queries per request, p50/p95 ms over 10 calls; body KB raw / gzip / brotli; served encoding)

| route | queries | p50 | p95 | KB | gzip | br | served |
|---|---|---|---|---|---|---|---|

## Bundle (prod build)

Initial JS 1584 KB (480 gz) · initial CSS 368 KB (53.2 gz) · all JS 2259 KB in 8 chunks

- bulk-views-CtK_fgiG.js 936KB (280 gz)
- index-CEfuv9gZ.js 647KB (199 gz)
- settings-dialog-DSO3VoDy.js 590KB (153 gz)
- index-DuETLK_o.css 368KB (53 gz)
- dist-BY9j4ReK.js 49KB (16 gz)
- dist-BoHMOFax.js 22KB (8 gz)
