# OnStream Vercel deployment

## Import the repository the intended way

Use **Import multi-service project** from the repository root. The root `vercel.json` declares exactly one Vercel service, `onstream`, at `.`. That service uses the root Express entrypoint (`src/index.js`) to serve both the browser client and `/api/*`. The nested `src-tauri/` Rust application is intentionally not a Vercel service; Android/Tauri packaging stays in GitHub Actions.

The Services manifest routes all public requests to the single `onstream` service. Vercel preserves the request path, so `/api/health`, `/api/bootstrap`, and browser asset paths reach the same deployment. The browser calls the API on the same origin; no service binding is needed. Vercel bindings are for private server-to-server calls, not browser requests.

Keep the project root at `.`. The service runs `npm run vercel-build`, which generates browser assets in root `public/` and Tauri's `dist/`. Vercel serves `public/` as static assets; `dist/` is only for Tauri. Do not select `server/` as the project root, add `src-tauri/` as a Vercel service, or set `dist/` as the Vercel output directory.

The Node Function imports the uniquely named server module `server/src/express-app.js`; its function config excludes the source-only `client/` directory. The generated `public/app.js` remains a static CDN asset. This keeps browser code that uses `document` out of the server runtime. If no favicon asset exists, `/favicon.ico` returns `204` rather than invoking an unhandled path.

## Vercel project settings

The service framework, entrypoint, build command, function duration, public rewrite, and security headers are defined in `vercel.json`. The config follows Vercel's Services model: build/runtime settings are inside the service entry, while public routes are top-level. Vercel Services are currently documented as Beta.

## Environment variables

Set these as Vercel Environment Variables before deploying:

| Variable | Value / purpose |
|---|---|
| `AUTH_SECRET` | A newly generated random value, at least 32 characters. Keep it in Vercel only; it protects playback endpoints and signs short-lived app tokens. The hosted app refuses to start if it is missing or too short. |
| `ONSTREAM_GATEWAY_SECRET` | The authorized Base64 gateway signing material from the private server configuration. Keep it server-side; never put it in GitHub variables, browser configuration, or the APK. |
| `ONSTREAM_CLIENT_INFORMATION_JSON` | The approved APK-shaped client-information JSON used by the backend adapter. Keep it server-side. The synthetic fallback has not proven catalog access. |
| `UPSTREAM_RUNTIME_CONFIG_ENABLED` | `true` (the default). The backend fetches the routing document server-side. |
| `PROXY_ENABLED` | `false`. Hosted raw-URL proxying is intentionally disabled; playback uses HTTPS stream URLs returned by the backend. |

Leave `UPSTREAM_RUNTIME_CONFIG_URL` blank to use the existing default routing endpoint. `ONSTREAM_AUTHORIZATION_TOKEN` is optional and should be set only if an authorized token is already available. `ONSTREAM_ALLOWED_ORIGINS` can remain blank for the same-origin browser app and native Android bridge.

Do not add a `.env` file to the repository or place signing values in client-side configuration. The backend fails to start if `AUTH_SECRET` is missing/too short or `PROXY_ENABLED` is true. The URL proxy uses a fail-closed host allowlist, and raw subtitle conversion and in-memory download jobs are disabled on Vercel.

## Verify after deployment

Open these URLs on the deployed domain:

1. `/` — the OnStream browser client should load.
2. `/api/health` — should return JSON with `status: "ok"`.
3. `/api/bootstrap` — should return `ready: true` and a loaded routing-document state. It redacts credentials.
4. `/api/catalog/search?query=Example&provider=authorized-upstream` — verifies an actual signed catalog request.

`/api/bootstrap` proves configuration was fetched and validated; it does **not** prove that live catalog access is accepted. Signed upstream search returned HTTP 403 during integration checks. Do not treat an empty result or HTTP 403 as a successful catalog test.

After the deployed API and a real catalog call are verified, provide the exact HTTPS origin. For a manual Android workflow run, enter it in `backend_origin`; for a tag-triggered build, set the repository variable `ONSTREAM_BACKEND_ORIGIN`. The workflow passes that origin into the Rust request bridge and refuses to build without it. Rebuild the APK only after end-to-end backend verification.

## Hosted-service boundaries

The rewrite makes the combined Express service public so the browser and Android client can call it. API inputs are bounded, request throttling is enabled per function instance, playback uses short-lived scoped tokens, and signing material stays server-side. The limiter is not shared across Vercel instances; before broad public release, enable a shared edge/WAF limit for `/api/*`, with stricter limits for `/api/auth/token` and playback. Vercel Function streaming is not used for long media delivery.

## Official Vercel references

- [Vercel Services overview](https://vercel.com/docs/services) — Services manifest structure and single-service catch-all example.
- [Services configuration reference](https://vercel.com/docs/services/config-reference) — per-service `root`, `framework`, `entrypoint`, `buildCommand`, and `functions` fields.
- [Services routing](https://vercel.com/docs/services/routing) — ordered public rewrites and path preservation.
- [Service bindings](https://vercel.com/docs/services/bindings) — bindings provide private service-to-service access and are unnecessary for this same-origin browser/API design.
