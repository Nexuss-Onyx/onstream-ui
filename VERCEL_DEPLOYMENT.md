# OnStream Vercel deployment

## Backend entrypoint and browser assets

Import the repository root as a multi-service project and keep the Vercel project root set to `.`. The root `vercel.json` declares the `onstream` Express service with `server/src/index.js` as its entrypoint. The nested `src-tauri/` Rust app is not a Vercel service; Android/Tauri packaging remains in GitHub Actions.

The production error supplied by the owner showed Node executing `/var/task/app.js` and failing on `document`. That is browser-only code. The backend entrypoint is now pinned directly to `server/src/index.js`; the browser source and generated asset are named `onstream-client.js` rather than `app.js`, avoiding Vercel's conventional Express entrypoint filename. The HTML loads the renamed asset, and the server entrypoint explicitly serves generated files from root `public/` only in hosted mode. Local server behavior is unchanged.

`npm run vercel-build` creates `public/` and Tauri's local `dist/`. The service bundles `public/**`, excludes `client/**`, and routes all paths to the Express service. Verify the Vercel project root remains `.` so it reads this manifest and builds from the repository root. Existing security headers apply to all paths. The server returns an empty 204 for `/favicon.ico` if no favicon file exists.

The function error is separate from missing environment settings: the environment variables below are required for authenticated routes and a ready bootstrap, but they do not make browser JavaScript valid in Node. No Vercel deployment was performed for this change; production can be confirmed after the owner deploys it.

## Environment variables

The repository includes a blank, copyable template at [`.env.example`](.env.example). Its values are intentionally empty. Enter the following variables directly in the Vercel project environments you deploy; do not commit real values:

| Variable | Required value |
|---|---|
| `AUTH_SECRET` | A newly generated random value at least 32 characters long. Keep it in Vercel only. Without it, auth-dependent routes return `AUTH_NOT_CONFIGURED`; `/api/health` remains available. |
| `ONSTREAM_GATEWAY_SECRET` | Authorized Base64 gateway signing material from your private server configuration. Keep it server-side; never put it in Git, browser configuration, or the APK. |
| `ONSTREAM_CLIENT_INFORMATION_JSON` | Approved APK-shaped client-information data encoded as valid JSON. Keep it server-side. The synthetic fallback has not proven catalog access. |

The gateway secret and client-information JSON are required for `/api/bootstrap` to report `ready: true` in runtime-config mode and for signed BFF requests. Their values must come from the owner's private server configuration; they cannot be derived safely from this repository.

`UPSTREAM_RUNTIME_CONFIG_ENABLED` defaults to `true`, and `PROXY_ENABLED` defaults to `false`; keep `PROXY_ENABLED=false`. Leave `UPSTREAM_RUNTIME_CONFIG_URL` blank to use the existing default routing endpoint. `ONSTREAM_AUTHORIZATION_TOKEN` is optional and should be set only if an authorized token is already available. `ONSTREAM_ALLOWED_ORIGINS` can remain blank for the same-origin browser app and native Android bridge.

Do not place signing values in client-side configuration. API responses must not expose secret values.

## Deployment protection and Android access

Per-deployment `*.vercel.app` URLs remain protected by the project's Vercel SSO/deployment protection; this change does not alter access protection. Browser or Android API calls need a public HTTPS production domain that is not covered by that protection. The owner must configure or verify that domain and its access policy. A protected per-deployment URL redirects clients to Vercel sign-in and is not a usable backend origin for the APK.

## Verify after the owner deploys

Use the public production domain, not an SSO-protected per-deployment URL:

1. `/` returns the OnStream browser app HTML and references `onstream-client.js`.
2. `/onstream-client.js`, `/app-config.js`, and `/styles.css` each return a non-empty generated asset.
3. `/api/health` returns JSON with `status: "ok"`, even before `AUTH_SECRET` is added.
4. `/api/bootstrap` reports `ready: true` and a loaded routing-document state after the server-side signing inputs are configured; credentials remain redacted.
5. `/api/catalog/search?query=Example&provider=authorized-upstream` verifies an actual signed catalog request.

A successful bootstrap confirms configuration was fetched and validated; it does **not** prove live catalog access is accepted. Signed upstream search returned HTTP 403 during earlier integration checks. Do not treat an empty result or HTTP 403 as a successful catalog test.

Only after the deployed API and a real catalog call are verified should the exact public HTTPS origin be supplied to an Android workflow: use `backend_origin` for a manual run or the repository variable `ONSTREAM_BACKEND_ORIGIN` for a tag-triggered build. Rebuild the APK only after end-to-end backend verification.

## Hosted-service boundaries

All paths are routed to the Express service; only `/api/*` uses the API routes and API rate limiter. API inputs are bounded, request throttling is enabled per Function instance, playback uses short-lived scoped tokens, and signing material stays server-side. The limiter is not shared across Vercel instances; before broad public release, enable a shared edge/WAF limit for `/api/*`, with stricter limits for `/api/auth/token` and playback. Vercel Function streaming is not used for long media delivery.

## Official Vercel references

- [Vercel Services overview](https://vercel.com/docs/services) — Services manifest structure.
- [Services configuration reference](https://vercel.com/docs/services/config-reference) — Per-service `root`, `framework`, `entrypoint`, `buildCommand`, and `functions` fields.
- [Services routing](https://vercel.com/docs/services/routing) — Top-level rewrites route matching requests to a service.
- [Deploy an Express app](https://vercel.com/docs/frameworks/backend/express) — Express app entrypoints and Function behavior.
- [Vercel project configuration](https://vercel.com/docs/project-configuration/vercel-json) — Function `includeFiles` and `excludeFiles` configuration.
- [Node.js runtime](https://vercel.com/docs/functions/runtimes/node-js) — Node.js Function source entrypoints and module configuration.
