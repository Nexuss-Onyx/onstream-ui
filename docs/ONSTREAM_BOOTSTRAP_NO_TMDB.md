# How OnStream receives catalog, search, playback WITHOUT TMDB configuration

**Short answer:** The OnStream app never calls TMDB and never asks the user to configure a metadata API. Its entire catalog (home tabs, discovery, search, details, images, recommendations), playback metadata, and subtitles come from its own **Aoneroom / OneRoom `wefeed-mobile-bff`** platform at `https://api6.aoneroom.com` (with failovers `api4sg/api5/api4/api3.aoneroom.com`). On startup the client bootstraps its runtime config and tab layout automatically; TMDB appears **only** as an identity key inside third-party resolver scripts.

> Evidence base: `../onstream-rev/reports/METADATA_PLATFORM_FINDINGS.md`, `STREAMING_AND_SUBTITLE_FINDINGS.md`, `CRYPTO_LAYERS.md`, `re_artifacts/jadx/snippets/*` (static RE; runtime capture blocked).

## 1) Cold-start bootstrap chain (no user login / no TMDB key)

| Step | What the client does | Evidence |
|---|---|---|
| 1 | Loads bundled `assets/appTab.json` into `movie_catalog_cache` (offline fallback): `bottomTabs` (`HOME`, `NOVEL`, `Fight Zone`, `DOWNLOADS`, `ME`) + 16 `subTabs` with `tabId`/`tabCode` (Trending=1, Movie=2, TV=5, Anime=8, ShortTV=13, …) and `pbcdn.aoneroom.com` icon URLs | `MovieBoxApplication.java:789`, `re_artifacts/decoded/assets/appTab.json` |
| 2 | Calls **`GET https://api6.aoneroom.com/v2/client-config`** (control plane, plain HTTP client — no gateway signature) → `ResolverMovieBoxRuntimeConfigurationDto(baseUrl, gatewaySecret, clientInformation, userAgent="okhttp/4.12.0", authorizationToken)` | `AB_me.java:1103,327`, `AB_aM.java:521-541`, `AB_zF1.java` |
| 3 | Falls back to embedded `https://api6.aoneroom.com` + embedded gateway secret in `AB.me` / `AB.aM` if client-config is unavailable (values **redacted** in reports; not bundled in MoviesPro) | `AB_me.java:112,120-125`, `AB_aM.java:524-527` |
| 4 | Calls `GET /v2/resolvers/manifest?channel=stable` (`If-None-Match`) and `/v2/resolvers/killswitch` for the resolver engine | `AB_me.java:1406`, `AB_Rd.java`, `AB_me.java:1289` |
| 5 | Calls `GET /wefeed-mobile-bff/subject-api/bottom-tab?host=moviebox.ph` and `GET /wefeed-mobile-bff/tab-operating` (session/tab bootstrap) | `AB_t01.java:1552,3783`, `AB_gu.java:79,86`, `moviebox.js:17-18` |
| 6 | Every `/wefeed-mobile-bff/*` request is signed: `x-tr-signature = <unix_ms>|2|HmacMD5hex(UPPER(METHOD)+"\n"+signedPath)` with `User-Agent: okhttp/4.12.0`, `X-Play-Mode`, `X-Family-Mode`, `X-Idle-Data`, `X-Client-Info`, `X-Client-Status`, `host=moviebox.ph` | `AB_me.java:1718-1781`, `AB_me.java:58-60`, `AB_t01.java` |
| 7 | Native JNI path `libmymoviebox.so` (`MyMovieBox.nativeSign`) provides an alternate signing implementation (HMAC-SHA256 / sign_core) | `reports/CRYPTO_LAYERS.md` #2, `AB_com_mymoviebox_natives_MyMovieBox.java` |

## 2) Where catalog / search / details / photos / recommendations come from

All Aoneroom `wefeed-mobile-bff`, **not** TMDB. The app's own `subjectId` format is a 10-digit identifier matching `^7\d{9}$` (`AB.me.P`, `AB.me.Q`); the client doesn't need TMDB ids to browse or play.

| Function | Endpoint (all under `/wefeed-mobile-bff/`, base `api6.aoneroom.com`) | Evidence |
|---|---|---|
| Home tabs / tab config | `GET /subject-api/bottom-tab?host=moviebox.ph`, `GET /tab-operating`, `GET /subject-api/filter-items?host&tabId&filterItemVer=v3` | `AB_t01.java:1552,3783`, `AB_me.java:3237` |
| Category listing / rows | `POST /subject-api/list?host=moviebox.ph` | `AB_me.java:2321` |
| Trending | `POST /subject-api/trending/v2` | `AB_t01.java:1610` |
| Search | **`POST /subject-api/search/v2?host=moviebox.ph`** (body DTO `AB.Zx0`) | `AB_t01.java:2798` |
| Search suggest | `GET /subject-api/search/suggest?host=moviebox.ph&keyword=&limit=` | `AB_t01.java:3010` |
| Search rank | `GET /subject-api/search-rank/v2?everyoneSearch=1&room=1` | `AB_t01.java:713` |
| Genre top / ranking / filters | `POST /subject-api/genre-top`, `GET /tab/ranking-list`, `GET /subject-api/filter-items` | `AB_t01.java:3658,4713`, `AB_me.java:3237` |
| Detail + photos | `GET /subject-api/get?host=moviebox.ph&subjectId=...&se=0` (`posterImageUrl`, `posterImageThumbnail`, `backdropImageUrl`, `coverImageUrl`, `coversByContentId`, `nameImageUrl`, `heroImageUrl` on `pbcdn.aoneroom.com`) | `AB_rZ0.java:204`, `AB_Bm1.java`, `appTab.json` |
| Seasons / cast | `GET /subject-api/season-info`, `GET /subject-api/staff-subject-list`, `GET /subject-api/staff-info` | `AB_rZ0.java:50`, `AB_t01.java:1050,1123` |
| Recommendations (server-side) | `POST /subject-api/detail-rec` `{subjectId,page,perPage=9}`, `POST /subject-api/daily-movie-rec` `{page}`, `POST /wefeed-applet-bff/novelhub/recomend/content-list` | `AB_IN.java`, `AB_t01.java:3223` |
| Playback | `GET /subject-api/play-info`, `/play-info/v2`, `/resource`, `/resource-position/v2` → HLS `.m3u8` / DASH `.mpd` on `sacdn.hakunaymatata.com` (authorized; `macdn.aoneroom.com` placeholder) | `AB_me.java:2389,2391,2682,2541`, `moviebox.js:25-28`, `AB_Kd.java` |
| Subtitles | `GET /subject-api/get-stream-captions`, `/get-ext-captions`, `GET /caption-api/get-local-captions` → `SubtitleDto` | `AB_t01.java:1267,3606`, `AB_me.java:2213`, `AB_w32.java` |
| ShortTV / community extras | `GET /shorts/mini-list`, `/shorts/get-info`, `POST /shorts/most-trending`, `GET /playlist/content`, `GET /post/get`, `GET /post/list/immersive/v2` | `AB_t01.java:828,883,946,4293,4559,4612` |

## 3) Then why does TMDB appear at all?

- **DEX string scan: `themoviedb` is absent from the app's compiled code** (`METADATA_PLATFORM_FINDINGS.md`: "The app itself never calls `api.themoviedb.org` — CONFIRMED (absence)").
- TMDB is only referenced in the **bundled resolver JS assets** as a shared identity key:
  - `new_ref_providers` in `manifest.json`: for `cinejoy, bingr, flixer, 67movies, movy, cinecat` the preferred resolver input is `{type: movie|tv, tmdb: <id>}`.
  - `cinecat.js:202` calls `https://api.themoviedb.org/3` with an **embedded** read key; `67movies.js:2752` uses a TMDB-compatible mirror `https://db.speedracelight.com/3`.
  - `moviebox` / `moviebox_shorttv` (the primary stream plane) use Aoneroom `subjectId`, **not** TMDB.
- How the app derives the `tmdb` id for third-party resolvers from Aoneroom catalog data is **INFERRED / BLOCKED** (runtime capture unavailable); it is not needed for catalog or MovieBox-primary playback.

## 4) "On the harness" — what this means for MoviesPro

MoviesPro now has the **exact same no-TMDB bootstrapping path**, config-driven and without bundling any private credentials:

- `GET /api/bootstrap` — mirrors OnStream's startup sequence: tab layout (`server/assets/appTab.json`, copied from the RE bundle), optional `/v2/client-config`, `bottom-tab`, `tab-operating`, `manifest`, plus non-secret provider capability flags (never echoes secrets/tokens).
- `UPSTREAM_*` profile in `server/.env.example` is pre-filled with **OnStream-compatible path templates** (`/wefeed-mobile-bff/...`, `POST` for search/list/trending/detail-rec, `GET` for detail/play-info/resource/captions, signing `hmac-md5` + `ts|2|hmac`, `host=moviebox.ph`).
- Set `TMDB_ENABLED=false` and supply your **authorized** `UPSTREAM_BASE_URLS` + `UPSTREAM_SIGNING_SECRET` (or bearer/token) and MoviesPro runs entirely on the Aoneroom-style platform without TMDB:
  - `/api/bootstrap`, `/api/catalog/trending|discover|search|suggest|detail/:id|season-info/:id|recommendations/:id`
  - `/api/streams/resolve`, `/api/subtitles`, `/api/subtitles/convert`, `/api/media/proxy`, `/api/downloads`
- Verified by `server/test/aoneroom.test.js` with `TMDB_ENABLED=false`: signed POST search (`x-tr-signature = <ts>|2|<32-hex HMAC-MD5>`, `host=moviebox.ph`), detail, ranked streams, captions, bootstrap with secret redaction — **passes**.

**Boundary unchanged:** MoviesPro does not ship the extracted OnStream gateway secret or device/runtime tokens; the operator supplies credentials they are authorized to use.
