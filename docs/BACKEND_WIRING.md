# MoviesPro Backend Wiring (end-to-end)

This document is the implementation handoff for the backend. **UI is out of scope.**

## 1) Runtime shape

```
client (your UI / external agent)
   -> MoviesPro REST API (Express, /api/*)
        -> cache (TTL + single-flight)
        -> provider: authorized-upstream (Aoneroom-compatible, no-TMDB: bootstrap + catalog + play-info/resource/captions)
        -> provider: tmdb            (optional alternate metadata: discover/search/detail/recs/genres/images)
        -> engine: ranker            (prefer HLS, target quality, provider health)
        -> engine: subtitles         (SRT->VTT, allowlisted fetch)
        -> engine: downloads/proxy   (HTTP Range passthrough, host allowlist)
```

Source layout:
- `server/src/index.js` – app/server bootstrap
- `server/src/config.js` – env config (no secrets defaulted)
- `server/src/api/routes.js` – REST routes (the contract)
- `server/src/providers/tmdb.js` – TMDB metadata (real, official API)
- `server/src/providers/upstream.js` – generic authorized upstream adapter (real HTTP, config-driven)
- `server/src/engine/streams.js` – resolve + rank + health
- `server/src/engine/ranker.js` – deterministic ranking
- `server/src/engine/subtitles.js` – SRT->VTT / allowlisted caption fetch
- `server/src/engine/downloads.js` – Range proxy + download jobs
- `server/src/auth/jwt.js` – MoviesPro-native HS256 JWT (optional)
- `server/src/utils/*` – cache, HTTP (timeout/retry/failover), URL allowlist
- `openapi.json` – machine-readable contract

## 2) API contract (stable surface)

All responses JSON unless noted. Errors: `{ "error": { "code", "message", "details?" } }`.

| Method | Path | Auth | Purpose |
|---|---|---:|---|
| GET | `/api/health` | no | liveness + cache stats |
| GET | `/api/config` | no | public capabilities/providers (no secrets) |
| POST | `/api/auth/token` | no (requires `AUTH_SECRET` configured) | issue MoviesPro JWT |
| GET | `/api/auth/verify` | bearer | verify JWT |
| GET | `/api/providers` | no | provider inventory + health + allowlists |
| GET | `/api/bootstrap` | no | OnStream-style startup: tabs + client-config/bottom-tab/tab-operating/manifest (secrets redacted) |
| GET | `/api/catalog/trending` | no | trending (`mediaType`, `timeWindow`, `provider`, `page`) |
| GET | `/api/catalog/discover` | no | discover/filter (`mediaType,sortBy,genreId,year,withRating,page`) |
| GET | `/api/catalog/search` | no | search (`query` required, `mediaType,page`) |
| GET | `/api/catalog/detail/:id` | no | detail (+videos/images/credits/recommendations/similar) |
| GET | `/api/catalog/recommendations/:id` | no | recommendations |
| GET | `/api/catalog/suggest` | no | upstream search suggest (`keyword`, `limit`) |
| GET | `/api/catalog/season-info/:id` | no | upstream season info |
| GET | `/api/catalog/genres` | no | genre list |
| GET | `/api/streams/resolve` | bearer* | ranked stream candidates (`id,provider,season,episode,quality,purpose`) |
| GET | `/api/subtitles` | bearer* | subtitle tracks (`id,streamId,resourceId,season,episode`) |
| POST | `/api/subtitles/convert` | no | fetch allowlisted SRT/VTT URL -> returns `text/vtt` body |
| GET/HEAD | `/api/media/proxy` | bearer* | Range-capable proxy (`url`, optional `headers` JSON). Host-allowlisted. |
| POST | `/api/downloads` | bearer* | create authorized download job `{url,filename,headers}` |
| GET | `/api/downloads` | bearer* | list jobs |
| GET | `/api/downloads/:id` | bearer* | job status |
| GET/HEAD | `/api/downloads/:id/file` | bearer* | Range-capable file transfer (attachment) |

`*` bearer required only when `AUTH_SECRET` is set (recommended for production). When unset, auth middleware is pass-through.

## 3) Configuration

See `server/.env.example`.

Core:
- `PORT/HOST`, `AUTH_SECRET`
- `CACHE_TTL_SECONDS` (default 300), `CACHE_MAX_ENTRIES`, `REQUEST_TIMEOUT_MS`, `MAX_RETRIES`
- `PROXY_ENABLED`, `PROXY_ALLOWED_HOSTS` (csv), `DOWNLOAD_ALLOWED_HOSTS` (csv). Empty = no host restriction (dev only); **set explicit allowlists in production**.

TMDB (metadata, real):
- `TMDB_ENABLED=true`, `TMDB_API_KEY=<your key>`, `TMDB_BASE_URL`, `TMDB_IMAGE_BASE`, `TMDB_LANGUAGE`.

Authorized upstream (catalog+playback, config-driven):
- `UPSTREAM_ENABLED=true`
- `UPSTREAM_ID` / `UPSTREAM_DISPLAY_NAME`
- `UPSTREAM_BASE_URLS` – csv, tried in order with failover
- `UPSTREAM_HOST_PARAM` / `UPSTREAM_HOST_VALUE` – optional host selector (OnStream-style: `host=moviebox.ph`)
- auth: `UPSTREAM_BEARER_TOKEN` OR `UPSTREAM_API_KEY_HEADER`+`UPSTREAM_API_KEY_VALUE`
- signing (generic): `UPSTREAM_SIGNING_ALGORITHM=none|hmac-md5|hmac-sha256`, `UPSTREAM_SIGNING_SECRET`, `UPSTREAM_SIGNING_HEADER` (default `x-tr-signature`), `UPSTREAM_SIGNING_FORMAT=ts|2|hmac` (emits `<ms>|2|<hex>` of `UPPER(METHOD)\n<path>`)
- methods per operation: `UPSTREAM_METHOD_DISCOVER|TRENDING|SEARCH|DETAIL|RECOMMENDATIONS|PLAY_INFO|RESOURCE|CAPTIONS` (`GET` or `POST`; POST serializes extra vars as JSON body, matching Aoneroom)
- bootstrap: `UPSTREAM_RUNTIME_CONFIG_URL`, `UPSTREAM_TABS_FILE` (defaults to bundled `server/assets/appTab.json`), `UPSTREAM_PATH_CLIENT_CONFIG|BOTTOM_TAB|TAB_OPERATING|MANIFEST`
- path templates (placeholders `{id} {query} {page} {season} {episode} {streamId} {resourceId} {resolution}`):
  `UPSTREAM_PATH_DISCOVER|TRENDING|SEARCH|SUGGEST|DETAIL|SEASON_INFO|RECOMMENDATIONS|PLAY_INFO|RESOURCE|CAPTIONS` (pre-filled with OnStream-compatible Aoneroom paths in `.env.example`)

### No-TMDB (OnStream-style) profile
OnStream does **not** use TMDB for its catalog/playback (see `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md`). To mirror that:
1. Set `TMDB_ENABLED=false` (no TMDB key needed).
2. Set `UPSTREAM_ENABLED=true`, `UPSTREAM_BASE_URLS`, `UPSTREAM_HOST_PARAM=host`, `UPSTREAM_HOST_VALUE=moviebox.ph`, `UPSTREAM_SIGNING_ALGORITHM=hmac-md5`, `UPSTREAM_SIGNING_FORMAT=ts|2|hmac`, and supply your **authorized** runtime `UPSTREAM_SIGNING_SECRET` (or bearer token).
3. Keep the pre-filled `/wefeed-mobile-bff/...` path templates and POST method settings from `.env.example`.
4. Call `GET /api/bootstrap` on startup (tab layout + control plane), then `/api/catalog/*`, `/api/streams/resolve`, `/api/subtitles`.
5. `TMDB_ENABLED=false` + `UPSTREAM_ENABLED=true` is covered by `server/test/aoneroom.test.js`.

## 4) How OnStream concepts map to this backend

(See `docs/ONSTREAM_CLIENT_STUDY.md` and `docs/API_INVENTORY.md` for evidence.)

| OnStream client concept | MoviesPro wiring |
|---|---|
| Aoneroom `wefeed-mobile-bff` catalog/detail/search/rec/trending | The authorized upstream provider covers the same product functions with OnStream-compatible paths/methods (no TMDB needed). The optional TMDB provider is an alternate catalog source when an operator prefers it. |
| `x-tr-signature` = `<ts>|2|HmacMD5hex(METHOD\npath)` + `host=moviebox.ph` | `UPSTREAM_SIGNING_ALGORITHM=hmac-md5`, `UPSTREAM_SIGNING_FORMAT=ts|2|hmac`, `UPSTREAM_HOST_PARAM=host`, `UPSTREAM_HOST_VALUE=moviebox.ph` (supply your own authorized secret) |
| `play-info[/v2]` + `resource` -> stream URLs (HLS/DASH/MP4) | `UPSTREAM_PATH_PLAY_INFO` / `UPSTREAM_PATH_RESOURCE` -> `streams.resolve` normalizes + ranks (HLS preferred, quality-targeted, health-weighted, deduped) |
| Captions (`get-stream-captions`/`get-ext-captions`/`get-local-captions`, `SubtitleDto`) | `UPSTREAM_PATH_CAPTIONS` -> `/api/subtitles` normalized to `{url,language,label,format,delayMs,headers}`; `/api/subtitles/convert` normalizes SRT->WebVTT |
| Resolver manifest + 15 JS resolvers behind AndroidResolverBridge | **Not wired/bundled for execution.** Inventory documented in `API_INVENTORY.md`. External agent may add a sandboxed resolver-runner only for resolvers/content the operator is authorized to use. |
| CDN media (`sacdn.hakunaymatata.com` manifests) | Served to the player via `/api/media/proxy` (Range passthrough) with host allowlist |
| Downloads | `/api/downloads` job + `/api/downloads/:id/file` Range transfer (allowlisted) |

## 5) Stream resolution flow (implemented)

1. Client calls `GET /api/streams/resolve?id=...&season=&episode=&quality=1080p&purpose=playback`.
2. Engine selects configured playback provider (generic upstream). Requires `UPSTREAM_PATH_PLAY_INFO` and/or `UPSTREAM_PATH_RESOURCE`.
3. Provider fetches upstream (signed/authorized per config), normalizes to stream candidates `{url,type,quality,headers,subtitles,drm}`.
4. Ranker scores: format (hls>dash>mp4) + quality match + subtitle availability + provider health; dedupes by url+quality.
5. Response returns `best` + ranked `streams[]`; each carries `proxyUrl` when proxy enabled.
6. Player uses `proxyUrl` (Range-capable). `/api/media/proxy` enforces host allowlist and forwards `Range`/`If-None-Match`.

## 6) Subtitle flow

1. `GET /api/subtitles?id=...` -> configured captions path, normalized tracks.
2. Or take `subtitles[]` embedded in a resolved stream.
3. Client may `POST /api/subtitles/convert` with an allowlisted caption URL to get WebVTT (SRT auto-converted).

## 7) Auth model (MoviesPro-native)

- Set `AUTH_SECRET` to a strong random value.
- `POST /api/auth/token` issues HS256 JWT (`sub`, `scopes`, `iat/exp`, 24h). Protect this endpoint at the edge (gateway/IP allowlist) in production; it is a dev/operator convenience.
- Playback/proxy/download/subtitle-list routes require `Authorization: Bearer <jwt>` when `AUTH_SECRET` is set.

## 8) Performance notes

- LRU-less TTL Map cache + single-flight dedupe collapses stampedes (`utils/cache.js`).
- Upstream fetch: per-request timeout + bounded retry (4xx fail-fast) + base-URL failover (`utils/http.js`).
- Media proxy streams bytes (no full buffering) and passes Range/206 for seeking & parallel download.
- Stream ranking is pure and deterministic (`engine/ranker.js`).

## 9) Security / compliance guardrails (must keep)

- No hardcoded third-party secrets, gateway keys, or private tokens.
- No OnStream/MovieBox client impersonation baked in; signing is generic and operator-supplied.
- Proxy/download restricted by host allowlist; methods limited to GET/HEAD for media.
- Do not add scraper code that bypasses DRM/paywalls or violates ToS/copyright.

## 10) Known gaps (for the external agent)

- No persistence (download jobs are in-memory; cache is in-memory).
- No TMDB->upstream identity mapping beyond passing `id/season/episode`.
- No resolver-script execution sandbox (by design; needs legal/authorization review).
- No rate limiting / CORS origin pinning / production TLS termination config.
- Node 18 works but emits an `lru-cache` engine warning from transitive tooling; prefer Node >=20.
