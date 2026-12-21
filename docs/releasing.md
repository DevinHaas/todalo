# Releasing

Every App Store / TestFlight build gets its own What's new entry. The Mac build refuses to start
without it: `tauri.appstore.conf.json` runs `bun run release:check` before the frontend build.

## Before every App Store build (Mac and iOS)

1. **Gather what changed** since the last build's commit (its message ends in "App Store build N"):
   `git log --oneline <last build commit>..HEAD`, plus the "what to test" notes in `docs/app-store/`.
2. **Write the notes** at the top of `releases` in `apps/client/src/releases.ts`:
   `{ build, date, title?, highlights, changes? }`, `build` being the new build number.
   Highlights are for users, not testers: what they can now do, in plain words, one line each,
   three or four at most. Leave out internal work (refactors, tests, labs). Fixes go in `changes`.
   Update `experiments` in the same file if an experimental feature graduated or a new one arrived.
3. **Bump the build** to the same number: `bundle.macOS.bundleVersion` in
   `apps/client/src-tauri/tauri.appstore.conf.json` (iOS passes the same number in its `--config`).
4. **Check**: `cd apps/client && bun run release:check`. It fails if the newest entry isn't the
   build in `tauri.appstore.conf.json`, if builds aren't newest first, or an entry has no highlights.
5. **Commit** the notes with the build bump, then build and upload (iOS: run `bun run release:check`
   first, it doesn't read the App Store config).

The same notes feed the in-app What's new and Changelog, and the help center's What's new page
(apps/docs reads `releases.ts`; never copy them by hand). Each user sees What's new once per
new build (the last seen build is kept per user in localStorage).

## Marketing version

Only when the App Store version changes, bump it in all three places, to the same value:
`apps/client/package.json` → `"version"`, `apps/client/src-tauri/tauri.conf.json` → `"version"`,
`apps/client/src-tauri/Cargo.toml` → `version` under `[package]`. `releases.test.ts` checks they agree.
