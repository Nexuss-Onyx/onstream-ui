# OnStream Vercel deployment

The repository is prepared for one Vercel project that serves the browser client and the Express API from the same HTTPS origin. The Vercel project root must be the repository root (`.`), not `server/`.

## Vercel project settings

Import the OnStream repository, set **Root Directory** to `.` and use the Express framework preset with Node.js 22. Keep the Build Command from `vercel.json` (`npm run vercel-build`); do not set `dist/` as the output directory. The build generates the browser files into Vercel's `public/` folder and Tauri's `dist/` folder. The Vercel app entrypoint is `src/index.js`; it default-exports the Express app. No rewrite is needed for `/api/*`.

## Environment variables

Set these in Vercel's **Environment Variables** for the environment you will deploy:

| Variable | Value / purpose |
|---|---|
| `AUTH_SECRET` | A newly generated random value, at least 32 characters. Keep it in Vercel only; it protects playback endpoints and signs short-lived app tokens. |
| `ONSTREAM_GATEWAY_SECRET` | The existing authorized Base64 gateway signing material from the private server configuration. Copy it into Vercel as a secret; never put it in GitHub variables, the browser client, or the APK. |
| `ONSTREAM_CLIENT_INFORMATION_JSON` | The approved APK-shaped client-information JSON used by the backend adapter. Keep it server-side. If it is not already configured, resolve the client-profile choice before expecting upstream requests to work; the synthetic fallback has not proven catalog access. |
| `UPSTREAM_RUNTIME_CONFIG_ENABLED` | `true` (the default). The backend fetches the routing document server-side. |
| `PROXY_ENABLED` | `false`. Hosted raw-URL proxying is intentionally disabled; playback uses HTTPS stream URLs returned by the backend. |

Leave `UPSTREAM_RUNTIME_CONFIG_URL` blank to use the existing default routing endpoint. `ONSTREAM_AUTHORIZATION_TOKEN` is optional and should be set only if an authorized token is already available. `ONSTREAM_ALLOWED_ORIGINS` can remain blank for the same-origin browser app and the native Android bridge.

Do not add a `.env` file to the repository or place any signing values in client-side configuration. The only public client setting is the HTTPS backend origin, which is not a secret.

## First deployment checks

After Vercel finishes deployment, open these URLs on the deployed domain:

1. `/` — the OnStream browser client should load.
2. `/api/health` — should return JSON with `status: "ok"`.
3. `/api/bootstrap` — should return `ready: true` and a loaded routing-document state. It redacts credentials.

`/api/bootstrap` proves the backend fetched and validated its routing document and has the signing prerequisites. It does **not** prove that live catalog access is accepted. Signed search returned HTTP 403 during integration checks; test `/api/catalog/search?query=Example&provider=authorized-upstream` separately. Do not treat an empty result or HTTP 403 as successful catalog access.

When deployment is live, provide the exact HTTPS origin (for example, `https://your-project.vercel.app`). For a manual Android workflow run, enter it in the required `backend_origin` input; for a tag-triggered build, set the repository variable `ONSTREAM_BACKEND_ORIGIN`. The workflow passes that origin into the Rust request bridge and refuses to build without it. Rebuild the APK only after the deployed endpoint is verified.

## Hosted-service boundaries

The hosted deployment fails to start if `AUTH_SECRET` is missing/too short or `PROXY_ENABLED` is true. The URL proxy uses a fail-closed host allowlist, and raw subtitle conversion and in-memory download jobs are disabled on Vercel. Video is requested directly from the HTTPS stream URL returned by the backend; Vercel Function streaming is not used for long media delivery.

A per-instance request limiter is included as defense in depth, but it is not shared across Vercel Function instances. Before broad public release, enable a shared edge/WAF rate limit for `/api/*`, with stricter limits for `/api/auth/token` and playback. Current live catalog acceptance remains unverified because of the upstream 403.
