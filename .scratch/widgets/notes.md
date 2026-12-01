# Home Screen widgets (iOS, v1 — 2026-11-24)

- Widgets (gen/apple/TodaloWidgets, SwiftUI + App Intents, iOS 17+):
  - Today: small, medium, large. The circle checks a task off in place.
  - Add Task and Ramble: small.
  - Jump to: medium (Inbox, Today, Upcoming, Browse).
  - Projects: medium, large.
  - Season: small, medium.
- Data path:
  - The webview calls widget-sync.ts → `update_widgets` (src-tauri/src/widgets.rs).
  - Rust writes `widgets.json` to App Group `group.app.todalo.client` and mirrors the session into the App Group keychain (service `app.todalo.widget.session`).
  - It then calls `todalo_reload_widgets` (Sources/todalo-client/WidgetReload.swift, found via dlsym).
  - Sign-out clears both the snapshot and the mirrored session.
- Links: `app.todalo.client://open/<inbox|today|upcoming|browse|ramble|season|add|projects/<id>>` (links.rs → links.ts LINK_ROUTE / LINK_ACTIONS).
- Completing from the widget: POST `{origin}/api/v1/tasks/{id}/complete` with `occurrence` = the task's exact `dueDate` ISO. Sending a local day string gets rejected.
- project.yml now carries every Info.plist key and the push entitlement, so `xcodegen generate` is lossless. After regenerating, set `CFBundleVersion` back to `0.1.0.1` (Tauri sets it at build).

## Before a TestFlight build
- The App Group and the widget bundle ID `app.todalo.client.widgets` must exist on the Apple Developer account. Xcode automatic signing (`-allowProvisioningUpdates`, used by `tauri ios build`) registers both if the signed-in account has the rights.
- The widget's version is copied from the app's Info.plist by the "Match App Version" build phase.

## Next
- Mac widgets: build the same extension for macOS and embed it in `todalo.app/Contents/PlugIns` in the Mac App Store recipe; it needs its own provisioning profile.
