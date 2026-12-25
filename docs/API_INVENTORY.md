# OnStream Client API Inventory (evidence-backed)

> Extracted from `../onstream-rev-review/` (static RE, 2026-12-21). Status labels: **CONFIRMED** (code/artifact), **INFERRED** (code-shape/strong implication), **DISPROVEN**, **BLOCKED** (no successful runtime verification).
> Source of truth: `../onstream-rev-review/reports/FINAL_RE_REPORT.md`, `METADATA_PLATFORM_FINDINGS.md`, `STREAMING_AND_SUBTITLE_FINDINGS.md`, `RESOLVER_PROVIDERS.md`, `CRYPTO_LAYERS.md`, `re_artifacts/jadx/snippets/dex_endpoint_evidence.txt`, `re_artifacts/meta/endpoint_strings.txt`, `re_artifacts/decoded/assets/resolvers/*`.
> Previous authorized host-by-host GET probes of `/v2/client-config` returned HTTP 404 on the built-in primary and four separately documented Aoneroom hosts. This is not evidence that the native client retries those hosts during config retrieval.

## App identity
- Package: `com.community.newroom` (OnStream v1.3.0, `os.3.0.15.5000.03`, minSdk 24 / targetSdk 35).
- APK SHA-256: `7606d3b365b7f55adc6c8f399a5d9debb24e46668cd828211de4fe6aaa7adcba`.
- Stack: Kotlin/Compose + OkHttp/Retrofit-style DTOs + AndroidX Media3 (ExoPlayer) + native `libmymoviebox.so` / `libmedia3ext.so` + 15 bundled JS resolvers in headless WebView.

## Documented base hosts (static evidence; config failover not established)

| Host | Role | Evidence |
|---|---|---|
| `https://api6.aoneroom.com` | Built-in primary base (`AB.me.A`); runtime request base is obtained through a routing service | `AB_me.java:112,3586-3619` |
| `https://api4sg.aoneroom.com`, `https://api5.aoneroom.com`, `https://api4.aoneroom.com`, `https://api3.aoneroom.com` | Separately documented alternate catalog bases; the client-config callsite does not show iteration over them | `AB_He.java:13` (`a` list), `AB_me.java:1090-1105` |
| `https://applet-api.aoneroom.com` | Novelhub/applet base (`AB.me.B`) | `AB_me.java:112` |
| `https://api.filmdoos.com` (+ `test-api.filmdoos.com`) | Mirror/gated allowlist + replacement/feedback | `AB_gu.java`, `AB_me.java:116/3074/3697` |
| `https://api.mbx1232026.com` (+ test) | Additional configured API base | `MovieBoxApplication.java:257,539`, `AB/fs,b00,hI` |
| `https://analytics.filmdoos.com` | Analytics/telemetry | endpoint strings |
| `https://sacdn.hakunaymatata.com` | Authorized media CDN (HLS/DASH/MP4) | `AB_Kd.java`, `moviebox.js` |
| `https://macdn.aoneroom.com` | Placeholder media host (scored lower/excluded) | `AB_Kd.java` |
| `https://pbcdn.aoneroom.com` | Artwork/image CDN | `appTab.json`, endpoint strings |
| `https://resolver.local/` | Local WebView resolver origin | `AB_Ql2.java` |

The native client builds `GET /v2/client-config` by appending that path to a normalized base returned by the routing service (`AB_me.java:1090-1105,3586-3619`). Static evidence does not establish the exact runtime host, request cadence, or config-path retry sequence. This request is distinct from signed `/wefeed-mobile-bff/*` calls.

## Auth / signing / headers (CONFIRMED — mechanism; secret values NOT reproduced)

| Item | Value / mechanism | Evidence |
|---|---|---|
| Signed BFF request signature (Java) | `x-tr-signature = <unix_ms>|2|HmacMD5hex(UPPER(METHOD) + "\n" + signedPath)`; do not generalize this to client-config | `AB_me.java:1718-1781` (`Mac.getInstance("HmacMD5")`) |
| Native signing | `libmymoviebox.so` exports `Java_com_community_newroom_MyMovieBox_nativeSign` (HMAC-SHA256 / sign_core observed) | `reports/CRYPTO_LAYERS.md` #2, native strings |
| Observed common headers | `User-Agent: okhttp/4.12.0`, `X-Play-Mode`, `X-Family-Mode`, `X-Idle-Data`, `X-Client-Info`, `X-Client-Status` on signed BFF requests; not established for client-config | `AB_me.java` header construction |
| Host selector | `host=moviebox.ph` (query/header param on subject-api calls) | `AB_t01.java`, `AB_IN.java`, `AB_rZ0.java` |
| Bearer/token | Server-delivered runtime config may provide `authorization_token` / gateway secret / client info (`ResolverMovieBoxRuntimeConfigurationDto`) | `CRYPTO_LAYERS.md` #4, resolver DTO strings |
| Client-config path | `GET /v2/client-config`, appended to the routing service's normalized base; the last authorized probe returned 404 | `AB_me.java:1090-1105,3586-3619` |
| Analytics token | `POST https://analytics.filmdoos.com/v1/tokens/issue`, batch `POST /v1/events/batch` | endpoint strings |

**Security note:** the real MovieBox gateway secret and native signing material exist in the original client binaries/artifacts but are **not bundled** in MoviesPro. The MoviesPro backend exposes configurable signing parameters (`UPSTREAM_SIGNING_ALGORITHM/SECRET/HEADER/FORMAT`) for an authorized operator. These local adapter settings are not evidence of a live Aoneroom response or successful signing against the service.

## Catalog / metadata / discovery / recommendation endpoints (CONFIRMED)

All under `/wefeed-mobile-bff/` (Aoneroom). `host=moviebox.ph` used by subject-api calls.

| Method | Path | Purpose | Key params/body | Evidence |
|---|---|---|---|---|
| GET | `/wefeed-mobile-bff/subject-api/get` | Title detail | `subjectId`, `host=moviebox.ph` | `AB_rZ0.java:204` |
| GET | `/wefeed-mobile-bff/subject-api/season-info` | Season/episode info | `subjectId`, `host` | `AB_rZ0.java:50` |
| POST | `/wefeed-mobile-bff/subject-api/detail-rec` | Detail recommendations (server-side) | body `DetailRecommendationRequestDto(subjectId,page,perPage=9)` | `AB_IN.java` case 1, `AB_QU.java` |
| POST | `/wefeed-mobile-bff/subject-api/daily-movie-rec` | Daily movie recommendations | body `DailyMovieRecommendationRequestDto(page)` | `AB_t01.java:3223`, `AB_kK` |
| POST | `/wefeed-mobile-bff/subject-api/trending/v2` | Trending | (POST) | `AB_t01.java:1610` |
| POST | `/wefeed-mobile-bff/subject-api/list` | Category/listing | (POST) | `AB_me.java:2321` |
| POST | `/wefeed-mobile-bff/subject-api/search/v2` | Search | `host=moviebox.ph` query + body DTO `AB.Zx0` | `AB_t01.java:2798` |
| GET | `/wefeed-mobile-bff/subject-api/search/suggest` | Search suggest | `host, keyword, limit` | `AB_t01.java:3010` |
| GET | `/wefeed-mobile-bff/subject-api/search-rank/v2` | Search rank | `everyoneSearch=1&room=1` | `AB_t01.java:713` |
| POST | `/wefeed-mobile-bff/subject-api/genre-top` | Genre top | body DTO `AB.Pi0` | `AB_t01.java:3658` |
| GET | `/wefeed-mobile-bff/tab/ranking-list` | Ranking list | tab params | `AB_t01.java:4713` |
| GET | `/wefeed-mobile-bff/subject-api/filter-items` | Filter items | `host, tabId, filterItemVer=v3` | `AB_me.java:3237` |
| GET | `/wefeed-mobile-bff/subject-api/staff-subject-list` | Staff filmography | `host, staffId` | `AB_t01.java:1050` |
| GET | `/wefeed-mobile-bff/subject-api/staff-info` | Staff info | `staffId, host` | `AB_t01.java:1123` |
| GET | `/wefeed-mobile-bff/subject-api/season-info` | Season/episode info | `subjectId, host` | `AB_rZ0.java:50` |
| GET | `/wefeed-mobile-bff/playlist/content`, `/post/get`, `/post/list/immersive/v2` | Playlists/community posts | — | `AB_t01.java:4293,4559,4612` |
| GET/POST | `/wefeed-mobile-bff/shorts/mini-list`, `/shorts/get-info`, `/shorts/most-trending` | ShortTV | `subjectId, host, ...` | `AB_t01.java:828,883,946` |
| GET | `/wefeed-mobile-bff/subject-api/bottom-tab` | Bootstrap/tab config | — | `AB_t01.java:1552` |
| GET | `/wefeed-mobile-bff/tab-operating` | Bootstrap/session operating config | — | `AB_t01.java`, `AB_gu` allowlist |
| GET | `/wefeed-mobile-bff/sniff/config` | Sniff/resource config | — | `AB_me.java:3329` |
| POST | `/wefeed-applet-bff/novelhub/recomend/content-list` | Novelhub recommendations | — | endpoint strings (call site INFERRED) |
| GET | `/wefeed-mobile-bff/subject-api/discover/*` (UI routes present) | Discover/category UI | `detailId` route | `AB_jg.java` (INFERRED mapping) |

## Playback / resource / subtitle endpoints (CONFIRMED)

| Method | Path | Purpose | Key params | Evidence |
|---|---|---|---|---|
| GET | `/wefeed-mobile-bff/subject-api/play-info` | Playback info (v1) | subject/stream identity | `AB_me.java:2389` |
| GET | `/wefeed-mobile-bff/subject-api/play-info/v2` | Playback info (v2) | subject/stream identity | `AB_me.java:2391` |
| GET | `/wefeed-mobile-bff/subject-api/resource` | Resource/stream list | subject/resource params | `AB_me.java:2682` |
| GET | `/wefeed-mobile-bff/subject-api/resource-position/v2` | Resource position | — | `AB_me.java:2541` |
| GET | `/wefeed-mobile-bff/subject-api/get-stream-captions` | Stream captions | `host, subjectId, streamId` | `AB_t01.java:1267` |
| GET | `/wefeed-mobile-bff/subject-api/get-ext-captions` | External captions | `host, subjectId, resourceId, episode` | `AB_t01.java:3606` |
| GET | `/wefeed-mobile-bff/caption-api/get-local-captions` | Localized captions | `subjectId, se, ep` | `AB_me.java:2213` |

Media manifests/formats (CONFIRMED): HLS `.m3u8` (`local.m3u8`), DASH `.mpd` (`index_web.mpd`), direct MP4; RTMP/RTSP also supported by player stack. CDN scoring prefers `sacdn.hakunaymatata.com` over `macdn.aoneroom.com`.

## Resolver/control plane endpoints (CONFIRMED)

| Method | Path | Purpose | Evidence |
|---|---|---|---|
| GET | `/v2/client-config` | Client/runtime config | `AB_me.java:1103` |
| GET | `/v2/resolvers/manifest?channel=stable` | Resolver manifest (sha256-pinned scripts, rollout) | `AB_me.java:1406`, `AB_Rd.java` |
| GET | `/v2/resolvers/killswitch` | Resolver kill switch | `AB_me.java:1289` |

## Resolver providers (bundled, manifest v258, 15 providers) (CONFIRMED)

| id (display) | kind | version | capabilities (manifest/code) |
|---|---|---:|---|
| `moviebox` (MovieBox) | script, primary | 2.5.48 | subject-id input, play-info/resource, captions, no server list |
| `moviebox_shorttv` (MovieBox ShortTV) | script | 1.0.2 | short-TV subject/resource endpoints |
| `flixer` (Aurora) | script | 4.3.18 | TMDB identity, WASM decode, server catalog |
| `bingr` (Nova) | script | 4.1.2 | TMDB identity, multi-server |
| `67movies` (Orbit) | script | 3.0.31 | TMDB identity, static server catalog, embed decoders |
| `reelshort` (Comet) | script | 1.0.7 | reelshort book/chapter |
| `animepahe` (Luna) | script | 1.5.3 | anime series URL/episode |
| `youtube` (Solstice) | script | 1.0.40 | video id, manifests/MP4, session/binary envelope |
| `dramika` (Dramika) | script | 1.0.4 | dramika URL -> embed hosts |
| `bollywood` (Quasar) | script | 1.0.4 | picashow API source |
| `9anime` (Vega) | script | 1.0.4 | anikoto/megaplay, AES-enc source |
| `netmirror` (Nebula) | script | 2.1.3 | nf/pv/hs/nr catalogue/video id, CF challenge handling |
| `cinecat` (Pulsar) | script | 2.3.3 | TMDB identity, in-browser scraper engine |
| `cinejoy` (Orion) | script | 2.2.6 | TMDB identity, wing.st + crush.wasm sealed payload |
| `movy` (Lyra) | script | 1.0.17 | TMDB identity, wecollege sealed mvm1 payload |

Resolver I/O contract (CONFIRMED): `resolve` / `listServers` / `prepare_session` / `media_response`; `new_ref {type: movie|tv|anime, tmdb}` preferred; output streams `{url,type,quality,headers,subtitles,drm}`. Bridge: `AndroidResolverBridge` (v14) with request/browser/cronet/session/persistent storage/secure-random/emitResult APIs.

## DTO / data model notes (CONFIRMED names)

- `SubjectDetailDto` / subject detail fields: poster/backdrop/cover/name/hero image URLs, genres, rating, duration, seasons/episodes.
- `SubtitleDto(id, languageCode, languageName, url, size, delayMilliseconds)`.
- `PlayerExternalSubtitleTrack(identifier, languageCode, languageName, url, delayMilliseconds, timingKey, requestHeaders)`.
- `ResolverExecutionStreamDto` / `PlaybackStreamDto` (url/headers/subtitles/drm) → Media3 `MediaItem`.
- `DetailRecommendationRequestDto(subjectId,page,perPage)`, `DailyMovieRecommendationRequestDto(page)`.

## Gaps / blocked

- No successful runtime-config payload or downstream live flow was captured. The last authorized config-path probe returned 404 on five documented hosts; exact host selection, dynamic token issuance, and runtime failover order remain unverified. See `../onstream-rev-review/reports/RUNTIME_CAPTURE_GUIDE.md` for the static/runtime evidence boundary.
- Some resolver internals depend on remote JS/WASM/assets (pinned) or obfuscated host behavior; documented from bundled code only.
- MoviesPro does **not** reproduce proprietary secrets/certificates; authorized operators must supply credentials.
