# OnStream Vercel deployment

## Routing and browser assets

Import the repository root as a multi-service project. The root `vercel.json` declares one Vercel service, `onstream`, using the Express entrypoint at `src/index.js`. The nested `src-tauri/` Rust application is not a Vercel service; Android/Tauri packaging remains in GitHub Actions.

The live production domain returned 404 for `/` and `/app.js` while the manifest rewrote only `/api/*` to the service. The updated manifest sends all paths to Express. `npm run vercel-build` creates the browser files in root `public/`; `functions.includeFiles` packages `public/**` with the Function, and `src/index.js` mounts that directory through Express static middleware. `client/**` remains excluded from the Function bundle. The same origin serves the browser app and its `/api/*` requests, so no service binding is needed.

Keep the Vercel project root at `.`. The build also writes Tauri's `dist/`, which is not used by Vercel. The service handles `/favicon.ico` with an empty 204 response when no favicon file exists. Existing security headers apply to all paths.

Vercel's standard Express guide describes `public/` as CDN-served static assets. In this Services deployment, the live public URLs did not expose those generated files, so this configuration explicitly bundles and serves them through the service. See the references below for the Vercel Functions `includeFiles` setting and Services routing behavior.

The root package declares Node `>=22.0.0`; Vercel's Node runtime selection follows its supported-version configuration. The repository's Android CI can continue using Node 22. No Android build or Vercel deployment is part of this change.

## Environment variables

The owner reports that the Vercel project currently has no environment variables configured. Add these server-side values to the project environments that will be deployed:

| Variable | Required value / behavior |
|---|---|
| `AUTH_SECRET` | A newly generated random value at least 32 characters long. Keep it in Vercel only. In the committed app code, a missing or short value does not stop startup: auth-dependent routes return HTTP 503 with `AUTH_NOT_CONFIGURED`, while `/api/health` remains available. |
| `ONSTREAM_GATEWAY_SECRET` | The authorized Base64 gateway signing material from the private server configuration. Keep it server-side; never put it in Git, browser configuration, or the APK. |
| `ONSTREAM_CLIENT_INFORMATION_JSON` | The approved APK-shaped client-information JSON used by the backend adapter. Keep it server-side. The synthetic fallback has not proven catalog access. |

The gateway secret and client-information JSON are required for `/api/bootstrap` to report `ready: true` in runtime-config mode and for signed BFF requests. Their values must come from the owner's private server configuration; they cannot be derived safely from this repository.

`UPSTREAM_RUNTIME_CONFIG_ENABLED` defaults to `true`, and `PROXY_ENABLED` defaults to `false`. Keep `PROXY_ENABLED=false`; the hosted app intentionally refuses to start if raw-URL proxying is enabled. Leave `UPSTREAM_RUNTIME_CONFIG_URL` blank to use the existing default routing endpoint. `ONSTREAM_AUTHORIZATION_TOKEN` is optional and should be set only if an authorized token is already available. `ONSTREAM_ALLOWED_ORIGINS` can remain blank for the same-origin browser app and native Android bridge.

Do not add a `.env` file to the repository or place signing values in client-side configuration. API responses must not expose secret values.

## Deployment protection and Android access

Per-deployment `*.vercel.app` URLs remain protected by the project's Vercel SSO/deployment protection; this change does not alter access protection. Browser or Android API calls need a public HTTPS production domain that is not covered by that protection. The owner must configure or verify that domain and its access policy. A protected per-deployment URL redirects clients to Vercel sign-in and is not a usable backend origin for the APK.

## Verify after the owner deploys

Use the public production domain, not an SSO-protected per-deployment URL:

1. `/` — returns the OnStream browser app HTML.
2. `/app.js`, `/app-config.js`, and `/styles.css` — each returns a non-empty generated asset.
3. `/api/health` — returns JSON with `status: "ok"`, even before `AUTH_SECRET` is added.
4. `/api/bootstrap` — reports `ready: true` and a loaded routing-document state after the required server-side signing inputs are configured; credentials remain redacted.
5. `/api/catalog/search?query=Example&provider=authorized-upstream` — verifies an actual signed catalog request.

`/api/bootstrap` proves configuration was fetched and validated; it does **not** prove that live catalog access is accepted. Signed upstream search returned HTTP 403 during earlier integration checks. Do not treat an empty result or HTTP 403 as a successful catalog test.

The current public health/bootstrap routes still return Vercel `FUNCTION_INVOCATION_FAILED`. Source at `b02260a` shows that missing `AUTH_SECRET` does not throw during app startup, so that setting alone does not explain the live 500. The connected Vercel account does not have access to the `nexus-3a8a` team's runtime logs; the exact live exception remains to be confirmed from those logs if the 500 persists after the owner deploys this change.

Only after the deployed API and a real catalog call are verified should the exact public HTTPS origin be supplied to an Android workflow: use `backend_origin` for a manual run or the repository variable `ONSTREAM_BACKEND_ORIGIN` for a tag-triggered build. Rebuild the APK only after end-to-end backend verification.

## Hosted-service boundaries

All paths are routed to the Express service; only `/api/*` uses the API routes and API rate limiter. API inputs are bounded, request throttling is enabled per Function instance, playback uses short-lived scoped tokens, and signing material stays server-side. The limiter is not shared across Vercel instances; before broad public release, enable a shared edge/WAF limit for `/api/*`, with stricter limits for `/api/auth/token` and playback. Vercel Function streaming is not used for long media delivery.

## Official Vercel references

- [Vercel Services overview](https://vercel.com/docs/services) — Services manifest structure.
- [Services configuration reference](https://vercel.com/docs/services/config-reference) — per-service `root`, `framework`, `entrypoint`, `buildCommand`, and `functions` fields.
- [Services routing](https://vercel.com/docs/services/routing) — ordered top-level rewrites; only matched requests reach a service.
- [Deploy an Express app](https://vercel.com/docs/frameworks/backend/express) — Express runs as a Function; the standard workflow serves `public/` through the CDN.
- [Vercel project configuration](https://vercel.com/docs/project-configuration/vercel-json) — Function `includeFiles` and `excludeFiles` glob configuration.
- [Supported Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) — supported runtimes and how `engines.node` affects runtime selection.
- [Service bindings](https://vercel.com/docs/services/bindings) — private server-to-server access, unnecessary for this same-origin browser/API design.
