# OnStream client study (from RE evidence)

> Source: `../onstream-rev-review/reports/*` and `../onstream-rev-review/re_artifacts/*` (evidence-first, static RE). A fresh-start config request returned HTTP 200 with a 613-byte routing document; live downstream flow was not verified.

> Runtime-config evidence: on a fresh install, the native client initializes `last_winner` to `https://api.filmdoos.com`; it appends `GET /v2/client-config` to a normalized routing-service base. Ordinary signed BFF calls default separately to `api6.aoneroom.com`. The config callsite does not show a retry loop over the four separately documented Aoneroom hosts. The Filmdoos config request returned HTTP 200; two API6 searches returned HTTP 403, including the source-matched request without the filtered `host` query. This does not establish native failover or live catalog availability.

## 1) High-level architecture
- Android app `com.community.newroom` (OnStream v1.3.0, minSdk 24 / targetSdk 35).
- **Catalog/metadata**: OneRoom/Aoneroom `wefeed-mobile-bff` HTTP API, with `api6.aoneroom.com` as built-in primary and api4sg/api5/api4/api3 documented as alternate bases; use of those alternates for client-config retry is not established. Novelhub on `applet-api.aoneroom.com`. Filmdoos/MBX mirrors configured (`api.filmdoos.com`, `api.mbx1232026.com`). Analytics on `analytics.filmdoos.com`.
- **Playback**: AndroidX Media3/ExoPlayer (HLS `.m3u8`, DASH `.mpd`, MP4, RTMP/RTSP; FFmpeg ext decoders).
- **Two stream planes**:
  1. MovieBox-primary: signed Aoneroom `play-info[/v2]` + `subject-api/resource` -> streams on `sacdn.hakunaymatata.com` (authorized) / `macdn.aoneroom.com` (placeholder). Manifests like `index_web.mpd` / `local.m3u8`.
  2. Third-party resolvers: 15 bundled JS resolvers executed in a headless WebView at `https://resolver.local/` with `AndroidResolverBridge` (bridge API v14). They return stream URLs/headers/subtitles.
- **Subtitles**: Aoneroom caption endpoints (`get-stream-captions`, `get-ext-captions`, `caption-api/get-local-captions`) -> `SubtitleDto` -> `PlayerExternalSubtitleTrack`; plus resolver-provided VTT/captions; local subtitle files via FileProvider. Media3 parses WebVTT/SRT/TTML/CEA-608/708/tx3g.

## 2) Metadata API (catalog/details/search/recs/photos)
All under `/wefeed-mobile-bff/` (CONFIRMED from decompiled `AB.me`, `AB.t01`, `AB.rZ0`, `AB.IN`):
- `GET /wefeed-mobile-bff/subject-api/get?host=moviebox.ph&subjectId=...` (detail)
- `GET /wefeed-mobile-bff/subject-api/season-info?subjectId=...&host=moviebox.ph`
- `POST /wefeed-mobile-bff/subject-api/detail-rec` body `{subjectId,page,perPage=9}` (recommendations, server-side)
- `POST /wefeed-mobile-bff/subject-api/daily-movie-rec` `{page}`
- `POST /wefeed-mobile-bff/subject-api/trending/v2`
- `POST /wefeed-mobile-bff/subject-api/list`
- `POST /wefeed-mobile-bff/subject-api/search/v2`, `GET /search/suggest`, `GET /search-rank/v2`
- `GET /wefeed-mobile-bff/subject-api/bottom-tab`, `tab-operating` (bootstrap/session)
- `GET /wefeed-mobile-bff/sniff/config`

**Photos/images**: DTO fields (`posterImageUrl`, `backdropImageUrl`, `coversByContentId`, `nameImageUrl`, `heroImageUrl`, ...). CDN: `pbcdn.aoneroom.com` (artwork). `macdn.aoneroom.com` placeholder media host; `sacdn.hakunaymatata.com` authorized media.
**Recommendations**: server-side (`detail-rec`, `daily-movie-rec`, screen/row payloads). No client-side scoring.

## 3) Playback & subtitle APIs
- `GET /wefeed-mobile-bff/subject-api/play-info` and `/play-info/v2`
- `GET /wefeed-mobile-bff/subject-api/resource` and `resource-position/v2`
- Captions: `GET /wefeed-mobile-bff/subject-api/get-stream-captions?host&subjectId&streamId`, `get-ext-captions?host&subjectId&resourceId&episode`, `GET /wefeed-mobile-bff/caption-api/get-local-captions?subjectId&se&ep`
- Media manifests: `index_web.mpd` (DASH) / `local.m3u8` (HLS) on authorized CDN.

## 4) Auth / signing (as observed)
- `x-tr-signature = <ts>|2|HmacMD5hex(UPPER(METHOD)+"\n"+signedPath)` (Java `AB.me.j`, HmacMD5). Also a native sign path (`libmymoviebox.so`, HMAC-SHA256 / sign_core).
- Headers: `User-Agent: okhttp/4.12.0`, `X-Play-Mode`, `X-Family-Mode`, `X-Idle-Data`, `X-Client-Info`, `X-Client-Status`, `host=moviebox.ph`.
- Server-delivered runtime config may provide base_url/gateway_secret/client_information/user_agent/authorization_token (`ResolverMovieBoxRuntimeConfigurationDto`).
- **Security note:** real gateway secrets/keys exist in the original client; this repo does NOT bundle or use them. Configure only with credentials you are authorized to possess.

## 5) Resolver system (the "engine")
- Manifest: `/v2/resolvers/manifest?channel=stable` (sha256-pinned scripts, rollout/kill-switch, bridge api min/max).
- 15 providers (from bundled manifest v258): `moviebox, moviebox_shorttv, flixer(Aurora), bingr(Nova), 67movies(Orbit), reelshort(Comet), animepahe(Luna), youtube(Solstice), dramika, bollywood(Quasar), 9anime(Vega), netmirror(Nebula), cinecat(Pulsar), cinejoy(Orion), movy(Lyra)`.
- Bridge capabilities (v14): `requestAsync`, `requestStreamAsync`, `browserRequest*`, `cronetRequestAsync`, `rankServersAsync`, `assessCdnHostsAsync`, `movieBoxReplacementAsync`, session locks, `read/writePersistentValue`, `registerWebsiteSession`, `secureRandomBytes`, `emitResult/complete`, etc.
- Input identity: `new_ref {type: movie|tv|anime, tmdb}` (preferred) or legacy `ref`.
- Output: streams (url, type hls/dash/mp4, quality, headers) + optional subtitles + drm fields.

## 6) What MoviesPro implements
- A partial, config-driven **Aoneroom-compatible** adapter. Runtime `/api/bootstrap` requests only `/v2/client-config`; it does not reproduce OnStream's routing manager, embedded fallback, manifest/kill-switch flow, or tab/session bootstrap.
- Runtime-config mode maps supported search, suggest, detail, season-info, play-info v1, resource, and caption operations. Fresh-start config now returns HTTP 200 from Filmdoos; two signed searches at the separate API6 BFF base returned HTTP 403, including a source-matched request without the filtered `host` query. Live catalog/detail/playback behavior remains unverified.
- An optional TMDB metadata provider, plus stream-selection/ranking, subtitle normalization/conversion, Range proxy, and download code paths.
- A responsive preview UI is present under `client/`; local feeds remain preview data. No bundled gateway secrets or resolver-script execution.

See `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md` for the static source comparison and `docs/RUNTIME_CONFIG_VERIFICATION.md` for live-check and test boundaries.
