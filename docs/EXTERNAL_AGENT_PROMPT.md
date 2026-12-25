# External Agent Handoff Prompt (MoviesPro) — Complete OnStream Coverage

Copy/paste the entire prompt below to the external agent. The repo docs and `../onstream-rev-review/` contain the implementation and source evidence; distinguish local mock tests from live upstream verification.

---

## PROMPT START

You are working in `/home/nexuss0781/Desktop/Nex/MoviesPro`.

**Role & scope:** The MoviesPro backend API, provider wiring, UI, docs, and tests are implemented; the automated tests use local loopback/mock upstreams. Direct probes of the documented `/v2/client-config` path on the built-in primary and four separately documented Aoneroom hosts each returned HTTP 404; this does not establish a native client retry sequence, and live backend end-to-end behavior is **not verified**. Your job is to continue the requested UI/client integration and correct documented gaps without overstating live results. **Do not redesign the backend contract.** Do not bundle any proprietary secrets, tokens, or scraper/resolver scripts.

The user's product goal: a MoviesPro app that approaches the OnStream user experience without asking end users to configure TMDB. This is the product goal, not a claim that the current adapter already provides all feeds, playback, or live service availability.

---

## 1. Read first (source of truth, in order)

Inside `MoviesPro`:
1. `README.md`
2. `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md` — static OnStream runtime-config evidence and the current MoviesPro comparison
3. `docs/BACKEND_WIRING.md` — backend contract, config, flows, known gaps
4. `docs/API_INVENTORY.md` — evidence-backed OnStream endpoint inventory, hosts, headers, DTOs, resolver roster
5. `docs/ONSTREAM_CLIENT_STUDY.md` — architecture study
6. `openapi.json` — machine-readable API contract
7. `server/.env.example`, `server/src/api/routes.js`, `server/src/config.js`, `server/src/providers/upstream.js`
8. Tests: `server/test/smoke.test.js`, `server/test/aoneroom.test.js`

Read-only RE evidence (do not modify): `../onstream-rev-review/reports/FINAL_RE_REPORT.md`, `METADATA_PLATFORM_FINDINGS.md`, `STREAMING_AND_SUBTITLE_FINDINGS.md`, `RESOLVER_PROVIDERS.md`, `CRYPTO_LAYERS.md`, `SECURITY_RATING.md`, `RUNTIME_CAPTURE_GUIDE.md`, `VERIFICATION_CHECKLIST.md`, `EVIDENCE_INDEX.md`, and `../onstream-rev-review/re_artifacts/jadx/snippets/dex_endpoint_evidence.txt`.

**Evidence labels** used throughout RE docs: `CONFIRMED` (file/binary evidence), `INFERRED` (strong circumstantial), `DISPROVEN`, `BLOCKED` (runtime capture unavailable). Never present an `INFERRED`/`BLOCKED` claim as a verified live behavior.

---

## 2. Complete OnStream technical brief (what you are mirroring)

### 2.1 Target identity & status
- App: `OnStream v1.3.0 Dec 2026`, package `com.community.newroom`, versionName `os.3.0.15.5000.03`, versionCode `50050003`, minSdk 24 / targetSdk 35, 26 permissions.
- APK SHA-256: `7606d3b365b7f55adc6c8f399a5d9debb24e46668cd828211de4fe6aaa7adcba` (verified in `../onstream-rev-review/re_artifacts/meta/apk.sha256`).
- Source analysis is static. Previous authorized direct probes of `/v2/client-config` at the built-in primary and four separately documented hosts each returned HTTP 404; this was not a captured native failover sequence. No successful config payload, runtime traffic capture, token issuance, or live downstream flow was verified; exact host selection and failover order remain unknown. Do not retry private endpoints without fresh authorization or fabricate runtime data.
- Security rating from RE: **4/10 (weak)** — hardcoded shared gateway secret in DEX + resolver JS, additional provider keys in scripts, exported `PlaybackHandoffService`, WebView JS bridge, no app-level cert pinning (INFERRED). Offsets: SHA-256 script/WASM pinning, kill-switch, log/URL redaction, targetSdk 35.

### 2.2 Runtime-config and no-TMDB source evidence (static; not a verified cold-start sequence)
Static analysis found no app-side TMDB catalog API call in the inspected native-client code. It identifies Aoneroom `wefeed-mobile-bff` callsites for catalog and playback, but this does not establish that every feature or endpoint is live, or that all requests happen on every cold start.

| Step | Client action | Evidence (`../onstream-rev-review/`) |
|---|---|---|
| 1 | Bundled `assets/appTab.json` → `movie_catalog_cache` offline fallback: `bottomTabs` (`HOME`, `NOVEL`, `Fight Zone`, `DOWNLOADS`, `ME`) + 16 `subTabs` with `tabId`/`tabCode` (Trending=1, Movie=2, TV=5, Anime=8, ShortTV=13, Kids=23, Football=33, …) and `pbcdn.aoneroom.com` icons | `MovieBoxApplication.java:789`, `re_artifacts/decoded/assets/appTab.json` |
| 2 | Builds `GET /v2/client-config` by appending the path to a normalized base returned by a routing service. `api6.aoneroom.com` is the built-in primary; the callsite does not show a config-host fallback loop. DTO fields include `base_url`, `gateway_secret`, `client_information`, `user_agent`, and optional `authorization_token`. | `AB_me.java:1090-1105,3586-3619`, `AB_xF1.java:14-20`, `MovieBoxApplication.java:495-503,625-656` |
| 3 | Native source includes a built-in fallback configuration, but its credential values are redacted and must never be copied or used in MoviesPro. | `AB_me.java:112,120-125`, `AB_aM.java:524-527` |
| 4 | Resolver manifest and kill-switch operations are separate from client-config. Static source shows them, but does not prove that every request occurs on each cold start. | `AB_me.java:1406,1289`, `AB_Rd.java`, `AB_iF1.java`, `AB_Ce0.java`, `MovieBoxApplication.java:663` |
| 5 | Bottom-tab and tab-operating callsites exist as separate API operations; invocation timing depends on the app/resolver path and is not established as a universal bootstrap sequence. | `AB_t01.java:1552,3783`, `AB_gu.java:79,86`, `moviebox.js:17-18` |
| 6 | The signed BFF request builder constructs `x-tr-signature` and common client headers for its signed request path. Do not generalize this to the separate client-config call. | `AB_me.java:1718-1781`, `AB_me.java:58-60`, `AB_t01.java` |
| 7 | Native alternate signing path: `libmymoviebox.so` JNI `MyMovieBox.nativeSign(method,path,query,bodySha256,timestamp)` → `sign_core` / `hmac_sha256`; Java caller `AB.Fp1.b` | `CRYPTO_LAYERS.md` #2, `AB_Fp1.java`, `native_symbols_mymoviebox_arm64.txt` |

**Where TMDB actually appears:** only as a shared identity key inside third-party resolver scripts (`new_ref = {type: movie|tv|anime, tmdb: <id>}` for `cinejoy, bingr, flixer, 67movies, movy, cinecat`; anime → `bingr`). `cinecat.js:202` calls `api.themoviedb.org/3` with an embedded read key; `67movies.js:2752` uses a TMDB-compatible mirror `db.speedracelight.com/3`. The **moviebox / moviebox_shorttv primary stream plane uses Aoneroom `subjectId` matching `^7\d{9}$` (`AB.me.P/Q`), not TMDB ids.** How the app derives a `tmdb` id for third-party resolvers from Aoneroom data is `INFERRED/BLOCKED` and is not needed for catalog or MovieBox-primary playback.

### 2.3 Hosts & roles (CONFIRMED)
| Host | Role |
|---|---|
| `https://api6.aoneroom.com` | Primary catalog/API base (`AB.me.A`) |
| `api4sg / api5 / api4 / api3.aoneroom.com` | Failover catalog bases (`AB_He.java:13`) |
| `https://applet-api.aoneroom.com` | Novelhub/applet base (`AB.me.B`) |
| `https://api.filmdoos.com` (+ `test-api`), `https://api.mbx1232026.com` (+ test) | Configured mirrors/gates, replacement API, feedback, account/membership, HLS manifest paths (mirror failover order `INFERRED`) |
| `https://analytics.filmdoos.com` | Telemetry (`/v1/tokens/issue`, `/v1/events/batch`) |
| `https://pbcdn.aoneroom.com` | Artwork/posters/tab icons (DTO image fields) |
| `https://sacdn.hakunaymatata.com` | Authorized media CDN (HLS/DASH/MP4) |
| `https://macdn.aoneroom.com` | Placeholder media host (excluded/low score in CDN scoring) |
| `https://resolver.local/` (+ `https://flixer.gd/`) | Headless WebView resolver origins |

### 2.4 Catalog, detail, photos, recommendations (all Aoneroom `wefeed-mobile-bff`, CONFIRMED)
| Method | Endpoint | Purpose / key params |
|---|---|---|
| GET | `/subject-api/get?host=moviebox.ph&subjectId=…&se=0` | Detail (`SubjectDetailDto`) — `posterImageUrl`, `posterImageThumbnail`, `backdropImageUrl`, `coverImageUrl`, `coversByContentId`, `nameImageUrl`, `heroImageUrl`, genres, rating, duration, seasons/episodes |
| GET | `/subject-api/season-info?subjectId=…&host=…` | Seasons/episodes |
| GET | `/subject-api/staff-subject-list`, `/staff-info` | Cast/crew & filmography (`staffId`) |
| POST | `/subject-api/list?host=moviebox.ph` | Category/listing |
| POST | `/subject-api/trending/v2` | Trending |
| POST | `/subject-api/search/v2?host=moviebox.ph` | Search, body DTO `AB.Zx0` |
| GET | `/subject-api/search/suggest?host&keyword&limit` | Search suggest |
| GET | `/subject-api/search-rank/v2?everyoneSearch=1&room=1` | Search rank |
| POST | `/subject-api/genre-top` | Genre top (body `AB.Pi0`) |
| GET | `/tab/ranking-list`, `/subject-api/filter-items?host&tabId&filterItemVer=v3` | Ranking & discover filters |
| POST | `/subject-api/detail-rec` | Server-side recommendations `{subjectId, page, perPage=9}` |
| POST | `/subject-api/daily-movie-rec` | Daily recommendations `{page}` |
| GET | `/subject-api/bottom-tab`, `/tab-operating`, `/sniff/config` | Bootstrap / session / resource config |
| GET/POST | `/shorts/mini-list`, `/shorts/get-info`, `/shorts/most-trending` | ShortTV |
| GET | `/playlist/content`, `/post/get`, `/post/list/immersive/v2` | Playlists/community |
| POST | `/wefeed-applet-bff/novelhub/recomend/content-list` | Novelhub recommendations (call site `INFERRED`) |

UI navigation routes in the app (`AB_jg.java`): `player_stream_detail?subjectId=...`, `home_category`, `list_category_all`, `detail_more_details?subjectId=...`. **Recommendations are server-side** — there is no local similarity algorithm in the DEX. Image fallback generator: `https://picsum.photos/seed/<seed>/300/450` (`AB_vm1.java:1280`), image transformer `AB.gi1`.

### 2.5 Playback & subtitles (CONFIRMED)
- Player: **AndroidX Media3/ExoPlayer** — HLS `.m3u8`, DASH `.mpd`, direct MP4, RTMP/RTSP, hardware codecs + FFmpeg software decoders (`libmedia3ext.so` / nextlib, `libavcodec/libavutil/libswresample/libswscale.so`, AV1/FLAC/OPUS/IAMF/MPEGH).
- **Plane 1 — MovieBox-primary:** `GET /subject-api/play-info`, `/play-info/v2`, `/subject-api/resource`, `/resource-position/v2` → HLS `local.m3u8` / DASH `index_web.mpd` on `sacdn.hakunaymatata.com` (up to 8 streams; type inferred from URL suffix in `moviebox.js:25-28,2306-2307`); `AB_Kd.java` scores CDN hosts. Stream descriptors handed to playback via exported foreground `PlaybackHandoffService` (also binder interface `com.moviebox.bridge.IPlaybackClient`, transact code 2) + `SubtitleFileProvider` (authority `<pkg>.subtitlefileprovider`, `grantUriPermission`).
- **Plane 2 — Third-party resolvers:** 15 hash-pinned JS providers in a headless WebView with `addJavascriptInterface(bridge, "AndroidResolverBridge")`, bridge API v14, result cap 256 KiB. Operations `resolve`, `listServers` (`server_catalog`), `prepare_session`, `media_response` (`handleMediaResponse`); bootstrap in `AB.am2` defines `resolverCapabilities` (`supportsSeparateAudio: true`). All network I/O through bridge methods (`requestAsync`, `requestStreamAsync`, `browserRequestAsync`, `browserRequestStreamAsync`, `cronetRequestAsync`, `rankServersAsync`, `recordServerResult`, `assessCdnHostsAsync`, `movieBoxReplacementAsync`, `acquireSessionLockAsync`/`releaseSessionLock`, `read/writePersistentValue`, `registerWebsiteSession`, `secureRandomBytes`, `emitResult`/`complete`).
- **Subtitles:** `GET /subject-api/get-stream-captions?host&subjectId&streamId`, `/get-ext-captions?host&subjectId&resourceId&episode`, `GET /caption-api/get-local-captions?subjectId&se&ep` → `SubtitleDto(id, languageCode, languageName, url, size, delayMilliseconds)` → `PlayerExternalSubtitleTrack(identifier, languageCode, languageName, url, delayMilliseconds, timingKey, requestHeaders)` → Media3 `externalSubtitleCues`. Media3 parses WebVTT/SRT/ASS/TTML/CEA-608/708/tx3g/DVB/PGS-style; encrypted-subtitle samples require key+IV (flag `0x40000000`, `AB_Hb2.java:585-596`); `shouldSuppressNativeSubtitles` preference; timing corrections persisted as `DataStoreSubtitleTimingRepository.SubtitleTimingRecord`; signed URLs redact `token`, `key-pair-id`, `x-amz-*`, `x-goog-*` before logging (`AB_L32.java`).
- **DRM:** ClearKey/Widevine `<ContentProtection>` parsers exist in Media3 (`LAB/tK`, `LAB/rj0`, `LAB/Un0`), and mbridge ad SDK ships its own Widevine-capable ExoPlayer for ads. Active main-playback DRM: `INFERRED: none` (resolvers emit plaintext DRM-free HLS).

### 2.6 All 15 resolver providers (manifest v258, `RESOLVER_PROVIDERS.md`, CONFIRMED)
Priority order: `moviebox, flixer, 67movies, cinejoy, movy, netmirror, animepahe, youtube`, then the rest.

| id (alias) | Identity input | Metadata / server source | Stream formats | Subtitles |
|---|---|---|---|---|
| `moviebox` (—) | `resource_subject_id` or numeric `ref`, `subject_type=2` for series, `season`/`episode` | Aoneroom `subject-api/*`, `play-info[/v2]`, `resource`, `sniff/config`; H5 fallback flag `H5_FALLBACK_ENABLED=false`; session `tab-operating`/`bottom-tab` | DASH `index_web.mpd` + HLS `local.m3u8` on `sacdn.hakunaymatata.com`, up to 8 | `get-stream-captions`, `get-ext-captions` → `ext_captions` |
| `moviebox_shorttv` (—) | subject identifier | Aoneroom shorts endpoints (`resource`, `shorts/*`) | MovieBox short-TV streams | none in script |
| `flixer` (Aurora) | `new_ref {type,tmdb}` or `ref=movie/<id>\|tv/<id>` | `plsdontscrapemelove.flixer.gd/api/tmdb/.../images` decoded by pinned `img_data.js`+`img_data_bg.wasm`, `enhancementKey` (64 hex), clock-signed secure headers, `bW90aGFmYWth: "1"` | embed results (`supports_server: true`) | none in script |
| `67movies` (Orbit) | `new_ref {type,tmdb}` (+ IMDb via `external_ids`) | TMDB-compatible mirror `db.speedracelight.com/3` + static server catalog | 2embed, vidlink, videasy, vidsrc + custom decoders | none in script |
| `cinejoy` (Orion) | `movie/<tmdbId>` / `tv/<tmdbId>` | cinejoy.pk (TMDB ids pre-resolved); server list `GET api.wing.st/servers` | `POST api.wing.st/g` sealed by `crush.wasm` → plaintext DRM-free HLS | `collectSubtitles(stream.captions)` |
| `movy` (Lyra) | `movie/<tmdbId>` / `tv/<tmdbId>` | movy.sx Next.js data; cities offline; seed `api.wecollege.net/seed` | `api.wecollege.net/<city>/sources` → `mvm1`-sealed HLS | VTT `{url,lang}` |
| `netmirror` (Nebula) | `[nf\|pv\|hs\|nr/]<catalogueId>` or `platform/video/<ID>` | 24 `mobidetect*.com/check.php` probes, CF challenge, rate ledger (~7 starts/12 min) | master → `hls/<id>.m3u8`; UA spoofing | none in script |
| `animepahe` (Luna) | animepahe.ch series/episode URL | animepahe.ch HTML → embed hosts (Blogger, OK.ru, FlixCloud, MegaPlay, Vkspeed, Vidmoly) | Blogger MP4 `batchexecute`, MegaPlay HLS | none in script |
| `youtube` (Solstice) | video id | YouTube pages + optional native-held website session; `binary_envelope_enabled: true` | complete HLS/DASH, muxed MP4, separate video+audio; PoToken/integrity endpoints | none surfaced |
| `bingr` (Nova) | `new_ref {type: movie\|tv\|anime, tmdb}` or `ref` | `api.bingr.one/api`, AniList for anime; `vidly.pro` roster | `vidly.pro`/`streamrip.fun`, `pp.animex.one`, `wormhole.vumeto.xyz` | none in script |
| `reelshort` (Comet) | URL / book-chapter id | `www.reelshort.com/api/video/book/*` | HLS on `v-mps.crazymaplestudios.com`; `play_info` AES-128-CBC | none in script |
| `dramika` (Dramika) | movie or directory episode URL | dramika.com → KissKH → MixDrop/Streamtape/Vidmoly | MP4 embeds | none in script |
| `bollywood` (Quasar) | already-decoded source URL | `picashow-api-server` `/v1/api/video` (Layer A XOR server-side) | direct CDN `.m3u8` | none in script |
| `9anime` (Vega) | `input.ref` / `input.detailPath` | Anikoto (`anikototv.to`) → MegaPlay `getSources` | AES-256-CBC `enc` → HLS with HMAC `token` | `collectSubtitles(sources.tracks)` |
| `cinecat` (Pulsar) | `movie/<tmdbId>` / `tv/<tmdbId>` | `api.themoviedb.org/3` embedded key → `ScrapeMedia`; cinecat.eu in-browser scraper engine | HLS/MP4 sources with `ipLocked`/`corsRestricted` flags | `collectSubtitles(stream.captions)` |

### 2.7 Crypto/protection inventory (CONFIRMED unless noted — documentation only, do NOT reimplement provider bypasses)
Java gateway `HmacMD5` `x-tr-signature` (`AB.me.j`); native `libmymoviebox.so` `hmac_sha256`/`sign_core`; server-delivered `ResolverMovieBoxRuntimeConfigurationDto`; Flixer pinned JS+WASM `enhancementKey` + clock-signed headers; CineJoy `crush.wasm` `lumen-gate-v2` (ephemeral P-256 ECDH + HKDF-SHA256 + AES-256-GCM per script doc, WASM not disassembled → detail `INFERRED`); Movy `mvm1` PRNG XOR stream cipher; 67Movies RC4-family multi-round cipher + WASM decrypt + vidlink keystream; 9anime MegaPlay AES-256-CBC `enc` + HMAC CDN `token`; ReelShort AES-128-CBC `play_info` (base64×2 → inflate → JSON); Bingr `v1.` envelope cipher; YouTube `ResolverBinaryEnvelopeDto` + PoToken/integrity; manifest/script/WASM SHA-256 pinning (15/15 verified), kill-switch, rollout buckets, `If-None-Match`; `data.security.HttpAttestationApi` challenge/credential flow (`INFERRED` semantics); token/log redaction (`AB.rO1`, `AB.L32`). **All secret values are redacted in the RE reports.**

---

## 3. MoviesPro backend contract (stable — consume ONLY this)

### 3.1 Runtime shape
```
UI / client -> MoviesPro REST API (/api/*, Express)
                -> TTL cache + single-flight
                -> provider: authorized-upstream (Aoneroom-compatible, no TMDB required)
                -> provider: tmdb (optional alternate metadata source)
                -> engine: stream ranker (HLS > dash > mp4, quality target, health)
                -> engine: subtitles (SRT -> WebVTT, allowlisted fetch)
                -> engine: downloads/proxy (HTTP Range passthrough, host allowlist)
```
No browser-side third-party secrets. No direct client calls to Aoneroom/Filmdoos/TMDB/CDNs — all upstream traffic goes through the backend.

### 3.2 Endpoints
Errors: `{ "error": { "code", "message", "details?" } }`.

| Method | Path | Auth | Purpose |
|---|---|---:|---|
| GET | `/api/health` | no | liveness + cache stats |
| GET | `/api/config` | no | public capabilities (`tmdbConfigured`, `bootstrapAvailable`, `providers`, `authRequired`) — no secrets |
| POST | `/api/auth/token` | no* | issue MoviesPro-native HS256 JWT (`subject`, `scopes`) |
| GET | `/api/auth/verify` | bearer | verify JWT |
| GET | `/api/providers` | no | provider inventory, readiness, health, proxy/download allowlists |
| GET | `/api/bootstrap` | no | **OnStream-style startup**: `tabs` (`server/assets/appTab.json`), `configuredPaths`, `methods`, `hasCredentials`, `runtimeConfig`, `bottomTab`, `tabOperating`, `manifest` — **secrets/tokens never echoed, only boolean flags** |
| GET | `/api/catalog/trending` | no | `mediaType`, `timeWindow`, `provider`, `page` |
| GET | `/api/catalog/discover` | no | `mediaType`, `sortBy`, `genreId`, `year`, `withRating`, `provider`, `page` |
| GET | `/api/catalog/search` | no | `query` (required), `mediaType`, `provider`, `page` |
| GET | `/api/catalog/detail/:id` | no | detail + photos/videos/credits/recs (`mediaType`, `provider`) |
| GET | `/api/catalog/recommendations/:id` | no | server-side recommendations (`mediaType`, `page`) |
| GET | `/api/catalog/suggest` | no | upstream suggest (`keyword`, `limit`) |
| GET | `/api/catalog/season-info/:id` | no | upstream season info |
| GET | `/api/catalog/genres` | no | genre list |
| GET | `/api/streams/resolve` | bearer* | ranked candidates: `best` + `streams[]` (`id, provider, season, episode, quality, purpose`) |
| GET | `/api/subtitles` | bearer* | tracks (`id, streamId, resourceId, season, episode`) → `{tracks:[{url,language,label,format,delayMs,headers}]}` |
| POST | `/api/subtitles/convert` | no | allowlisted SRT/VTT URL + optional `headers` → `text/vtt` body |
| GET/HEAD | `/api/media/proxy` | bearer* | Range-capable proxy (`url`, optional JSON `headers`), host-allowlisted |
| POST | `/api/downloads` | bearer* | create job `{url, filename, headers}` → 201 |
| GET | `/api/downloads` | bearer* | list in-memory jobs |
| GET | `/api/downloads/:id` | bearer* | job status |
| GET/HEAD | `/api/downloads/:id/file` | bearer* | Range-capable attachment transfer |

`*` Bearer required only when `AUTH_SECRET` is set. `POST /api/auth/token` should be edge-protected in production.

**Normalized schemas** (`openapi.json`): `Title{id,source,type,title,overview,releaseDate,rating,popularity,poster,backdrop,genres,runtime,externalIds}`; `TitlePage{page,totalPages,totalResults,source,results[]}`; `Stream{provider,id,url,proxyUrl,type(hls|dash|mp4|unknown),quality,headers,subtitles[],drm,rank,healthy}`; `SubtitleTrack{url,language,label,format(vtt|srt|ttml),delayMs,headers}`.

### 3.3 Configuration profiles (`server/.env.example`)
- **No-TMDB OnStream-style profile (default target):**
  `TMDB_ENABLED=false`, `UPSTREAM_ENABLED=true`, `UPSTREAM_BASE_URLS=<authorized bases>` (csv, failover in order), `UPSTREAM_HOST_PARAM=host`, `UPSTREAM_HOST_VALUE=moviebox.ph`, `UPSTREAM_SIGNING_ALGORITHM=hmac-md5`, `UPSTREAM_SIGNING_FORMAT=ts|2|hmac`, `UPSTREAM_SIGNING_HEADER=x-tr-signature`, `UPSTREAM_SIGNING_SECRET=<operator-supplied authorized secret>` (or `UPSTREAM_BEARER_TOKEN` / `UPSTREAM_API_KEY_HEADER`+`UPSTREAM_API_KEY_VALUE`), `UPSTREAM_USER_AGENT=okhttp/4.12.0`.
  Pre-filled path templates: `UPSTREAM_PATH_CLIENT_CONFIG=/v2/client-config`, `BOTTOM_TAB=/wefeed-mobile-bff/subject-api/bottom-tab`, `TAB_OPERATING=/wefeed-mobile-bff/tab-operating`, `MANIFEST=/v2/resolvers/manifest`, `DISCOVER=/wefeed-mobile-bff/subject-api/list`, `TRENDING=/subject-api/trending/v2`, `SEARCH=/subject-api/search/v2`, `SUGGEST=/subject-api/search/suggest`, `DETAIL=/subject-api/get`, `SEASON_INFO=/subject-api/season-info`, `RECOMMENDATIONS=/subject-api/detail-rec`, `PLAY_INFO=/subject-api/play-info`, `RESOURCE=/subject-api/resource`, `CAPTIONS=/subject-api/get-stream-captions`.
  Pre-filled methods: `POST` for discover/trending/search/recommendations (extra vars serialized as JSON body), `GET` for detail/play-info/resource/captions.
  `UPSTREAM_RUNTIME_CONFIG_URL` optional override; `UPSTREAM_TABS_FILE` defaults to `server/assets/appTab.json`.
- **Optional TMDB profile:** `TMDB_ENABLED=true`, `TMDB_API_KEY=<your key>`, `TMDB_BASE_URL`, `TMDB_IMAGE_BASE`, `TMDB_LANGUAGE`. Provider auto-selection picks the first ready catalog provider (`upstream` before `tmdb` when TMDB is disabled), or explicit `provider=...` query param.
- **Core:** `PORT=8787`, `HOST`, `NODE_ENV`, `AUTH_SECRET`, `CACHE_TTL_SECONDS=300`, `CACHE_MAX_ENTRIES=2000`, `REQUEST_TIMEOUT_MS=20000`, `MAX_RETRIES=2`, `PROXY_ENABLED=true`, `PROXY_ALLOWED_HOSTS`, `DOWNLOAD_ALLOWED_HOSTS` (set explicit allowlists in production; empty = unrestricted dev only).

### 3.4 OnStream → MoviesPro mapping
| OnStream concept | MoviesPro equivalent |
|---|---|
| `appTab.json` + `bottom-tab` + `tab-operating` | `GET /api/bootstrap` → `tabs`, `bottomTab`, `tabOperating` |
| `/v2/client-config` + `/v2/resolvers/manifest` | `GET /api/bootstrap` → `runtimeConfig` / `manifest` (booleans + non-secret fields only) |
| `x-tr-signature` + `host=moviebox.ph` | `UPSTREAM_SIGNING_*` + `UPSTREAM_HOST_PARAM/VALUE` |
| `subject-api/list\|trending/v2\|search/v2\|get\|detail-rec` | `/api/catalog/discover\|trending\|search\|detail/:id\|recommendations/:id` |
| `search/suggest`, `season-info` | `/api/catalog/suggest`, `/api/catalog/season-info/:id` |
| `play-info[/v2]` + `resource` | `/api/streams/resolve` (normalize + rank + `proxyUrl`) |
| `get-stream-captions` / `get-ext-captions` / `get-local-captions` | `/api/subtitles`, `/api/subtitles/convert` |
| Media3 + `PlaybackHandoffService` + CDN | UI player consuming `proxyUrl` via `/api/media/proxy` (Range/206) |
| Downloads + `SubtitleFileProvider` | `/api/downloads` + `/api/downloads/:id/file` (Range/206) |
| 15 JS resolvers / `AndroidResolverBridge` | **NOT wired** — documented only (see §5 red lines) |

---

## 4. Your tasks

### 4.1 Run & confirm backend (both profiles)
1. `cd server && cp .env.example .env && npm install`.
2. `npm test` — latest suite is **3/3 local tests**. Inspect the current assertions; mock-test passes do not verify a private upstream response or prove live catalog/playback behavior.
3. `npm run dev`; verify `/api/health`, `/api/config` (`tmdbConfigured:false`, `bootstrapAvailable:true`), `/api/providers`, `/api/bootstrap`.
4. Confirm graceful `503`/`providerNotConfigured` states when `UPSTREAM_*` credentials are absent — never crash or show a blank screen.

### 4.2 Build the MoviesPro UI (your design, backend-only data)
Consume **only** `/api/*`:
- **Bootstrap-driven navigation:** on startup call `GET /api/bootstrap`; render `bottomTabs`/`subTabs` from `tabs` (and `bottomTab` when live), map `tabId`/`tabCode` to discover/search filtering; degrade gracefully when bootstrap is unavailable (`tabs` offline fallback). Never ask for TMDB config.
- **Home / discover:** trending + discover rows with posters/backdrops, infinite/paged loading, genre/year/sort filters, provider-independent image handling with graceful fallback for missing artwork.
- **Search:** debounced `/api/catalog/search` + optional `/api/catalog/suggest` autocomplete; empty/loading/error states.
- **Detail:** `/api/catalog/detail/:id` for metadata, genres, rating, runtime, photos/backdrops, cast/videos where present; `/api/catalog/season-info/:id` for season/episode selection on series; `/api/catalog/recommendations/:id` for server-side recommendations.
- **Player:** `/api/streams/resolve` with `id`, `season`, `episode`, `quality`, `purpose=playback`; prefer `best`, offer quality/server switching from `streams[]`, play HLS/DASH/MP4 through `proxyUrl` (HLS.js / dash.js / native as appropriate); forward required stream `headers` through `/api/media/proxy?headers=...` when needed; handle `Range`/seeking, CORS/proxy errors, and "not configured" state cleanly.
- **Subtitles:** merge `best.subtitles[]` with `/api/subtitles`; display language/label/delayMs; convert SRT→WebVTT via `POST /api/subtitles/convert` when needed; apply `delayMs` offset and per-track `headers`; picker with Off.
- **Downloads:** `POST /api/downloads` with chosen stream URL/filename/headers, poll `GET /api/downloads/:id`, transfer via `/api/downloads/:id/file` (Range/resumable); show progress/failure states.
- **Status & auth:** `/api/config`, `/api/providers`, `/api/health` indicator (provider readiness, cache stats, allowlists); if `authRequired`, implement `POST /api/auth/token` and attach `Authorization: Bearer` to protected calls, with 401 recovery.
- **UX quality:** responsive, accessible (keyboard/ARIA, focus states, captions controls), no third-party secrets/keys in browser code or bundles, no hardcoded media/CDN hosts, debounced requests, caching of catalog/detail responses, clear error messages distinguishing "not configured" vs "upstream failed" vs "network error".

### 4.3 Small backend fixes (only if needed)
Allowed with tests and doc updates: extra normalized passthroughs for RE-confirmed endpoints you need (e.g. `filter-items`, `genre-top`, `ranking-list`, `staff-info`, `get-ext-captions`, `get-local-captions`, `play-info/v2`, `resource-position/v2`), config-driven method/path maps, capability negotiation in `/api/bootstrap`, download job persistence, rate limiting / CORS origin pinning / TLS guidance. **Do not change existing endpoint paths or response field names.**

---

## 5. Hard constraints (non-negotiable red lines)
1. **No proprietary secrets:** never extract, embed, commit, or display the OnStream/MovieBox/Aoneroom gateway secret, `VERSION_ONE_GATEWAY_SECRET`, provider AES/HMAC/TMDB keys, runtime `authorization_token`, or device/session credentials. Keep `/api/bootstrap` redaction intact. `../onstream-rev-review/re_artifacts/decoded/` is byte-exact integrity evidence — do not modify it or copy secret values from it.
2. **No client impersonation or scraper/anti-bot execution:** do not bundle or run the 15 OnStream resolver JS/WASM scripts, do not reproduce provider anti-bot/WASM/crypto bypasses, do not implement DRM circumvention or paywall/ToS bypass. The generic upstream adapter is only for APIs the operator is legally authorized to use.
3. **Keep security guardrails:** host allowlists on proxy/download, GET/HEAD-only media proxy, secret-free logs, no leaked signed URLs/tokens in UI state or telemetry.
4. **Evidence honesty:** label claims `CONFIRMED`/`INFERRED`/`BLOCKED`; never claim a live endpoint works unless verified at runtime. Direct probes of `/v2/client-config` on five documented hosts returned 404; this is not proof of native failover. Do not retry private endpoints without fresh authorization. Do not fabricate DTOs or capture files.
5. **Scope:** do not edit `../onstream-rev-review/`; backend contract changes must be documented in `openapi.json` + `docs/BACKEND_WIRING.md` and covered by tests.

---

## 6. Acceptance criteria (verify before finishing)
- `cd server && npm test` → **3/3 local mock tests pass**; this is not live endpoint verification.
- Do not use private upstreams in automated tests. If fresh authorization and a functioning config endpoint are provided, report each live operation separately; only claim live end-to-end success after the configured search/detail/playback flow returns real results.
- With runtime config unavailable, the UI should clearly show local preview state. Any MoviePro-native token/Bearer test is a separate local behavior check, not proof of upstream access.
- The optional TMDB profile is separate; do not present it as evidence that Aoneroom integration works.
- No secrets in source, `.env.example`, docs, UI bundles, or logs; `git status` clean of generated/env files.
- Docs updated for run/build/deploy steps (`README.md`, `docs/BACKEND_WIRING.md`, and any new UI README).

### Deliverables
1. UI code wired strictly to the existing `/api/*` contract.
2. Any small documented/tested backend wiring fixes.
3. Updated run/build/deployment docs and a short verification report (what was verified live vs mocked/unconfigured).

If anything is ambiguous, follow `openapi.json` + `docs/BACKEND_WIRING.md` + `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md`, keep the solution provider-agnostic, and never require TMDB for the OnStream-style flow.

## PROMPT END
