# OnStream Vercel deployment

## How the deployment is routed

Import the repository root as a multi-service project. The root `vercel.json` declares one Vercel service, `onstream`, using the Express entrypoint at `src/index.js`. The nested `src-tauri/` Rust application is not a Vercel service; Android/Tauri packaging remains in GitHub Actions.

The only public service rewrite is `/api/(.*)`, which forwards API requests to Express and preserves the path. Requests for `/`, `/index.html`, `/app.js`, `/app-config.js`, and `/styles.css` are not rewritten to the Function; Vercel serves the generated files from root `public/` through its CDN. The browser uses the same origin for API calls, so no service binding is needed.

Keep the project root at `.`. `npm run vercel-build` generates the browser files in root `public/` and Tauri's `dist/`; only `public/` is used by Vercel. The Function imports `server/src/express-app.js` and excludes source-only `client/**`. `src/index.js` intentionally does not serve browser files from Express because Vercel serves `public/` as static assets. An absent favicon may return a static 404, but it does not invoke the API Function.

The existing security headers apply to all paths. The root package declares Node `>=22.0.0`: Vercel's current documentation maps this range to its latest supported 26.x runtime, matching the project's 26.x setting while keeping the Android CI's Node 22 runtime within range.

## Environment variables

The report found no Vercel environment variables configured. The owner must add these values to the Vercel project for the environments that will be deployed:

| Variable | Required value / behavior |
|---|---|
| `AUTH_SECRET` | A newly generated random value of at least 32 characters. Keep it in Vercel only. Without it, the app still starts, static files and `/api/health` work, and token/authenticated playback routes return HTTP 503 with `AUTH_NOT_CONFIGURED`. |
| `ONSTREAM_GATEWAY_SECRET` | The authorized Base64 gateway signing material from the private server configuration. Keep it server-side; never put it in Git, browser configuration, or the APK. |
| `ONSTREAM_CLIENT_INFORMATION_JSON` | The approved APK-shaped client-information JSON used by the backend adapter. Keep it server-side. The synthetic fallback has not proven catalog access. |

The gateway secret and client-information JSON are required for `/api/bootstrap` to report `ready: true` in runtime-config mode and for signed BFF requests. Their values must come from the owner/private server configuration; they cannot be derived safely from this repository.

`UPSTREAM_RUNTIME_CONFIG_ENABLED` defaults to `true`, and `PROXY_ENABLED` defaults to `false`. Keep `PROXY_ENABLED=false`; the hosted app intentionally refuses to start if raw-URL proxying is enabled. Leave `UPSTREAM_RUNTIME_CONFIG_URL` blank to use the existing default routing endpoint. `ONSTREAM_AUTHORIZATION_TOKEN` is optional and should be set only if an authorized token is already available. `ONSTREAM_ALLOWED_ORIGINS` can remain blank for the same-origin browser app and native Android bridge.

Do not add a `.env` file to the repository or place signing values in client-side configuration. The API reports missing runtime prerequisites without exposing secret values.

## Deployment protection and Android access

Per-deployment `*.vercel.app` URLs are protected by the project's Vercel SSO/deployment protection. That access control remains unchanged. Browser or Android API calls must use a public HTTPS production domain that is not covered by that deployment protection; the owner must configure or verify that domain and its access policy. A protected per-deployment URL will redirect clients to Vercel sign-in and is not a usable backend origin for the APK.

## Verify after the owner deploys

Use the public production domain, not an SSO-protected per-deployment URL:

1. `/` — the OnStream browser client should load.
2. `/app.js`, `/app-config.js`, and `/styles.css` — each should return the generated static asset, not an Express Function response.
3. `/api/health` — should return JSON with `status: "ok"`, even before `AUTH_SECRET` is added.
4. `/api/bootstrap` — should report `ready: true` and a loaded routing-document state after the required server-side signing inputs are configured; credentials remain redacted.
5. `/api/catalog/search?query=Example&provider=authorized-upstream` — verifies an actual signed catalog request.

`/api/bootstrap` proves configuration was fetched and validated; it does **not** prove that live catalog access is accepted. Signed upstream search returned HTTP 403 during earlier integration checks. Do not treat an empty result or HTTP 403 as a successful catalog test.

Only after the deployed API and a real catalog call are verified should the exact public HTTPS origin be supplied to an Android workflow: use `backend_origin` for a manual run or the repository variable `ONSTREAM_BACKEND_ORIGIN` for a tag-triggered build. Rebuild the APK only after end-to-end backend verification.

## Hosted-service boundaries

Only `/api/*` is routed to the Express service; browser assets are served separately by Vercel's CDN. API inputs are bounded, request throttling is enabled per function instance, playback uses short-lived scoped tokens, and signing material stays server-side. The limiter is not shared across Vercel instances; before broad public release, enable a shared edge/WAF limit for `/api/*`, with stricter limits for `/api/auth/token` and playback. Vercel Function streaming is not used for long media delivery.

## Official Vercel references

- [Vercel Services overview](https://vercel.com/docs/services) — Services manifest structure.
- [Services configuration reference](https://vercel.com/docs/services/config-reference) — per-service `root`, `framework`, `entrypoint`, `buildCommand`, and `functions` fields.
- [Services routing](https://vercel.com/docs/services/routing) — ordered top-level rewrites; only matched requests reach a service.
- [Deploy an Express app](https://vercel.com/docs/frameworks/backend/express) — Express runs as a Function, while files in `public/` are served by the CDN.
- [Supported Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) — supported runtimes and how `engines.node` overrides the project setting.
- [Service bindings](https://vercel.com/docs/services/bindings) — private server-to-server access, unnecessary for this same-origin browser/API design.
