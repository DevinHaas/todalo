# 0009: TanStack DB on our own sync delta, online-only writes first

Status: Accepted, 21 December 2026. Gated on the spike below.

Tasks, projects and labels move from TanStack Query caches into a TanStack DB
store on the client, so screens read locally and render without loading states.
The store is fed by what the server already has: the `sync_changes` triggers,
the `GET /api/v1/sync?since=` delta and the SSE stream (`syncTransport`,
including the Tauri `invoke` path). We did not adopt Electric or Zero: both
replace a server half we already own, and both add a service to run beside
Neon. The local copy lives in IndexedDB rather than SQLite, because
`persistedCollectionOptions` targets OPFS SQLite, which is the weakest fit for
WKWebView on iOS; IndexedDB works on all three Tauri targets.

Phase 1 writes are online-only and go through the existing REST endpoints and
Tauri commands, so old App Store builds keep working and no push endpoint is
needed. An offline outbox (`@tanstack/offline-transactions`) is phase 2.

## Consequences

- Each device keeps the recent window (open tasks plus 30 days completed).
  Saved filters and label views are evaluated on the device; older history
  comes from the server via `?completedBefore=` and stays in a plain query
  cache.
- Search, Quick Find and `/completed` stay server queries.
- The server wins once it confirms a write. Logout or a store version bump
  clears the store; there are no client-side migrations.
- All readers switch at once behind a per-user PostHog flag; a flag change
  reloads the app so only one store ever runs.
- Screens keep their TanStack Query reads: while the store runs it answers them
  and publishes every change into them (`store-views.ts`), rather than each
  screen using `useLiveQuery`. About 35 readers switch in one place, and
  without the flag nothing changes.
- Recurrence uses the completing device's time zone (server zone as fallback).

## Spike pass marks

About 2,000 tasks, slowest device, on macOS, iOS and web: edits and screen
switches within 100 ms (Nielsen's "instant" limit), cold start to Today within
1 s, editing one task re-renders only its row, and the local copy survives a
restart and an app update. Any miss stops the work for a rethink.
