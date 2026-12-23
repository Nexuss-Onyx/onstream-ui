# OnStream client study (from RE evidence)

> Source: `/home/nexuss0781/Desktop/Nex/onstream-rev/reports/*` and `re_artifacts/*` (evidence-first, static RE). Runtime capture was blocked; see onstream report.

## 1) High-level architecture
- Android app `com.community.newroom` (OnStream v1.3.0, minSdk 24 / targetSdk 35).
- **Catalog/metadata**: OneRoom/Aoneroom `wefeed-mobile-bff` HTTP API (primary `https://api6.aoneroom.com`, failovers api4sg/api5/api4/api3). Novelhub on `applet-api.aoneroom.com`. Filmdoos/MBX mirrors configured (`api.filmdoos.com`, `api.mbx1232026.com`). Analytics on `analytics.filmdoos.com`.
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

## 6) What MoviesPro implements (backend only)
- A config-driven **Aoneroom-compatible** upstream provider so MoviesPro can run **without TMDB**, mirroring OnStream's own bootstrap (`/api/bootstrap` → tabs + `/v2/client-config`, `bottom-tab`, `tab-operating`, `manifest`) and signed `wefeed-mobile-bff` catalog/play-info/resource/caption calls when authorized credentials are supplied.
- An optional TMDB metadata provider (official API) as an alternate catalog source when an operator prefers it.
- A unified stream-selection/ranking layer (prefer HLS, higher resolution, healthy CDN), subtitle normalization/conversion, Range proxy and download jobs.
- No UI (design is handled separately). No bundled gateway secrets or scraper/resolver execution.

See `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md` for the exact cold-start chain and evidence.
