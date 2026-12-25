# MoviesPro

Mobile-first **OnStream-inspired catalog UI and provider-agnostic movie backend** (catalog + search + stream resolution + subtitles + download proxy), informed by the client study in `../onstream-rev/`.

> **Scope:** responsive streaming-catalog UI, server-side runtime configuration, supported live catalog/playback wiring, and end-to-end docs.

## What is implemented

- Dark mobile-first UI matching the supplied layout: home carousels, movie/TV grids, OTT filters, details, search, watch list, and fixed bottom navigation.
- Original local SVG poster artwork for preview feeds; after runtime configuration loads, search and title details use live catalog results and playback is attempted only for live items.
- Clean REST API (OpenAPI: `openapi.json`) for:
  - health/config/provider inventory
  - discover / trending / search / detail / recommendations / genres
  - ranked stream resolution (multi-quality, HLS/DASH/MP4)
  - subtitle listing + SRT→VTT conversion
  - range-capable media proxy (fast seeking/parallel/resume)
  - download job creation + range-capable file transfer
- Provider-agnostic engine:
  - generic **authorized upstream** adapter (config-driven; pre-filled with OnStream-compatible Aoneroom `wefeed-mobile-bff` paths so it works **without TMDB**, like OnStream itself) — **no third-party secrets bundled**
  - optional `tmdb` metadata provider (official TMDB API; bring your own key)
  - `/api/bootstrap` fetches only the documented `/v2/client-config` at runtime; credentials stay server-side and public responses expose status metadata only
- The UI clearly labels local home/discover feeds as preview because runtime-mode list/trending/recommendation contracts are incomplete.
- Performance/reliability: TTL cache + single-flight dedupe, base-URL failover, bounded retries/timeouts, deterministic stream ranking, host allowlists for proxy/download.
- MoviesPro-native auth (optional HS256 JWT) for protecting playback/proxy/download endpoints. **This is not OnStream client impersonation.**

## Not included (by design)

- No bundled private OnStream/MovieBox/Aoneroom gateway secrets, tokens, or certificates.
- No third-party scraper/resolver code wired into the runtime (resolver system is documented; execution sandbox is a follow-up for authorized use only).

## Quick start

```bash
cd server
cp .env.example .env   # runtime config is enabled by default; no API values are entered in the UI
npm install
npm run dev
# UI: http://localhost:8787  |  API health: http://localhost:8787/api/health
```

## Verify

```bash
cd server
npm test   # backend smoke tests and runtime-config coverage against local mocks; no private API calls
```

## Key env (`server/.env.example`)

- `TMDB_API_KEY` – optional alternate metadata provider; set `TMDB_ENABLED=false` for the no-TMDB runtime-config profile.
- `AUTH_SECRET` – enables MoviesPro JWT auth (`POST /api/auth/token`).
- `UPSTREAM_RUNTIME_CONFIG_ENABLED` – defaults to `true`; the server fetches `GET /v2/client-config` and keeps returned credentials in memory. `UPSTREAM_RUNTIME_CONFIG_URL` is an optional approved-endpoint override.
- `UPSTREAM_*` – optional operator-configured provider for an authorized upstream. Runtime mode supports documented search/suggest/detail/season-info/play-info/resource/captions; it does not enable trending/discover/recommendations. See `docs/BACKEND_WIRING.md`.
- `PROXY_ALLOWED_HOSTS` / `DOWNLOAD_ALLOWED_HOSTS` – restrict proxy/download to hosts you are authorized to access (empty = no restriction; set explicitly in production).

## Docs (end-to-end)

- `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md` – **why OnStream needs no TMDB config** + exact cold-start/bootstrap chain (evidence-backed).
- `docs/ONSTREAM_CLIENT_STUDY.md` – how the real OnStream client works (from RE evidence).
- `docs/API_INVENTORY.md` – extracted OnStream client API/source inventory (evidence-backed).
- `docs/ONSTREAM_API_INTEGRATION_INVENTORY.md` – source-backed supported/uncertain API operation inventory.
- `docs/BACKEND_WIRING.md` – backend architecture, runtime configuration, API contract, UI behavior, auth/stream/subtitle/download flows.
- `docs/EXTERNAL_AGENT_PROMPT.md` – handoff prompt covering additional OnStream client integration and backend follow-up work.
- `openapi.json` – machine-readable API contract.

## Evidence source

OnStream RE artifacts/reports: `../onstream-rev/reports/` and `../onstream-rev/re_artifacts/` (package `com.community.newroom`, OnStream v1.3.0, SHA-256 `7606d3b3...adcba`).
