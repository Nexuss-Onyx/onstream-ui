# MoviesPro

Mobile-first **OnStream-inspired catalog UI and provider-agnostic movie backend**, informed by the client study in `../onstream-rev-review/`.

> **Scope:** responsive preview UI, server-side runtime configuration, partial source-backed catalog/playback request wiring, and integration documentation. Live upstream end-to-end success has not been verified.

## What is implemented

- Dark mobile-first UI with home carousels, movie/TV grids, OTT filters, details, search, watch list, and fixed bottom navigation.
- Local preview artwork and feeds. If runtime configuration is available, search/detail/playback requests can be attempted for items returned by the configured live catalog provider; preview feeds remain local.
- REST API (OpenAPI: `openapi.json`) for health/config/provider inventory, catalog operations, stream resolution, subtitle handling, media proxy, and download jobs.
- Provider-agnostic backend with a partial Aoneroom-compatible adapter, an optional TMDB provider, and server-side runtime-config handling. No private OnStream secrets are bundled.
- `/api/bootstrap` fetches the documented `/v2/client-config` path in runtime-config mode and returns status metadata only; config values are kept server-side in memory.
- Runtime mode enables only documented search/suggest/detail/season-info/play-info/resource/captions operations. Home/discover feeds remain local preview because their runtime contracts are incomplete.
- Bounded request timeouts/retries and manual-provider base failover. Runtime-config mode fetches config from the fresh-start Filmdoos fallback and routes ordinary BFF calls to API6 by default; it does not implement OnStream's full client-routing manager or embedded fallback.
- Optional MoviesPro-native HS256 JWT authentication. This is not OnStream account authentication or client impersonation.

## Not included

- No bundled private OnStream/MovieBox/Aoneroom gateway secrets, tokens, or certificates.
- No third-party scraper/resolver code or Android `ResolverBridge` execution.
- No claim of live Aoneroom catalog or playback availability. The fresh-start Filmdoos `/v2/client-config` request returned HTTP 200 (613-byte routing document); two source-matched signed searches to the separate API6 BFF base returned HTTP 403. Details and limits are in [`docs/RUNTIME_CONFIG_VERIFICATION.md`](docs/RUNTIME_CONFIG_VERIFICATION.md).

## Quick start

```bash
cd server
cp .env.example .env   # runtime config is enabled by default; no API values are entered in the UI
npm install
npm run dev
# UI: http://localhost:8787  |  API health: http://localhost:8787/api/health
```

## Verify locally

```bash
cd server
npm test
```

These tests use local loopback/mock upstreams. They check backend request mapping, status redaction, and local route behavior; they do not call private upstream APIs or establish live end-to-end availability.

## Key environment variables (`server/.env.example`)

- `TMDB_API_KEY` – optional alternate metadata provider; set `TMDB_ENABLED=false` for the runtime-config profile.
- `AUTH_SECRET` – enables MoviesPro JWT auth (`POST /api/auth/token`).
- `UPSTREAM_RUNTIME_CONFIG_ENABLED` – defaults to `true`; the server requests `GET /v2/client-config` and keeps returned values in memory. `UPSTREAM_RUNTIME_CONFIG_URL` is an optional approved Aoneroom endpoint override.
- `UPSTREAM_*` – optional operator-configured provider. Runtime mode uses only the documented partial operation set and does not enable trending/discover/recommendations. See `docs/BACKEND_WIRING.md`.
- `PROXY_ALLOWED_HOSTS` / `DOWNLOAD_ALLOWED_HOSTS` – restrict proxy/download hosts (set explicit allowlists in production).

## Documentation

- [`docs/RUNTIME_CONFIG_VERIFICATION.md`](docs/RUNTIME_CONFIG_VERIFICATION.md) – source audit, live config/search results, mock-only test boundary, and verification limits.
- [`docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md`](docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md) – static OnStream config/bootstrap evidence compared with MoviesPro's actual implementation.
- [`docs/ONSTREAM_CLIENT_STUDY.md`](docs/ONSTREAM_CLIENT_STUDY.md) – OnStream client study based on supplied reverse-engineering evidence.
- [`docs/API_INVENTORY.md`](docs/API_INVENTORY.md) – extracted OnStream client API/source inventory.
- [`docs/ONSTREAM_API_INTEGRATION_INVENTORY.md`](docs/ONSTREAM_API_INTEGRATION_INVENTORY.md) – source-backed operation inventory and current MoviesPro coverage/gaps.
- [`docs/BACKEND_WIRING.md`](docs/BACKEND_WIRING.md) – backend architecture, runtime configuration, local API contract, and verification limits.
- [`docs/EXTERNAL_AGENT_PROMPT.md`](docs/EXTERNAL_AGENT_PROMPT.md) – integration research handoff prompt.
- `openapi.json` – machine-readable local API contract.

## Evidence source

OnStream reverse-engineering reports and artifacts are in the adjacent `../onstream-rev-review/` worktree (package `com.community.newroom`, OnStream v1.3.0). Static evidence does not establish current server availability or live API response schemas.
