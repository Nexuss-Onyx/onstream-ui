# MoviesPro Backend Wiring and Verification Boundaries

This guide describes the Express API and its connected vanilla-JavaScript preview UI. It documents implementation wiring, not proof that a private upstream is currently available. The server fetches the routing document and keeps its values server-side; the observed config response is not a credential DTO.

The fresh-start Filmdoos `/v2/client-config` request returned HTTP 200 (613-byte routing document); two signed searches to the separate API6 BFF base returned HTTP 403. Local tests use loopback mocks; live catalog/detail/playback behavior remains unverified. See `docs/RUNTIME_CONFIG_VERIFICATION.md` for evidence and limits.

## 1) Runtime shape

```
client (your UI / external agent)
   -> MoviesPro REST API (Express, /api/*)
        -> runtime-config client (GET /v2/client-config; server memory only)
        -> cache (TTL + single-flight)
        -> provider: authorized-upstream (documented Aoneroom search/detail/playback operations)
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
- `server/src/providers/upstream.js` – partial authorized-upstream adapter (HTTP integration code; live service not verified)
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
| GET | `/api/bootstrap` | no | Startup: local tabs + runtime-config status; dynamic mode fetches only `/v2/client-config` (credentials redacted) |
| GET | `/api/catalog/trending` | no | trending (`mediaType`, `timeWindow`, `provider`, `page`); unsupported in runtime-config mode |
| GET | `/api/catalog/discover` | no | discover/filter (`mediaType,sortBy,genreId,year,withRating,page`); unsupported in runtime-config mode |
| GET | `/api/catalog/search` | no | search (`query` required, `mediaType,page`) |
| GET | `/api/catalog/detail/:id` | no | title detail; richer sections depend on the selected provider |
| GET | `/api/catalog/recommendations/:id` | no | recommendations; unsupported in runtime-config mode |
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
- signing (generic provider): `UPSTREAM_SIGNING_ALGORITHM=none|hmac-md5|hmac-sha256`, `UPSTREAM_SIGNING_SECRET`, `UPSTREAM_SIGNING_HEADER` (default `x-tr-signature`), `UPSTREAM_SIGNING_FORMAT=ts|2|hmac` (emits `<ms>|2|<hex>` of `UPPER(METHOD)\n<path>`). The source-shaped OnStream signer uses Base64-encoded HMAC-MD5 instead; see `docs/API_INVENTORY.md`.
- methods per operation: `UPSTREAM_METHOD_DISCOVER|TRENDING|SEARCH|DETAIL|RECOMMENDATIONS|PLAY_INFO|RESOURCE|CAPTIONS` (`GET` or `POST`; POST serializes extra vars as JSON body, matching Aoneroom)
- bootstrap: `UPSTREAM_RUNTIME_CONFIG_URL`, `UPSTREAM_TABS_FILE` (defaults to bundled `server/assets/appTab.json`), `UPSTREAM_PATH_CLIENT_CONFIG|BOTTOM_TAB|TAB_OPERATING|MANIFEST`
- path templates (placeholders `{id} {query} {page} {season} {episode} {streamId} {resourceId} {resolution}`):
  `UPSTREAM_PATH_DISCOVER|TRENDING|SEARCH|SUGGEST|DETAIL|SEASON_INFO|RECOMMENDATIONS|PLAY_INFO|RESOURCE|CAPTIONS` (pre-filled with OnStream-compatible Aoneroom paths in `.env.example`)

### Runtime-config mode (default)

- `UPSTREAM_RUNTIME_CONFIG_ENABLED=true` is the default. With `UPSTREAM_ENABLED=false` and no manual base URL, the first `/api/bootstrap` request fetches `GET https://api.filmdoos.com/v2/client-config`, the APK’s fresh-start `last_winner` fallback. `UPSTREAM_RUNTIME_CONFIG_URL` may override that endpoint only with an approved HTTPS config host and the `/v2/client-config` path. The separate ordinary BFF default is `https://api6.aoneroom.com`.
- The observed 613-byte response was a routing document; it did not verify that gateway secrets, client information, or an authorization token were supplied. The server keeps normalized config in memory (success cache: 5 minutes; failed-attempt backoff: 30 seconds). `/api/bootstrap` and `/api/providers` expose only readiness and boolean metadata, never config values.
- Bootstrap does not fetch bottom-tab, tab-operating, resolver manifest, or playback data. These are not inferred from the config response. User actions can invoke only the documented runtime operations: search, suggest, detail, season-info, play-info, resource, and stream captions.
- Runtime mode deliberately does not enable discover/list, trending, or recommendations because their request contracts are incomplete in the reviewed source. The UI labels home/discover content as local preview. A loaded config only enables supported live-request attempts; it is not an upstream health check. Playback is attempted only for live catalog results, and only native HLS or MP4 can play in this browser preview.
- Do not copy APK credentials into environment variables or the repository. Disable runtime mode with `UPSTREAM_RUNTIME_CONFIG_ENABLED=false` to use only an operator-configured provider.

### No-TMDB (OnStream-style) profile
OnStream does **not** use TMDB for its catalog/playback (see `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md`). To mirror that:
1. Set `TMDB_ENABLED=false` (no TMDB key needed).
2. For dynamic mode, leave `UPSTREAM_ENABLED=false` and keep the default `UPSTREAM_RUNTIME_CONFIG_ENABLED=true`; no user-entered API variables are needed. The page calls `/api/bootstrap`, then can attempt supported search/detail/playback requests when used. A successful config fetch would not by itself verify those later requests.
3. For a separately authorized manual provider, set `UPSTREAM_ENABLED=true` and configure its approved base URL and credentials; set runtime mode false if you do not want the runtime config fetch. Keep the documented path templates and methods from `.env.example`.
4. The local tests use loopback mocks; they do not call private upstream APIs or prove live end-to-end operation.

## 4) How OnStream concepts map to this backend

(See `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md` and `docs/ONSTREAM_API_INTEGRATION_INVENTORY.md` for source-backed evidence and contract gaps.)

| OnStream client concept | MoviesPro wiring |
|---|---|
| Aoneroom `wefeed-mobile-bff` catalog/detail/search/rec/trending | Runtime mode wires documented search/detail/playback operations; discover, trending, and recommendations remain unsupported there. The manual authorized-upstream profile and optional TMDB provider have their own configured capabilities. |
| `x-tr-signature` = `<ts>|2|HmacMD5hex(METHOD\npath)` + `host=moviebox.ph` | `UPSTREAM_SIGNING_ALGORITHM=hmac-md5`, `UPSTREAM_SIGNING_FORMAT=ts|2|hmac`, `UPSTREAM_HOST_PARAM=host`, `UPSTREAM_HOST_VALUE=moviebox.ph` (supply your own authorized secret) |
| `play-info[/v2]` + `resource` -> stream URLs (HLS/DASH/MP4) | `UPSTREAM_PATH_PLAY_INFO` / `UPSTREAM_PATH_RESOURCE` -> `streams.resolve` normalizes + ranks (HLS preferred, quality-targeted, health-weighted, deduped) |
| Captions (`get-stream-captions`/`get-ext-captions`/`get-local-captions`, `SubtitleDto`) | `UPSTREAM_PATH_CAPTIONS` -> `/api/subtitles` normalized to `{url,language,label,format,delayMs,headers}`; `/api/subtitles/convert` normalizes SRT->WebVTT |
| Resolver manifest + 15 JS resolvers behind AndroidResolverBridge | **Not wired/bundled for execution.** See `docs/ONSTREAM_API_INTEGRATION_INVENTORY.md`; execution remains out of scope. |
| CDN media (`sacdn.hakunaymatata.com` manifests) | Served to the player via `/api/media/proxy` (Range passthrough) with host allowlist |
| Downloads | `/api/downloads` job + `/api/downloads/:id/file` Range transfer (allowlisted) |

## 5) Stream resolution flow (local code path; live service not verified)

1. Client calls `GET /api/streams/resolve?id=...&season=&episode=&quality=1080p&purpose=playback`.
2. Engine selects the configured playback provider (generic upstream). This code path requires `UPSTREAM_PATH_PLAY_INFO` and/or `UPSTREAM_PATH_RESOURCE`; it has not been verified against a live Aoneroom response.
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
- Upstream fetch: per-request timeout + bounded retry (4xx fail-fast) + base-URL failover for configured multi-base providers (`utils/http.js`). Default runtime-config mode uses the returned base URL as a single base; it does not reproduce the native routing manager or claim client-config failover.
- Media proxy streams bytes (no full buffering) and passes Range/206 for seeking & parallel download.
- Stream ranking is pure and deterministic (`engine/ranker.js`).

## 9) Security / compliance guardrails (must keep)

- No APK credentials, gateway keys, or private tokens are hardcoded. Runtime config values are fetched server-side, used only for supported requests, and never sent to the browser.
- Configure only provider access you are authorized to use. Runtime-mode signing is generated from the fetched gateway secret; do not log, persist, or expose that value.
- Proxy/download restricted by host allowlist; methods limited to GET/HEAD for media.
- Do not add scraper code that bypasses DRM/paywalls or violates ToS/copyright.

## 10) Known gaps

- No persistence (download jobs are in-memory; cache is in-memory).
- No TMDB->upstream identity mapping beyond passing `id/season/episode`.
- Runtime mode has no live home/discover/trending/recommendations feed; those remain local preview content.
- The fresh-start Filmdoos `/v2/client-config` fetch returned HTTP 200, but two signed searches to the separate API6 BFF default returned HTTP 403; detail/playback remain unverified. See `docs/RUNTIME_CONFIG_VERIFICATION.md`.
- The browser preview does not implement a full account-token flow; when `AUTH_SECRET` is configured, protected playback routes require a separately integrated bearer token.
- No resolver-script execution sandbox (by design; needs legal/authorization review).
- No rate limiting / CORS origin pinning / production TLS termination config.
- Node 18 works but emits an `lru-cache` engine warning from transitive tooling; prefer Node >=20.
