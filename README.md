# OnStream Android app

A Tauri v2 Android app packaged as a standalone APK. The app bundles its UI and native runtime; on launch it fetches the selected runtime routing document directly from `https://api.filmdoos.com/v2/client-config` before opening the main screen.

## Startup and data behavior

- A loading splash remains visible while the native app fetches and validates the routing document.
- Startup requires the five observed routing fields: `configVersion`, `fallbackApi`, `media_resolution`, `update_config_source`, and `update_config_v2`.
- Redirects are rejected, requests time out after 10 seconds, and response bodies are capped at 65,536 bytes. Failure leaves the splash visible with phase, endpoint, HTTP status (when received), a human-readable explanation, and retry.
- Runtime-config values are validated in native Rust and are not passed to the webview.
- The configuration endpoint provides routing information, not catalog signing credentials. This build shows no local preview titles and does not send catalog/search requests without authorized signing material.
- The inspected native client's ordinary BFF base is `https://api6.aoneroom.com`; prior live signed search attempts returned HTTP 403. Therefore this APK does not claim that live catalog access works.

## Build locally

Requirements: Node.js 22+, Rust stable with `aarch64-linux-android` and `armv7-linux-androideabi`, Java 21, Android SDK platform/build tools 35, and Android NDK 27.2.12479018. The APK minimum is explicitly set to API 24 (Android 7).

```bash
npm ci
npx tauri android init --ci
npx tauri android build --apk --debug --target aarch64 --target armv7
```

The debug APK is a universal ARM package containing both `arm64-v8a` and `armeabi-v7a`; CI verifies the packaged minSdk and both native libraries. The web assets are bundled from `client/` into an isolated `dist/` directory; the preview artwork files are not included in the APK.

## GitHub CI release

The `.github/workflows/android-release.yml` workflow builds an API 24 dual-ABI debug APK and creates a GitHub prerelease. Push a tag matching `onstream-android-v*` to release a build, or run the workflow manually from GitHub Actions. The release is a downloadable test APK, not a Play Store publication.

Tauri's current platform table lists Android 8+ as its current support baseline. Although this APK targets Android 7/API 24 for installation testing, runtime compatibility on Android 7 is not claimed; older System WebView versions may prevent the app from starting or connecting to the Tauri bridge. See [Tauri issue #8788](https://github.com/tauri-apps/tauri/issues/8788).

## Backend project

The existing Node.js provider/backend and API documentation remain in `server/`, `openapi.json`, and `docs/`. They are separate from the self-contained Tauri APK; no backend service is embedded or deployed by the Android workflow.
