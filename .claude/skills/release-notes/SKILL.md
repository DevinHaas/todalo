---
name: release-notes
description: Write the What's new entry for the next todalo App Store / TestFlight build. Use before every App Store build or upload (Mac or iOS), when bumping bundleVersion, or when asked to update What's new or the Changelog.
---

# Release notes before every App Store build

Run this first, every time a build goes to App Store Connect. The Mac build fails without it
(`tauri.appstore.conf.json` runs `bun run release:check` before building).

1. Find the last build: `bundleVersion` in `apps/client/src-tauri/tauri.appstore.conf.json` and
   `git log --oneline --grep "App Store build"` for its commit. The new build is that number + 1.
2. Read what changed since: `git log <that commit>..HEAD` (messages and diffs of user-facing files),
   and the newest `docs/app-store/build-*-what-to-test.md`.
3. Add an entry at the top of `releases` in `apps/client/src/releases.ts`:
   `{ build: N, date: "YYYY-MM-DD", title?, highlights: [...], changes?: [...] }`.
   - Highlights: what users can now do, one plain sentence each, 1 to 4 of them. Name the
     platform when only one has it ("iPhone: …", "Mac: …").
   - Fixes users would notice go in `changes`. Leave out refactors, tests, labs and tooling.
   - No hype words, no exclamation marks (apps/docs/WRITING.md voice). "Todalo" in prose.
4. Set `bundleVersion` to N.
5. `cd apps/client && bun run release:check` must pass.
6. Commit the entry with the build bump. Then build and upload as usual; for iOS pass the same N.

The entry shows in the app's What's new (once per user after the update), the Changelog, and the
help center's What's new page. See docs/releasing.md.
