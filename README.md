# OnStream Android app and backend

OnStream is a Tauri v2 Android client backed by the Express API hosted on Vercel. The APK contains the app interface and a small native Android profile plugin; all upstream request signing remains in the server environment.

## Startup and live data

The app stays on its startup screen until `/api/bootstrap` confirms the routing document, server-side signing configuration, and Google OAuth settings are ready. The client shows only live search, detail, and playback responses. It does not generate sample titles, posters, or fallback catalog results.

The Android bridge reads only manufacturer, model, Android release, and SDK level. It overwrites those values from the native plugin on each profiled request; it does not read the Android ID, serial number, or advertising ID. The server validates the profile shape, serializes the APK-shaped `X-Client-Info` DTO, and isolates catalog/playback cache entries by a profile hash. This is profile validation, not cryptographic device attestation.

Every catalog and playback request requires a short-lived OnStream access token issued after Google sign-in and a valid Android profile. Google OAuth uses state, PKCE, and an OIDC nonce; the app callback receives a verifier-bound, short-lived handoff. The server accepts exactly the email in `ONSTREAM_GOOGLE_ALLOWED_EMAIL` and returns a 15-minute API token. No Google refresh token is stored.
The encrypted OAuth state expires after 5 minutes and the verifier-bound handoff after 2 minutes. The handoff is not globally single-use across Vercel instances; preventing replay after token-and-verifier theft would require a shared persistent replay store.

Search attempts against the live upstream previously returned HTTP 403. This integration surfaces the upstream's real response; deployment of OAuth/profile handling alone does not establish that the upstream will accept the signed request.

## Vercel and Google OAuth setup

Set these as Vercel **server environment variables** and redeploy after the code is pushed. Do not add signing or OAuth secrets to the Android build or client assets.

```dotenv
AUTH_SECRET=<random value, at least 32 characters>
GOOGLE_CLIENT_ID=<Google OAuth web client ID>
GOOGLE_CLIENT_SECRET=<Google OAuth web client secret>
GOOGLE_REDIRECT_URI=https://onstream-ui.vercel.app/api/auth/google/callback
ONSTREAM_GOOGLE_ALLOWED_EMAIL=tadi0781@gmail.com
ONSTREAM_GATEWAY_SECRET=<base64-encoded upstream signing material>
UPSTREAM_RUNTIME_CONFIG_ENABLED=true
```

Register the exact redirect URI above in the Google OAuth client. `UPSTREAM_RUNTIME_CONFIG_URL` may remain blank to use the configured default. `ONSTREAM_AUTHORIZATION_TOKEN` is optional when the upstream accepts the adapter's derived client token. `ONSTREAM_CLIENT_INFORMATION_JSON` is no longer used; the validated runtime profile comes from each Android request.

After deployment, verify `/api/health`, `/api/bootstrap`, Google sign-in with the allowlisted account, and a live catalog request. A 403 response from the upstream still needs an upstream-side fix before the APK release workflow should run.

## Android build and GitHub CI

Requirements: Node.js 22+, Rust 1.94+ with the Android `aarch64-linux-android` and `armv7-linux-androideabi` targets, Java 21, Android SDK platform/build tools 35, and NDK 27.2.12479018.

```bash
npm ci
npx tauri android init --ci
ONSTREAM_BACKEND_ORIGIN=https://onstream-ui.vercel.app npx tauri android build --apk --debug --target aarch64 --target armv7
```

The APK minimum is API 24 (Android 7) and CI verifies both ARM ABIs. Tauri's current Android support baseline is Android 8+, so API 24 is an install target and not a claim of runtime compatibility on Android 7.

The `.github/workflows/android-release.yml` workflow publishes a GitHub prerelease APK. Run it only after the owner deploys Vercel and the live authenticated catalog flow is verified; it requires the HTTPS backend origin as its input.

## Backend project

The Express application and its API documentation remain in `server/`, `openapi.json`, and `docs/`. The Android workflow builds the APK only; it does not deploy the Vercel backend.
