# OnStream API Integration Inventory

> **Evidence and safety notice.** Source findings below are distinguished from live checks. On 2026-12-25, `GET /v2/client-config` on the native fresh-start fallback `api.filmdoos.com` returned HTTP 200 with a 613-byte routing document. Two signed searches to the source-selected BFF default `api6.aoneroom.com` returned HTTP 403; the second omitted `host` after source inspection confirmed that the native helper filters it for search. No catalog results were returned, and detail/playback were not attempted. Local MoviesPro tests use loopback mocks. Unless a row explicitly says otherwise, source contracts describe static construction/consumption, not current server behavior. Credential and private signing values are omitted. This document does not provide DRM/paywall circumvention or protected-source extraction procedures.

## 1. Summary

The evidence describes three different integration planes that must not be conflated:

1. **OnStream first-party application APIs:** primarily the Aoneroom `wefeed-mobile-bff` API, plus resolver control-plane routes and separate applet, Filmdoos, account, and analytics candidates. Android request builders and DTO parsers establish many operations, but exact wire schemas and live host/failover behavior are not captured.
2. **Bundled third-party resolver dependencies:** MovieBox resolver logic and 15 other resolver providers issue a large set of provider-specific HTTP/page/media requests through OnStream's local Android bridge. These are not MoviesPro endpoints and are not implemented by the current web UI.
3. **MoviesPro local REST and media routes:** `/api/*` routes are local Express surfaces. The backend can optionally call an authorized, configured upstream or TMDB. The current browser calls `/api/bootstrap`, uses local preview feeds, and can issue search/detail/playback requests for configured live-provider items; those upstream operations have not been verified live.

The canonical Aoneroom playback/resource/captions and recommendation operations are deduplicated here even when multiple family results discuss their use. Likewise, `GET /v2/client-config` is counted once despite appearing in both bootstrap and resolver-control inventories. Static tabs in `appTab.json`, navigation destinations, resolver bridge methods, in-page resolver-engine methods, and local MoviesPro routes are not counted as remote OnStream endpoints.

**Inventory size:** 143 deduplicated remote operation templates across the Aoneroom and third-party provider/media matrices; the separate candidate register contains 17 incomplete/uncertain entries. These counts do not imply live availability.

**Count convention:** totals count distinct remote HTTP operation templates recorded in the endpoint matrices, including separately listed dynamic media-delivery operation classes, while excluding local bridge/in-page calls and the CineJoy supporting WASM runtime explicitly listed as a dependency rather than an API operation. Repeated method/host/path templates across provider families are counted once (including the shared MegaPlay `getSources` template); a route that supports multiple hostnames is also one operation, while distinct paths or methods remain separate. Candidate count means the 17 separately catalogued incomplete/uncertain entries in the final register; an entry contributes to the operation total only when its matrix has a distinct remote-operation row. No resolver provider path is claimed as a current MoviesPro integration.

## 2. Scope, evidence labels, and source locations

### Evidence labels

- **Explicit callsite:** a source method constructs or dispatches the request; this establishes static construction, not live success.
- **Static code:** bundled script, DTO, control flow, runtime validator, or transport implementation establishes the documented behavior, but not a captured exchange.
- **String-only:** a route/host string exists in an artifact without an outgoing request builder. It does not establish a callable operation.
- **Inferred:** likely host, trigger, method, or mapping based on nearby code/report language; uncertainty is retained.
- **Unknown:** supplied evidence does not establish the field/contract. No verb, auth policy, payload, or host is invented.
- **Candidate:** a path or behavior is worth follow-up but lacks a complete direct request/callsite contract (or is disabled/dormant). Candidate is a qualification, not a finding of live availability.
- **Local:** local route, bridge, resolver function, page navigation, or in-memory behavior; not a remote API.

### Source-of-truth hierarchy

1. User-supplied 28 family result records and their cited files under `/workspace/onstream-rev-review/` (static RE artifacts/reports).
2. Current implementation files/docs in `/workspace/onstream-ui/`, inspected for this report:
   - `docs/API_INVENTORY.md` (existing OnStream inventory; particularly §§2–5 and §§9–12)
   - `docs/BACKEND_WIRING.md` (local Express contract and provider mapping; particularly §§2–6 and §§9–10)
   - `docs/ONSTREAM_CLIENT_STUDY.md` (§§1–6)
   - `README.md` (§§1–5)
   - The family results cite additional `server/src/api/routes.js`, `server/src/providers/upstream.js`, `server/src/config.js`, `server/src/engine/streams.js`, `client/app.js`, `.env.example`, and local tests. These cited line ranges are preserved below.

The existing local docs describe the OnStream app as package `com.community.newroom`, version 1.3.0, with Kotlin/Compose, OkHttp/Retrofit-style API code, Media3, and bundled headless-WebView resolvers. MoviesPro is a separate backend/web application and does not execute those resolver scripts. For this scoped integration, the owner authorized local signing material to be used server-side only; it must remain out of tracked files, logs, and public responses.

## 3. Architecture, bases, and failover

### Aoneroom / first-party service map

| Service/base | Role in supplied evidence | Qualification |
|---|---|---|
| `https://api6.aoneroom.com` | Native signed BFF default (`AB.me.A`) and base used by the locally constructed resolver fallback DTO. | Ordinary BFF calls use it when no request-specific base is supplied; it is not the fresh-start `/v2/client-config` base. |
| `https://api4sg.aoneroom.com`, `https://api5.aoneroom.com`, `https://api4.aoneroom.com`, `https://api3.aoneroom.com` | Documented Aoneroom failover bases. | Playback resolver script specifically fans out to configured unique bases for play-info v2; for most native requests actual order/selection is not captured. |
| `https://applet-api.aoneroom.com` | Novelhub/applet base. | Static string/report evidence; Novelhub endpoint below lacks an invocation callsite. |
| `https://api.filmdoos.com` (+ test base) | Native fresh-start `last_winner` fallback for `/v2/client-config`, plus Filmdoos mirror/gate and replacement/feedback configuration. | When no stored winner exists, startup selects this config base; it is separate from the ordinary BFF default. Replacement-service effective host remains unknown. |
| `https://api.mbx1232026.com` (+ test base) | Additional configured application base. | No per-operation mapping established in the supplied results. |
| `https://analytics.filmdoos.com` | Separate analytics/telemetry service. | URL strings/documentation only; endpoint callsites were not found. |
| `https://h5-api.aoneroom.com`, `https://movie-box.co` | Dormant MovieBox H5 fallback candidates. | H5 fallback is disabled in supplied resolver script; not normal-path requests. |
| `https://sacdn.hakunaymatata.com` | Documented authorized MovieBox media CDN for HLS/DASH/MP4. | Media delivery, not a JSON API. Dynamic manifest/resource paths; no live media fetch. |
| `https://macdn.aoneroom.com` | Placeholder/lower-scored media host. | Not a guaranteed usable endpoint. |
| `https://pbcdn.aoneroom.com` | Artwork/image CDN. | URLs are generally supplied in catalog/tab data; no standalone request builder enumerated here. |
| `https://resolver.local/` | Local OnStream resolver WebView origin. | Not an external API host. Network is mediated by AndroidResolverBridge. |

The shared Aoneroom host list is documentation, not proof of per-route retries or failover. MoviesPro’s optional generic upstream has its own operator-configured base URL sequence and generic retry/failover behavior; that is local backend policy, not evidence of native OnStream transport.

### Cross-cutting auth, signing, headers, caching, retry

- **Aoneroom BFF signing and routing:** `AB.me` defaults ordinary BFF calls to `api6.aoneroom.com`; the request helper uses a supplied base override only when present. `x-tr-signature` is a timestamp/version envelope with HMAC-MD5 over uppercased method, newline, and signed path; `AB.bp.b` encodes the digest bytes as Base64. The helper can canonicalize query values into the signed path when the request flag enables it; the search call leaves that flag off. It also removes `host` when host inclusion is false, as it is for the search call. The `host=moviebox.ph` selector is not an authentication credential. Signing secrets and runtime values are omitted.
- **Runtime auth:** the observed `/v2/client-config` response is a routing document, not the resolver credential DTO. The locally constructed resolver fallback is separate; BFF signing material and Android-generated client information are not returned by that routing response. A bearer token is conditional; the source also derives `X-Client-Token` when no bearer is present. Do not infer that the routing document contains credentials.
- **Client information:** the app serializes `AB.y01` through `AB.w01` and constructs request-specific values in `AB.me.m`; it does not fetch `X-Client-Info` from the routing document. OnStream startup supplies package `com.community.newroom`, version `os.3.0.15.5000.03`, and code `50050003`; `AB.x01` reads Android runtime and local identifier values. The factory escapes characters outside printable ASCII as `\uXXXX` (`AB_me.java:2082–2099`). MoviesPro emits the same known DTO keys with generated identifiers/placeholders and now mirrors that escaping, but does not reproduce Android runtime values; `/v2/client-config` does not supply them. `ONSTREAM_CLIENT_INFORMATION_JSON` is an optional, validated server-only override, not an app-user setup field.
- **Native signing is not interchangeable:** the app also has native signing code and an account-prefix interceptor with `X-Timestamp`, `X-Signature`, and `X-Install-Id`; the latter’s algorithm/key are not established. Do not equate it with the BFF signer.
- **Unsigned control plane:** no `x-tr-signature` is evidenced for `/v2/client-config`, manifest, or kill-switch requests. Shared construction may conditionally add bearer auth when configured/host-allowed; endpoint-specific requirements remain unknown.
- **Resolver-specific headers:** third-party scripts construct provider-specific Referer/Origin/User-Agent and, where documented, request signatures. These vary per resolver and are described in the provider matrix; values, keys, and tokens are not reproduced.
- **ETag/cache:** manifest retrieval explicitly supports `If-None-Match` and 304; the MoviesPro local backend has configurable TTL/single-flight cache. Most app API callsites do not evidence endpoint-specific ETag behavior. Resolver-local caches (metadata, clock offset, page handoff, playback result) are not server HTTP cache policies.
- **Retry:** Aoneroom generic 429 retry explicitly excludes feedback and account/membership prefixes in the cited retry handler; feedback submit/upload are excluded from that extra retry. A qualifying 401 `signature_expired` branch may update clock offset and retry an account-signed request. Many third-party resolver scripts implement their own bounded retries, described by family below. Never transfer one component’s retry policy to another.
- **MoviesPro operator secrets/config:** `.env.example` exposes server-side `UPSTREAM_*` and optional TMDB settings. Those are operator configuration, not an end-user setup form. When no override is set, MoviesPro builds a synthetic profile automatically; only the server-side signing secret remains required for a live BFF request. **OnStream does not ask end users for API variables; integration must not expose operator settings in the UI.** Signing material, optional profile overrides, upstream bases, and allowlists remain server-side and out of responses/logs.

## 4. Deduplicated Aoneroom / OnStream application operations

Rows in this section are static-source/documentary unless explicitly marked with a live observation; A01 has a live config response, and two BFF search attempts returned HTTP 403 with no catalog results. No playback operation succeeded. “UI coverage” refers to the current MoviesPro checked-in UI/backend, not the original Android client. The “contract” column states only observed fields and consumed response behavior.

| ID | Method · host · path | Purpose / trigger | Request: query, body, headers → response shape | Auth / evidence and source locator | Current MoviesPro route / coverage and gap |
|---|---|---|---|---|---|
| A01 | GET · selected routing base (fresh-start fallback `api.filmdoos.com`) · `/v2/client-config` | Runtime client-routing document at startup. | No query/body evidenced. Plain JSON GET; response capped at 65,536 bytes. The live sample contained `configVersion`, `fallbackApi`, `media_resolution`, `update_config_source`, and `update_config_v2`; these are routing-document keys, not `base_url`/gateway-secret credentials. | **Explicit callsite + live response.** `AB_me.java:1090–1105,3586–3619`; `MovieBoxApplication.java:495–503,537–542,625–656`. Live selected-fallback response on 2026-12-25: HTTP 200, 613 bytes. Resolver DTO construction is separate (`AB_aM.java` case 10). | Local `/api/bootstrap` fetches and validates the routing-document shape; it returns redacted status only. MoviesPro builds synthetic APK-shaped client-info by default and keeps signing material server-side. Two live signed searches at the separate API6 BFF base returned HTTP 403; live catalog/playback success remains unverified. |
| A02 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/bottom-tab` | Tab-layout/bootstrap; also MovieBox session bootstrap profile. | App call: `host=moviebox.ph`, `X-Ugc-Enabled=false`; no body. Resolver profiles also use this endpoint for token bootstrap and may read `X-User` token header. Response serializer identified, full remote schema unknown; bundled local `appTab.json` is not proof of remote shape. | **Explicit callsite/static code.** `AB_t01.java:1528–1558`; resolver `moviebox.js:1092–1124`; `appTab.json:1`; `API_INVENTORY.md:63`. Shared BFF signer; resolver may use runtime bearer/client token. | Optional configured upstream inside local `/api/bootstrap` (`upstream.js:147–151`); local static tabs loaded separately. Not fetched by browser client. No app parameter/session parity. |
| A03 | GET · selected Aoneroom base · `/wefeed-mobile-bff/tab-operating` | Tab/session configuration; resolver session token bootstrap. | App call has `tabId`, `version`, and `page` when `tabId != 1`; second metadata map has tabId and conditionally version. Resolver profile: `page=1&tabId=2&version=def99f2`. JSON response fields/envelope unknown; resolver may extract token from `X-User`. | **Explicit callsite/static code.** `AB_t01.java:3743–3795`; resolver `moviebox.js:1006–1052`; `API_INVENTORY.md:64`. Shared signed BFF on app path; script profile signed and may refresh token. | Optional configured call inside local `/api/bootstrap`; route not called by UI. Current adapter does not forward Android tabId/page/version contract. |
| A04 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/filter-items` | Per-tab filter definitions. | Query `host=moviebox.ph`, `tabId`, `filterItemVer=v3`; no body. Parsed with `AB.W11`, normalized by tab; in-memory app cache keyed by tabId. Raw fields unknown. | **Explicit callsite.** `AB_me.java:3190–3265`; `API_INVENTORY.md:57`. Shared signed BFF. | No configured upstream path or route. UI chips are local presentation; no filter definition fetch or request-specific implementation. |
| A05 | POST · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/list` | Category/tab listing, including selected category/filter selection. | Query `host=moviebox.ph`; JSON DTO serialized from paging/selection/filter arguments; exact field names unknown. Parsed typed result; envelope/pagination names unknown. | **Explicit callsite.** `AB_me.java:2288–2326`; `API_INVENTORY.md:51`. Shared signed BFF. | Generic local GET `/api/catalog/discover` can map page/tabId to configurable upstream discover, but not full Android POST/filter contract. Partial, not parity. |
| A06 | POST · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/trending/v2` | Trending view/page load. | Query `host=moviebox.ph`; JSON `AB.ge2` from string, stringified integer, session identifier; exact DTO property semantics unknown. Parsed `AB.je2`; full result shape unknown. | **Explicit callsite.** `AB_t01.java:1582–1637`; `API_INVENTORY.md:50`. Shared signed BFF. | Local `/api/catalog/trending` and home view exist, configurable generic adapter; not proven to map Android body DTO. |
| A07 | POST · native BFF default `api6.aoneroom.com` when no request override · `/wefeed-mobile-bff/subject-api/search/v2` | Search results when criteria change/submit. | Request model contains `host=moviebox.ph`, but the native helper removes it for this call because host inclusion is false; actual outgoing search URL has no query. Body: `page`, `perPage=10`, `keyword`, optional `tabId`/`sortBy`/`order`, and optional nested `filters` containing integer `yearMin`/`yearMax`, list-valued singular keys `genre`/`country`, and `hasResourceOnly:true` only when enabled. Response grouped items parsed through `AB.pN1`; wire keys/envelope partly unknown. | **Explicit callsite + helper behavior.** `AB_t01.java:2726–2845`; `AB_me.java:1522–1594,1611–1725`. Search passes no base override and the helper falls back to API6. Shared signed BFF. | Local GET `/api/catalog/search` passes query/page; runtime mapping omits host and now matches the known nested filter DTO. Browser search calls the local route. Two prior unfiltered live searches returned HTTP 403; no successful live result. |
| A08 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/search/suggest` | Suggestions on search input. | Query `host=moviebox.ph`, keyword, limit; response list of `AB.iO1` values, empty suggestion strings dropped. | **Explicit callsite.** `AB_t01.java:2987–3048`; `API_INVENTORY.md:53`. Shared signed BFF. | Local `/api/catalog/suggest` is configurable backend-only; browser search flow does not call it. |
| A09 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/search-rank/v2` | Ranked/popular terms and grouped search discovery, likely on search initialization. | Query `everyoneSearch=1&room=1`; no body, no explicit host selector. Response mapped from two collections into app lists/groups; raw keys unknown. | **Explicit callsite.** `AB_t01.java:689–799`; `API_INVENTORY.md:54`. Shared signed BFF. | No matching route or UI loader; search results/suggest are distinct operations. |
| A10 | POST · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/genre-top` | Genre-specific top-content list. | Query `host=moviebox.ph`; body `AB.Pi0(String,int,int)`, integer meanings unknown. Response `AB.Si0` list/scalar mapped to content. | **Explicit callsite.** `AB_t01.java:3631–3714`; `API_INVENTORY.md:55`. Shared signed BFF. | Not implemented. Local `/api/catalog/genres` is TMDB metadata, not this Aoneroom operation. |
| A11 | GET · selected Aoneroom base · `/wefeed-mobile-bff/tab/ranking-list` | Selected tab ranking/page. | Query host, tabId, page, perPage=10; optional categoryType/rankingListId. `Cache-Control: no-cache`. Response parsed into metadata/ranking/subjects; raw names opaque. | **Explicit callsite.** `AB_t01.java:4666–4786`; `API_INVENTORY.md:56`. Shared signed BFF. | No dedicated route or UI request; generic discover is not a ranking-list equivalent. |
| A12 | POST · selected Aoneroom base · `/wefeed-mobile-bff/search-anaylze/seek` | Search-related seek/analysis interaction; semantics not established. | Query `host=moviebox.ph`; serialized `AB.kH1(String,boolean)` body; property names/meaning unknown. Response transforms `AB.nH1` into nullable nonnegative integer + boolean; semantics unknown. Preserve source spelling `anaylze`. | **Explicit callsite.** `AB_t01.java:1910–1970`; string corroboration `interesting_strings.txt:1730`. Shared signed BFF. | No route, adapter, or UI invocation. |
| A13 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/get` | Title-detail request by subject ID; likely title-detail view. | Query `host=moviebox.ph`, `subjectId`, `se=0`; no body. Typed `Y22` subject projected into detail state (metadata/artwork/seasons/staff); raw envelope incomplete. | **Explicit callsite.** `AB_rZ0.java:201–215,281–290`; UI-state model `AB_Bm1.java:492–520,1229–1254`. Shared signed BFF. | Local `/api/catalog/detail/:id` optionally uses configured upstream, but generic GET sends `id`, not `subjectId`; frontend detail is local selectedTitle and does not call route. Partial backend only; no frontend parity. |
| A14 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/season-info` | Series season/episode selection. | Query `subjectId`, `host=moviebox.ph`; no body/paging. Typed `YO1` with nested season and episode entries; exact JSON names unknown. | **Explicit callsite.** `AB_rZ0.java:41–182`; `API_INVENTORY.md:47`. Shared signed BFF. | Local `/api/catalog/season-info/:id` delegates configurable upstream but passes `id` rather than observed `subjectId`; frontend does not call it. Partial backend mapping gap. |
| A15 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/staff-subject-list` | Staff filmography list/page. | Query `staffId`, `start`, `end`, `pagerMode=1`, `host=moviebox.ph`; range from page/pageSize. Response `A02` titles + paging metadata; wire shape unknown. | **Explicit callsite.** `AB_t01.java:1020–1095`; `API_INVENTORY.md:58`. Shared signed BFF. | No route/path setting or frontend staff call. Android `detail_staff_artist` is local navigation only. |
| A16 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/staff-info` | Staff profile by staff ID. | Query `staffId`, `host=moviebox.ph`; no body/paging. `t02` DTO scalar/nested fields map to display state; names unknown. | **Explicit callsite.** `AB_t01.java:1099–1209`; `API_INVENTORY.md:59`. Shared signed BFF. | No staff-info route or frontend call; detail route does not implement it. |
| A17 | POST · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/detail-rec` | Subject/detail recommendations. | Query `host=moviebox.ph`; JSON DTO `subjectId,page,perPage=9`. Response parsed via `gN1`, full fields unknown. | **Explicit callsite.** `AB_IN.java:66–77`; `AB_QU.java:18–24,70–78`. Shared signed BFF. | Local `/api/catalog/recommendations/:id` defaults GET; adapter vars `{id,page}` omit subjectId/perPage; client renders Trending row, not this route. Partial surface, not wired. |
| A18 | POST · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/daily-movie-rec` | Daily movie recommendation feed. | Empty query; body DTO documented as `page`. Response has items and pager `hasMore` per static strings; full schema unavailable. | **Explicit callsite/static DTO strings.** `AB_t01.java:3192–3268`; `interesting_strings.txt:389–391`. Shared signed BFF. | No dedicated route or UI call. Generic recommendation route is different and points to detail-rec example. |
| A19 | POST (documented only) · `applet-api.aoneroom.com` · `/wefeed-applet-bff/novelhub/recomend/content-list` | Novelhub applet recommendations. | Request/response/query/body/headers unknown; no direct invocation. | **String-only/candidate.** `interesting_strings.txt:38`; `API_INVENTORY.md:66`; `METADATA_PLATFORM_FINDINGS.md:15,20,29`. Auth/signature unknown. | No Novelhub route. Generic local recommendations route is unrelated. |
| A20 | GET · selected Aoneroom base · `/wefeed-mobile-bff/shorts/mini-list` | ShortTV episode window/list; resolver consumes episode/video metadata. | Query `subjectId,startPosition,endPosition,pagerMode=1,host=moviebox.ph`; no body. Java parses `rU1`; resolver statically reads `data.items`, `data.info`, video addresses/quality fields; no live schema. | **Explicit callsite/static code.** `AB_t01.java:802–854`; `moviebox_shorttv.js:95–167,223–274`. Shared BFF signer; resolver has its own runtime token/session header behavior. | No ShortTV UI, route, or upstream config. Local tab data is static only. |
| A21 | GET · selected Aoneroom base · `/wefeed-mobile-bff/shorts/get-info` | ShortTV series info and first playable episode. | Query `subjectId,host=moviebox.ph`; no body. Parses `tV1`, mapped local result checks first playable episode; raw fields unknown. | **Explicit callsite.** `AB_t01.java:857–915`. Shared signed BFF. | No ShortTV route/screen; generic detail route is not equivalent. |
| A22 | POST · selected Aoneroom base · `/wefeed-mobile-bff/shorts/most-trending` | ShortTV trending feed. | Query `host=moviebox.ph`; body serialized `DV1`, field names/values unknown. Response `GV1` list mapped from `Y22` entries; raw envelope unknown. | **Explicit callsite.** `AB_t01.java:917–999`. Shared signed BFF. | No ShortTV-specific route; ordinary local trending is not this operation. |
| A23 | GET · selected Aoneroom base · `/wefeed-mobile-bff/playlist/content` | Playlist content tiles. | Query host,page,perPage=8,label,category,recType,optional topIds,tabId; `Cache-Control: no-cache`. `Us1` accessors mapped to tiles/metadata; wire keys unknown. | **Explicit callsite.** `AB_t01.java:4240–4524`; `API_INVENTORY.md:61`. Shared signed BFF. | No playlist route/page. Local Android `list_short_tv_top_picks` route has no proven call edge and is not a remote endpoint. |
| A24 | GET · selected Aoneroom base · `/wefeed-mobile-bff/post/get` | Fetch a community post by post ID and derive playable content. | Query `host=moviebox.ph,postId`; no body. `Et1` parsed to playable object; missing playable item errors. | **Explicit callsite.** `AB_t01.java:4536–4584`; Android local navigation `AB_jg.java:182`. Shared signed BFF. | No community post route or frontend fetch. Local playback notice only. |
| A25 | GET · selected Aoneroom base · `/wefeed-mobile-bff/post/list/immersive/v2` | Paginated post/video immersive feed. | Query `host,postId,page,perPage,pageFrom`; parsed `Mt1` entries into playable list and metadata; page-one empty list errors. | **Explicit callsite.** `AB_t01.java:4587–4663`; `AB_jg.java:182` route only. Shared signed BFF. | No immersive feed route/UI. |
| A26 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/play-info` | MovieBox playback metadata/streams (v1). | Query native: `subjectId,se,ep`; no body. Resolver v1 profile may add host and requires `data.streams`; exact native DTO incomplete. | **Explicit callsite/static code.** `AB_me.java:2387–2416`; `moviebox.js:623–681,790–823,1286–1309`. Shared signed BFF; resolver may bearer/client-token and 401 refresh once. | Local `/api/streams/resolve` optionally invokes configurable v1-like path, but upstream disabled by default and browser Watch Now is a placeholder. Generic adapter not full MovieBox contract. |
| A27 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/play-info/v2` | Primary MovieBox playback-info path in bundled resolver profile. | Query `subjectId,se,ep,isVip=true`; no body. Resolver requires `code=0,data.streams[]`, normalizes stream descriptors. | **Explicit callsite/static code.** `AB_me.java:2387–2416`; resolver `moviebox.js:553–620,1335–1408`. Signed; parallel host probing is resolver-script behavior, not verified native behavior. | No separate v2 path/profile in default local adapter. `/api/streams/resolve` generic route is not called by client and upstream defaults off. |
| A28 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/resource` | Resource/stream entries; playback fallback and download source. | Query subjectId,page,perPage=10,all=0,startPosition,endPosition,pagerMode,resolution,se,epFrom,epTo; resolver v1 adds host. Response `data.list`, resolution/pager and resource fields are consumed; full DTO unknown. | **Explicit callsite/static code.** `AB_me.java:2596–2682`; resolver `moviebox.js:353–449,501–549,1251–1284`. Signed; resolver page limits and optional 401 refresh are script-specific. | Local generic adapter may call one configured resource path but lacks complete range/pager profile. UI Watch Now does not call local route. |
| A29 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/resource-position/v2` | Conditional placeholder resource refresh. | Query subjectId,resourceId,failUrl,failCode,resourceNum,isVip=true; no body. Resolver reads data.list or data.resource, matching usable resource entry. | **Explicit callsite/static code.** `AB_me.java:2520–2545`; `moviebox.js:1126–1173`. Shared signed/resource identity; exact native retries unknown. | No local route/path config. |
| A30 | GET · selected Aoneroom base · `/wefeed-mobile-bff/sniff/config` | Conditional resource-placeholder configuration lookup. | Query linkUrl,subjectId; no body. Reads data.resource.resourceLink or data.downloadUrl and limited metadata. | **Explicit callsite/static code.** `moviebox.js:1126–1213`; report `API_INVENTORY.md:65`. Signed resolver resource helper; conditional only. | No local route/provider method. |
| A31 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/get-stream-captions` | Caption-track metadata for a stream (not subtitle-file bytes). | Query host,subjectId,streamId; response `SubtitleDto`-like fields id, languageCode, languageName, url,size,delayMilliseconds; envelope incomplete. | **Explicit callsite.** `AB_t01.java:1244–1289`; DTO `AB_w32.java:21–79,123–137`. Shared signed client; endpoint auth details unknown. | Local `/api/subtitles` has one configurable captions path defaulting here; backend only, browser does not call it. `/api/subtitles/convert` is a separate local file fetch/convert operation. |
| A32 | GET · selected Aoneroom base · `/wefeed-mobile-bff/subject-api/get-ext-captions` | Caption metadata associated with external/resource source. | Query host,subjectId,resourceId,episode; returns caption list/URL refs, not bytes; DTO/envelope partly unknown. | **Explicit callsite.** `AB_t01.java:3583–3628`; `AB_t01.java:1430–1495` trigger. Shared signed client. | No independent configured path/dispatch; generic captions adapter can call only one path. |
| A33 | GET · selected Aoneroom base · `/wefeed-mobile-bff/caption-api/get-local-captions` | Localized caption entries for subject/season/episode. | Query subjectId,se,ep; no host selector/body. `jF0` entries have relative URL rewritten against dynamic base; distinct schema from SubtitleDto. | **Explicit callsite.** `AB_me.java:2175–2285`. Shared request pipeline; opaque dynamic string semantics. | No independent local captions setting. `/api/subtitles` accepts generic season/episode but forwards to one configured path. |
| A34 | GET · `https://api.filmdoos.com` only when gate selects it (selection unverified) · `/wefeed-mobile-bff/feedback/submit` | Feedback submission. | No query; POST JSON-serialized `yd0`; URL classification can normalize membership/payment category. DTO fields/response unknown. | **Explicit callsite + inferred mirror selection.** `AB_me.java:3654–3714,4604–4624`; `AB_gu.java:68–113`; retry exclusion `AB_QQ1.java:81–94`. Shared middleware signature mechanism documented, endpoint bearer unknown. | No UI/API route. Android `me_feedback` is a local destination; form callback edge not supplied. |
| A35 | Configured Filmdoos gate · `/wefeed-mobile-bff/feedback/upload` | Candidate attachment upload. | **Unknown:** no caller confirms method, body, multipart, headers, or response. | **Candidate/static string.** `AB_gu.java:68–113`; retry exclusion `AB_QQ1.java:86–94`; no direct request builder. | No route or UI. |
| A36 | Host unbound · `/wefeed-mobile-bff/share/shorturl` | Candidate short-URL sharing operation. | **Unknown:** allowlist/string only; verb, parameters, payload, auth and response unknown. | **Candidate/string-only.** `AB_me.java:<clinit>:55–69,727–762`; `interesting_strings.txt:1726–1735`. Generic BFF signer not attributed to this route. | No backend route, OpenAPI operation, or UI caller. |
| A37 | Unknown host within configured account service bases · `/api/v1/account/` (prefix only) | Candidate account/auth/session request surface. | Method/path suffix/query/body/response unknown. Matching interceptor adds `X-Timestamp`, `X-Signature`, `X-Install-Id`; signing helper opaque. 401 signature-expired path can adjust clock; retry-on-429 excludes account prefix. | **Candidate/static code.** `AB_QQ1.java:15–19,35–45,81–88,148–156`; `AB_me.java:2995–3027`. Host candidates reported, not bound. | No OnStream account upstream route. MoviesPro local `/api/auth/*` is a separate native JWT contract; current UI shows Guest placeholder. |
| A38 | Unknown host · `/api/v1/membership/` (prefix only) | Candidate membership/subscription/payment surface. | **Unknown:** no request builder, suffix, verb, body, auth, or response. Membership prefix excluded from shown 429 retry; not in shown account signing prefix list. | **Candidate/static code.** `AB_QQ1.java:15–19,81–94`; local route labels `AB_jg.java:148–159` do not establish HTTP calls. | No membership route/provider in MoviesPro. Local membership state and payment navigation are not remote evidence. |
| A39 | `analytics.filmdoos.com` · `/v1/tokens/issue` | Candidate telemetry token issuance. | POST appears in endpoint-string/report documentation only; body, headers, auth and response unknown. | **Candidate/string-only.** `endpoint_strings.txt:10`; `API_INVENTORY.md:36`; reporter injection is indirect (`MovieBoxApplication.java:503,632–657`). | No backend route/OpenAPI/UI integration. |
| A40 | `analytics.filmdoos.com` · `/v1/events/batch` | Candidate telemetry batch submission. | POST appears in endpoint-string/report documentation only; event contract/body/auth/response unknown. | **Candidate/string-only.** `endpoint_strings.txt:9`; `API_INVENTORY.md:36`; reporter dependency does not prove invocation. | No route/UI integration. |
| A41 | Selected Aoneroom base · `/v2/resolvers/manifest?channel=stable` | Resolver manifest, versions, rollout, integrity metadata. | GET; Accept JSON; optional `If-None-Match`. JSON schema includes version/channel/expiry/providers/script integrity/bridge bounds/runtime resources; ETag stored; 304 handled. | **Explicit callsite.** `AB_Rd.java:31–47`; `AB_me.java:1384–1482`; validator `AB_iF1.java:65–239`; persistence `AB_Ce0.java:934–992`. Unsigned BFF control-plane; optional configured bearer unknown. | Local `/api/bootstrap` may fetch manifest in aggregate, but browser does not call it and backend does not execute resolver scripts. No dedicated manifest route. |
| A42 | Selected Aoneroom base · `/v2/resolvers/killswitch` | Resolver availability/kill-switch state. | No query/body; JSON model validates schema=1, version, expiry; full payload unknown. GET is documented/default, though callsite does not visibly set verb. | **Explicit callsite for request; GET documented.** `AB_me.java:1267–1347`; `AB_iF1.java:51–63`; persistence `AB_Ce0.java:855–861`. No BFF signer shown. | Not fetched by local bootstrap; no equivalent MoviesPro route or resolver gate. |
| A43 | Manifest-selected host · `/scripts/{provider}/sha256-{sha256}.js` | Download manifest-declared resolver JS artifact. | URL/path from validated manifest; Accept JavaScript; GET inferred from URL-only request; bounded by declared size; bytes validated against SHA-256. | **Static code/GET inferred.** `AB_me.java:560–645`; `AB_Ce0.java:218–309`; manifest `manifest.json:7–314`. Auth/host selection unknown. | Not implemented; resolver scripts are explicitly not bundled/executed by MoviesPro. Third-party `runtime_resources` are not added as fixed routes. |

### Additional Aoneroom-family notes

- `GET /wefeed-mobile-bff/subject-api/discover/*` in the old UI inventory is a **mapping inference**, not a directly established remote operation. The current MoviesPro `/api/catalog/discover` is a local route with configurable path/method.
- `POST /v1/api/video` described in the Bollywood report is a legacy/other client operation and not a current bundled Bollywood resolver call. It is recorded in the candidate register below, not treated as confirmed Aoneroom API.
- Shared `GET /wefeed-mobile-bff/subject-api/resource` appearing in ShortTV resolver notes is the canonical resource operation A28, not a second entry.

## 5. Third-party resolver dependencies (separate from Aoneroom APIs)

All rows below are static source/documentary only. Unless marked otherwise, MoviesPro has **no provider-specific route or resolver execution**; its local generic `/api/streams/resolve` is not proof of these integrations. Provider-specific auth mechanisms and tokens are omitted. Dynamic media/CDN delivery is called out separately from metadata/source APIs.

### MovieBox resolver-specific behavior and replacement candidates

The canonical Aoneroom play-info/resource/caption paths referenced by MovieBox resolve are A26–A33 and are not duplicated in this section. MovieBox-specific legacy profiles do not establish a new endpoint where the path is already canonical.

| Operation / class | Method · host · path | Request / response summary | Evidence and MoviesPro mapping |
|---|---|---|---|
| MovieBox H5 detail candidate | GET · `h5-api.aoneroom.com` · `/wefeed-h5api-bff/detail` | Query either `subjectId` or validated `detailPath`; Accept/Referer/client-info. Response expects successful JSON `data.subject` and season metadata. H5 flag is false; auth/signing unknown. | **Disabled candidate.** `moviebox.js:825–894`, `RESOLVER_PROVIDERS.md:13–15`. No H5 path in MoviesPro; local detail view is not equivalent. |
| MovieBox H5 play candidate | GET · `movie-box.co` · `/wefeed-h5api-bff/subject/play` | Query subjectId,se,ep,detailPath,streamSignType; response may contain dash/hls/streams. No signing/bearer evidenced. | **Disabled candidate.** `moviebox.js:896–1003`; flag false. No H5 integration. |
| Media delivery | Player GET, variable path · `sacdn.hakunaymatata.com` or response-derived media host; placeholder `macdn.aoneroom.com` | Resolver returns normalized DASH/HLS/MP4 descriptors and optional response headers; player fetches media. No complete player wire contract. | Static `moviebox.js:2217–2367`; inventory `API_INVENTORY.md:81`. MoviesPro generic media proxy is local/allowlist-controlled; player UI not wired. |
| Replacement bridge | Local JS-to-Java `AndroidResolverBridge.movieBoxReplacementAsync` (not HTTP) | Wrapper args `(identifier,operation,resolution=0,page=1)` for `resource` or `play-info`; async completion envelope unknown. | Explicit local bridge `AB_am2.java:215–218`; Java interface `ResolverJavascriptBridge.java:837–858`. Not implemented in MoviesPro. |
| Replacement `play-info` service | **Unknown HTTP method/host/path** | Resolver operation name only; expected response data.streams array; bridge operation does not expose HTTP request construction. Filmdoos routing is inferred only. | **Candidate/unknown.** `moviebox.js:237–246,553–571,790–823`; membership implementation absent. Not a MoviesPro route. |
| Replacement `resource` service | **Unknown HTTP method/host/path** | Bridge op receives resolution/page; script expects data.list, resolution/pager fields, subject title; no raw service contract. | **Candidate/unknown.** `moviebox.js:208–234,360–438,538–550`; `AB_am2.java:215–218`. No MoviesPro replacement route. |

The report `API_INVENTORY.md:69–79` and `STREAMING_AND_SUBTITLE_FINDINGS.md:13–15` are canonical for shared play-info/resource/captions. Bundled resolver parallel host probing, 401 refresh, page loops, and placeholder recovery are resolver-code behavior, not native/API guarantees.

### Flixer / Aurora

| Operation | Method · host · path | Request/response summary | Evidence; MoviesPro gap |
|---|---|---|---|
| Movie server catalog/source | GET · `plsdontscrapemelove.flixer.gd` · `/api/tmdb/movie/{id}/images` | Numeric TMDB id. Browser-like headers plus generated secure request headers. Decoded payload consumed for server IDs or source descriptors. | `flixer.js:29–132,779–905,1553–1589`. Not wired. One retry after qualifying `INVALID_TIMESTAMP`; local clock offset cache. |
| TV episode server catalog/source | GET · same host · `/api/tmdb/tv/{id}/season/{s}/episode/{e}/images` | Numeric TMDB, season, episode; same response handling as movie. | `flixer.js:29–42,68–132,635–692`. Not wired. |
| Clock sync | GET · same host · `/api/time?t={milliseconds}` | JSON timestamp seconds and optional matching time ms; used for secure header clock. | `flixer.js:1488–1564,1689–1694`; 300s local offset cache, no MoviesPro integration. |
| Runtime JS | GET · same host · `/assets/wasm/img_data.js` | Accept JS; response text; checks expected module exports. | `flixer.js:708–749`; manifest `manifest.json:45–75`. Not loaded by MoviesPro. |
| Runtime WASM | GET · same host · `/assets/wasm/img_data_bg.wasm` | Accept WASM; base64 bytes paired with JS runtime. | `flixer.js:708–749`; manifest `manifest.json:60–72`. Not loaded by MoviesPro. |
| Dynamic media manifest probe | GET · source-provided HLS/DASH URL; dynamic host/path | Only when duration absent; parses HLS/DASH metadata; bounded redirects/timeouts/body. | `flixer.js:994–1177,1348–1354,1664–1670`. Media candidate, not fixed API; not wired. |

Flixer script uses local `AndroidResolverBridge` request, ranking, CDN assessment, result-recording, and persistent-value capabilities. Those are local bridge calls, not remote paths. Provider report: `RESOLVER_PROVIDERS.md:16`; resolver not wired per `BACKEND_WIRING.md:95–106`.

### 67Movies / Orbit

| Operation | Method · host · path | Request / consumed response | Evidence; current UI |
|---|---|---|---|
| TMDB mirror metadata | GET · `db.speedracelight.com` · `/3/{movie|tv}/{id}?append_to_response=external_ids` | Reads title/name, date/year, IMDb id, season count; caches 60s. | `67movies.js:627–667,2750–2752`. No MoviesPro call to this host. |
| Vidlove sources | GET · `api.tungtungtungtungsahur.app` · `/{movie|tv}?id={tmdbId}[&season&episode]&mode=json&sources={provider}&hevc=1` | Tries provider order; response sources/source URLs normalized. | `67movies.js:804–857,2753–2755`. Not wired. |
| Cinezo sources | GET · `proxy1.flikhub.net` or `proxy3.flikhub.net` · `/{movie|tv}?id=...&mode=json&sources={moviebox|zendaya|berlin}&hevc=1` | Three requests concurrently; parses `source`. | `67movies.js:860–910,2756–2758`. Not wired. |
| VidFast embed page | GET · `vidfast.vc` · `/{movie|tv}/{tmdbId}[/{season}/{episode}]?autoPlay=true` | Reads server-rendered page config. | `67movies.js:913–970,2824–2831`. Not wired. |
| VidFast server list | POST · `vidfast.vc` · `/[configured API prefix]/7nl-9TS-fx8/{opaque-request}` | Empty JSON body; opaque path/header details intentionally not expanded; reads server records. | `67movies.js:918–940,2824–2831`. Provider route incomplete/opaque; not wired. |
| VidFast server descriptor | POST · `vidfast.vc` · `/[configured API prefix]/-ALDJoIGHQw/{server-data}` | Empty JSON body; consumes descriptor identity/type/url. | `67movies.js:934–951`. Opaque route details intentionally excluded; not wired. |
| VidRock | GET · `vidrock.net` · `/api/{movie|tv}/{tmdbId}[/{season}/{episode}]` | Reads provider source object, accepts compatible HLS descriptor. | `67movies.js:1103–1150,2759–2763`. Not wired. |
| 2Embed player page | GET · `vidsrc.buzz` · `/embed/{movie|tv}/{tmdbId}[/{season}/{episode}]` | Reads inline player configuration. | `67movies.js:1153–1181,2733`. Not wired. |
| 2Embed source list (conditional) | GET · `vidsrc.buzz` · `/pl/api.php?a=sources&...` | Fallback only if inline list unavailable; reads server refs. | `67movies.js:1183–1209`. Not wired. |
| 2Embed source race | GET · `vidsrc.buzz` · `/pl/api.php?a=race&refs=...` | Reads candidate source URLs/types. | `67movies.js:1223–1235`. Not wired. |
| 2Embed play fallback | GET · `vidsrc.buzz` · `/pl/api.php?a=play&ref=...&t=...` | One-reference fallback if race has no usable candidate. | `67movies.js:1233–1235`. Not wired. |
| Vidnest | GET · `new.vidnest.fun` · `/{providerPath}/{movie|tv}/{tmdbId}[/{season}/{episode}]` | Tries provider paths sequentially; response may be streams/sources or proxy descriptors. | `67movies.js:1238–1337,2732–2741`. Not wired. |
| Peachify | GET · `none.eat-peach.sbs` · `/air/{movie|tv}/{tmdbId}[/{season}/{episode}]` | Reads identity and HLS sources. | `67movies.js:1339–1371,2764–2766`. Not wired. |
| VidLink | GET · `vidlink.pro` · `/api/b/{movie|tv}/{opaque-token}[/{season}/{episode}]?multiLang=0` | Token details omitted; reads sourceId/qualities. | `67movies.js:1485–1515,2772`. Not wired. |
| VidSrc data | GET · `data.vidsrcme.ru` · `/api.php?type=...&tmdb=...&stream_urls=` | Reads status/data/stream_urls and possible wasm URL. | `67movies.js:1517–1571`. Not wired. |
| VidSrc runtime module | GET · `data.vidsrcme.ru` · `/wasm.php` (only response-referenced/validated URL) | WASM/base64 resource, provider runtime dependency; internals omitted. | `67movies.js:1573–1618`. Not wired. |
| VidSrc token | GET · response-derived source origin · `/generate.php` | Optional token-like text/JSON response; values omitted. | `67movies.js:1636–1657`. Not wired. |
| Videasy/VidKing seed | GET · `api.speedracelight.com` · `/seed?mediaId={tmdbId}` | Reads nonempty seed. | `67movies.js:1659–1677,2767–2769`. Not wired. |
| Videasy/VidKing sources | GET · same host · `/cdn/sources-with-title?...&enc=2&seed=...` | Identity/title/year/episode params; reads source list; protected payload mechanics omitted. | `67movies.js:1678–1728`. Not wired. |
| 111Movies page | GET · `111movies.net` · `/{movie|tv}/{tmdbId}[/{season}/{episode}]` | HTML; final URL may redirect to Vidlove; otherwise extracts media refs. | `67movies.js:1731–1748,2770`. Not wired. |
| Vidsuper/VidUp embed pages | GET · `vidsuper.net` or `vidup.to` · `/{movie|tv}/{tmdbId}[/{season}/{episode}]` | HTML text scanned for media URL references. | `67movies.js:1750–1777,2575–2591,2771–2774`. Not wired. |
| Vidnest proxy candidate delivery | Player GET, dynamic URL · `megacloud.animanga.fun` or configured worker proxy origins | Candidate URL constructed from returned source data; resolver does not necessarily issue request at construction. | `67movies.js:1287–1333,2742–2747`. Dynamic media, not stable API. |
| Dynamic manifest probe | GET · candidate-provided URL | HLS/DASH metadata/redirect/quality probe with bounds. | `67movies.js:401–552,2091–2120,2778–2784`. Not wired. |

Resolver catalog `listServers` is static/local; bridge request and MoviesPro `/api/streams/resolve` are separate local surfaces. `67movies.js:24–37,2801–2809`; UI has no 67Movies runner.

### CineJoy / Orion

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Server list | GET · `api.wing.st` · `/servers` | No query/body; JSON `servers[]` with name/status; offline filtered, max five; defaults used on failure/empty. | **Explicit static callsite.** `cinejoy.js:34–45,182–206,553–578,654–677`. No CineJoy route/runner. |
| Sealed resolver request | POST · `api.wing.st` · `/g` | Base64 sealed body/response, text/plain content type; resulting envelope expects status 200 and data.stream; full schema/crypto not reproduced. | **Explicit static callsite.** `cinejoy.js:47–142,208–241,295–304,553–578`. No UI integration. |
| Supporting runtime WASM | GET · `api.wing.st` · `/crush.wasm` | Trusted runtime dependency, outside the supplied two-operation family list; mention as dependency, not counted as a listed API operation. | `cinejoy.js:147–177`; manifest `manifest.json:285–291`. Not wired. |

### Movy / Lyra

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Build ID discovery | GET · `www.movy.sx` · `/` | HTML; extracts current Next.js buildId. | `movy.js:152–157,473–489,599–611`. Not wired. |
| Next data detail (**candidate label retained**) | GET · same host · `/_next/data/{buildId}/en/{movie|tv}/{tmdbId}.json` | Reads `pageProps.details`: title, year, IMDb id, season count. Explicit script request, but family classifies path as candidate/live contract unvalidated. | `movy.js:159–180`; `RESOLVER_PROVIDERS.md:19`. No MoviesPro Movy mapping. |
| Seed | GET · `api.wecollege.net` · `/seed?mediaId={tmdbId}` | JSON seed; `ttlMs` noted but not used/cached by reviewed script. | `movy.js:182–200,252–254`; crypto report `CRYPTO_LAYERS.md:14`. Not wired. |
| City sources | GET · same host · `/{city}/sources?...&enc=2&seed=...` | Title/media type/year/TMDB/IMDb and TV coordinates; response is opaque text; consumed descriptor includes sources/playlist/subtitles. No extraction/decryption procedure included. | `movy.js:202–254,356–437,599–613`; provider report `RESOLVER_PROVIDERS.md:19`. Not wired. |

`listServers()` returns local hard-coded city list, not a network endpoint. Movie/TV city sweep behavior and retries in `movy.js` are resolver-local.

### Bingr / Nova

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Movie/TV details | GET · `api.bingr.one` · `/api/details/{movie|tv}/{numericId}` | Reads title/year/format/native title. Common Accept/Content-Type/Referer/WebView-UA. | `bingr.js:125–153,2050–2114,2129–2153`. No Bingr adapter. |
| Anime details | GET · same host · `/api/anime/{numericId}` | Reads title/year/format; identifier provenance/mapping to AniList is unresolved. | `bingr.js:129–160,913–985`; provider report `RESOLVER_PROVIDERS.md:23`. Not wired. |
| Generic stream | POST · same host · `/api/stream` | JSON `{srv,t,id,query:{title,year?,season?,episode?}}`; response sources normalized. | `bingr.js:752–805,1185–1214`. Not wired. |
| Aphelion TV special | GET · same host · `/api/stream/aphelion-tv/{id}/{season}/{episode}` | Used for server s40 TV; response parser same source list. | `bingr.js:758–805`. Not wired. |
| Vidly watch page | GET · `vidly.pro` · `/anime/{numericAnimeId}/{episode}` | HTML/RSC-like text; token scraped for same-resolution request. | `bingr.js:917–964,1049–1054`. Not wired. |
| Vidly anime sources | GET · `vidly.pro` · `/api/sources?kind=anime&anilist=...&e=...&provider=...&t=...` | Response v1 envelope; consumes streams and optional provider roster. Tokens/opaque mechanics omitted. | `bingr.js:932–1024,1041–1047`; `CRYPTO_LAYERS.md:18`. Not wired. |
| Bingr watch browser navigation | Browser navigation (GET interpretation inferred) · `bingr.one` · `/watch/{movie|tv}/{id}[/{season}/{episode}]` | Local browser-session bridge loads page; in-page state is read; internal site HTTP calls opaque. | **Inferred method.** `bingr.js:67–95,826–864`. Not wired. |
| Dynamic manifest probe | GET · source-provided HLS/DASH URL | Inspect duration/quality/redirects; no fixed host/path. | `bingr.js:1375–1461,1540–1659,2156–2160`. Not a stable API. |
| Dynamic HLS segment validation | GET · manifest-derived segment URL | Range bytes 0–4095; validates first segment, dynamic URL. | `bingr.js:1485–1504,1596–1633`. Not wired. |

Bingr `listServers()` is a local catalog operation; Vidly roster may expand from API payloads. Browser navigation’s internal requests are unknown. Generic retry/cache details remain resolver-local. Current UI has no Bingr/Vidly integration.

### ReelShort / Comet

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Book info | GET · `www.reelshort.com` · `/api/video/book/getBookInfo?book_id=...` | Reads title, total, paid marker, chapter ids/serials. Script adds request-signature/client headers (secrets omitted). | `reelshort.js:114–141,338–380,442–480,597–605`. Not wired. |
| Free-chapter play info | GET · same host · `/api/video/book/getFreeChapter?book_id=...&chapter_id=...` | Reads opaque `play_info` and duration; accepted rendition aliases normalized. Opaque transformation details intentionally absent. | `reelshort.js:156–185,261–279`; crypto report `CRYPTO_LAYERS.md:17`. Not wired. |
| Chapter-info fallback | GET · same host · `/api/video/book/getChapterInfo?book_id=...&chapter_id=...` | Only if primary yields no rendition; reads `video_url,duration`. | `reelshort.js:187–207,300–315`. Not wired. |
| HLS delivery reference | Player method unknown · `v-mps.crazymaplestudios.com` · dynamic manifest path | Resolver returns HLS URL and Referer/UA; no media request issued in script. | `reelshort.js:3–8,282–315,536–543`. Dynamic media, no UI wiring. |

### Dramika / embed-host chain

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Movie page | GET · `dramika.com` · `/movie/{slug}/` | HTML title and iframe id=b. | `dramika.js:42–59,62–108,122–145`. Not wired. |
| Series directory | GET · same host · `/drama/{slug}/` or `/tvshow/{slug}/` | HTML episode anchors; chooses requested episode. | `dramika.js:42–59,122–137`. Not wired. |
| Episode page | GET · same host · `/{slug}-episode-{n}/` | HTML title and KissKH iframe. | `dramika.js:125–145`. Not wired. |
| KissKH player page | GET · `kisskh.space` · dynamic iframe path | HTML rows with data-server/data-video for allowed hosts. | `dramika.js:140–153`. Not wired. |
| MixDrop embed | GET · allowlisted MixDrop domains · `/e/{id}/` | HTML yields dynamic MP4 candidate. | `dramika.js:111–119,147–153,213–222,288–292`. Not wired. |
| Streamtape embed | GET · `streamtape.com` · `/e/{id}/` | HTML yields dynamic media URL descriptor. | `dramika.js:111–119,224–249`. Not wired. |
| Vidmoly embed | GET · listed Vidmoly domains · `/embed-{id}.html` | HTML source file ending `.m3u8`. | `dramika.js:111–119,251–257`. Not wired. |
| MixDrop media probe | GET · dynamic `*.mxcontent.net` · dynamic MP4 | Range 0–31; checks MP4 marker; resolver-only probe. | `dramika.js:62–108,218–222,288–310`. Not wired. |
| Streamtape media probe | GET · `streamtape.com` or validated `*.tapecontent.net` | Range 0–31; checks MP4 marker. | `dramika.js:62–108,224–249,288–310`. Not wired. |
| Vidmoly HLS probe | GET · dynamic HTTPS host · `.m3u8` | Text playlist check for `#EXTM3U` and media/variant tags. | `dramika.js:251–257,288–310`. Not wired. |

Dramika resolver local page context is capped at 30 seconds; this is not HTTP caching. Supplied script version is 1.0.1 (`dramika.js:8–9`) while current UI inventory states 1.0.4 (`docs/API_INVENTORY.md:103`); artifact alignment must be checked before implementation.

### AnimePahe / Luna

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Series page | GET · `animepahe.ch` · `/series/{slug}/` | HTML; locates episode link. | `animepahe.js:15–18,36–60,479–486`. Not wired. |
| Episode page | GET · same host · `/{slug}-episode-{number}-english-{subbed|dubbed}/` | HTML title/player iframes. | `animepahe.js:46–60,108–142,479–486`. Not wired. |
| Blogger source lookup | POST · `www.blogger.com` · `/_/BloggerVideoPlayerUi/data/batchexecute?rpcids=WcwnYd` | URL-encoded `f.req`; parsed framed response to MP4 entries. | `animepahe.js:119–177,548–555`. Not wired. |
| OK.ru embed | GET · `ok.ru` · `/videoembed/{id}` | HTML player metadata; derives candidate streams. | `animepahe.js:108–142,179–213,557–562`. Not wired. |
| FlixCloud embed | GET · `flixcloud.cc` · `/e/{id}` | HTML/player page; follow-up endpoint separate. | `animepahe.js:108–142,558–568`. Not wired. |
| MegaPlay embed | GET · `megaplay.buzz` · supported `/stream/...` page forms | HTML yields numeric player id. | `animepahe.js:127–142,326–335,558–564`. Not wired. |
| Vkspeed embed | GET · `vkspeed.com` · `/embed-{id}.html` | HTML; Referer intentionally omitted. | `animepahe.js:132–142,367–408,557–562`. Not wired. |
| Vidmoly embed | GET · `vidmoly.biz` · `/embed-{id}.html` | HTML; source list yields HLS candidate. | `animepahe.js:134–142,410–427,558–562`. Not wired. |
| MegaPlay getSources | GET · same host · `/stream/getSources?id={id}&s=bcdn` | XHR header; response source file and possible caption tracks. | `animepahe.js:326–365`; provider report `RESOLVER_PROVIDERS.md:21`. Not wired. |
| FlixCloud player data | GET · `flixcloud.cc` · `/api/m3u8/{token}` | Text JSON; exact fields dynamic; callback disables retry. | `animepahe.js:284–317,566–571`. Not wired. |
| Media validation probes | GET · dynamic provider HLS/MP4 URLs | HLS text check; MP4 Range 0–31; not a source metadata API. | `animepahe.js:144–213,357–365,574–612`. Not wired; local `/api/media/proxy` is separate. |

### 9anime / Vega

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Title search | GET · `anikototv.to` · `/ajax/anime/search?keyword={title}` | JSON wrapper with result HTML; extracts first watch slug. | `9anime.js:139–151,559–621`. Not wired. |
| Anime ID lookup | GET · same host · `/watch/{slug}/ep-1` | HTML; reads `data-anime-id`. | `9anime.js:135–166,559–621`. Not wired. |
| Episode list | GET · same host · `/ajax/episode/list/{anime_id}` | JSON wrapper/HTML rows; selects episode identifiers and server token. | `9anime.js:62–73,176–194,559–604`. Not wired. |
| Server list | GET · same host · `/ajax/server/list?servers={data-ids}` | JSON wrapper/HTML server rows; local sub/dub filtering. | `9anime.js:75–88,198–209`. Not wired. |
| Server resolve | GET · same host · `/ajax/server?get={data-link-id}` | JSON result.url/skip_data; accepts MegaPlay host. | `9anime.js:213–227`. Not wired. |
| MegaPlay embed | GET · dynamic returned host (expected `megaplay.buzz`) · dynamic path | HTML; reads data-id. | `9anime.js:229–260,559–573`. Not wired. |
| MegaPlay source | GET · `megaplay.buzz` · `/stream/getSources?id={data-id}` | XHR headers; sources/tracks; encrypted branch documented only at catalog level. | `9anime.js:239–252,263–352,382–402`; crypto report `CRYPTO_LAYERS.md:16`. Not wired. |
| HLS/CDN media reference | Player request method not established · dynamic CDN `.m3u8` | Returned HLS master may carry short-lived token; resolver does not fetch it in shown path. | `9anime.js:19–21,277–352,407–433`. Not wired. |
| Caption reference | Downstream method unknown · dynamic track URL | `tracks[]` filtered and returned as subtitle metadata; no provider-specific file fetch contract. | `9anime.js:239–252,382–402`; local `/api/subtitles` is unrelated. |

Resolver uses local bridge `capabilities.request`; local episode page handoff may be reused 30 seconds. Shared GET retry applies only on recognized transport errors; no live capture.

### NetMirror / Nebula

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Config probes | GET sequentially · 24 listed `mobidetect*` HTTPS hosts · `/check.php` | No body/query; no-cache headers, no session cookie; JSON `token_hash` decoded to validated entry URL. | `netmirror.js:14–39,406–615,620–629`. Candidate-type dynamic config discovery; not wired. |
| Playlist reference | GET · dynamic `https://net<digits>.cc` · `/mobile/playlist.php` or `/mobile/{pv|hs|nr}/playlist.php` | Query id,t,tm; PV adds userhash, hd, lang; optional same-origin session cookie. JSON first item sources; source file must include opaque `in`. | `netmirror.js:853–909,406–615`. Not wired. Internal rate-limit ledger is local resolver state. |
| HLS master, platform path | GET · dynamic NetMirror origin · `/mobile/{pv|hs|nr}/hls/{id}.m3u8` (platform-specific) | Playlist-returned `in` required, optional q; resolver probes playlist text, player later fetches. | `netmirror.js:178–215,913–949`. Not wired. |
| HLS master, `nr` alias | GET · same dynamic origin · `/mobile/hls/{id}.m3u8` | Additional accepted `nr` path, same opaque query. | `netmirror.js:915–921`; provider report `RESOLVER_PROVIDERS.md:20`. Not wired. |

These are dynamic third-party/media dependencies, not Aoneroom. The script identifies version 1.11.1 while old UI inventory says 2.1.3; reconcile artifact version before implementation. No actual HLS player lifecycle capture.

### YouTube / Solstice

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Device integrity proof | POST · `deviceintegritytokens-pa.googleapis.com` · `/v1/getPoIntegrityToken` (configured query has omitted key) | Static protobuf body/response; response fields read by parser; values omitted. | `youtube.js:1203–1239,2384`; no local integration. |
| Web proof exchange | POST · `www.youtube.com` · `/api/jnn/v1/{Create|GenerateIT}` | Two sequential JSON+protobuf requests; configured API-key header; challenge/proof details deliberately omitted. | `youtube.js:875–891,996–1021`; no local integration. |
| Prewarm | HEAD · `manifest.googlevideo.com` · `/` | Fire-and-forget best-effort connection prewarm; response ignored. | `youtube.js:70–115,119`; not present in UI. |
| Onesie init | GET · `redirector.googlevideo.com` · `/initplayback` (static query values omitted) | Text parse to same-origin initialization endpoint; query values not reproduced. | `youtube.js:1468–1478,2293`; not wired. |
| Googlevideo delivery | Player GET · `*.googlevideo.com` · `/api/manifest/hls_playlist/...` or `/videoplayback/...` (dynamic) | Resolver returns HLS/MP4 references; direct HLS fetch by resolver not established; progressive preflight may issue bounded GET. Signed query values omitted. | `youtube.js:1933–1965,2062–2065`; validator `AB_vm1.java:9–73`. Media3 player-side behavior is not a captured resolver API. |

Resolver’s `AndroidResolverBridge` calls are local. Do not confuse `manifest.googlevideo.com/api/manifest/hls_playlist/` URL validation with a remote request builder. No UI playback path is connected.

### Cinecat / Pulsar

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Movie details | GET · `api.themoviedb.org` · `/3/movie/{tmdbId}?append_to_response=external_ids&api_key=…` | Reads title, release year, IMDb id. Key omitted. | `cinecat.js:198–215`; no direct UI call. |
| TV details | GET · same host · `/3/tv/{tmdbId}?append_to_response=external_ids&api_key=…` | Reads show title/year/IMDb and seasons. | `cinecat.js:198–232`; not wired. |
| TV season detail | GET · same host · `/3/tv/{tmdbId}/season/{seasonNumber}?api_key=…` | Reads episode list and requested episode id. | `cinecat.js:198–232`; not wired. |
| Engine module discovery | GET/browser fetch · `cinecat.eu` · `/` plus dynamic `/_app/immutable/{module}.js` | Loads page and scans module text for scraper factory; module paths are deployment-dependent. | `cinecat.js:40–64,135–169`. Not wired. |

Cinecat `prepareBrowserSession`, `listSources`, `runAll`, `runSourceScraper`, and `runEmbedScraper` are local bridge/in-page JS calls, not remote HTTP routes. The local picker roster differs from dynamically discovered source roster. Underlying scraper routes are unknown; no endpoint inference.

### Bollywood / Quasar

| Operation | Method · host · path | Contract summary | Evidence; MoviesPro status |
|---|---|---|---|
| Legacy Picashow candidate | GET · host unknown · `/v1/api/video` | Report describes prior server operation, but bundled client port does not request this route; wire parameters/auth/response unknown. | **Candidate.** `bollywood.js:3–8`; `RESOLVER_PROVIDERS.md:26`; cited upstream document unavailable. No MoviesPro mapping. |
| Dynamic play page | GET · selected source host · `/play/` dynamic path | HTML; reads player file/key fields. | `bollywood.js:137–163,612–650,781–800`. Not wired. |
| Dynamic playlist | POST · selected player host/path derived from file (often `/playlist/{file}.txt`) | Empty body; CSRF header from page; response text may be string/JSON/series selection. | `bollywood.js:165–178,382–482,581–594,802–823,1131–1145`. Not wired. |
| Optional manifest fetch | GET · dynamic resolved `.m3u8`/`getm3u8` URL | Resolver fetch only for non-playback purpose; parses resolution ladder. | `bollywood.js:239–259,656–775`. Not UI-integrated. |
| Final media reference | Player GET inferred · dynamic host/path | Resolver returns URL, type, headers; player-side verb/segments unknown. | `bollywood.js:89–134,261–289,979–1042`; no functioning UI playback. |

`listServers()` is local in-memory parsing; bridge calls `cronetRequest`/`request` are local. The shared Aoneroom `/wefeed-mobile-bff/bollywood/{...}` method in `AB_me.java:936` belongs to Aoneroom inventory and is not duplicated here.

### 67Movies details continued: local bridge distinction

The 67Movies static `listServers` and `AndroidResolverBridge.requestAsync` are local-only. The bridge request payload may carry method/url/headers/body/timeout/scope but is not itself a provider API endpoint. Current MoviesPro `/api/streams/resolve` and `/api/media/proxy` are separate local routes and do not run 67Movies. Source: `67movies.js:24–37,2599–2623,2091–2120`; `RESOLVER_PROVIDERS.md:5`; `BACKEND_WIRING.md:95–106`.

## 6. Local bridge and local MoviesPro surfaces (not remote OnStream APIs)

| Local surface | Kind | What it does / current status |
|---|---|---|
| `AndroidResolverBridge.requestAsync`, `requestStreamAsync`, `browserRequest*`, `cronetRequestAsync` | Local JavaScript-to-Java bridge methods | Transport requests from resolver WebView; request object may carry URL/method/headers/body/timeout. Not remote endpoints and not implemented as such in MoviesPro. |
| `rankServersAsync`, `assessCdnHostsAsync`, `recordServerResult`, persistent value read/write, `secureRandomBytes`, `emitResult/complete` | Local bridge capabilities | Ranking, assessment, telemetry/local state/result dispatch; not remote URLs. Provider scripts may call these capabilities. |
| `movieBoxReplacementAsync` | Local bridge method | Dispatches `resource`/`play-info` service names to injected membership service. It does not reveal an HTTP method, host, path, or raw service schema. |
| `prepareBrowserSession` and resolver in-page methods (`listSources`, `runAll`, `runSourceScraper`, `runEmbedScraper`) | Local bridge / in-page JS | Browser context and dynamically loaded resolver engine; no stable remote endpoint contract implied by method names. |
| Android local navigation routes (`player_stream_detail`, `detail_more_details`, `detail_staff_artist`, `me_feedback`, membership/payment routes, `list_short_tv_top_picks`, `player_post_short_video`) | Local UI routes | Navigation labels/params are not remote APIs and do not prove a call edge. |
| MoviesPro `/api/bootstrap` | Local Express GET | Current browser calls it. Dynamic runtime-config mode fetches only `/v2/client-config`; manually configured operator mode may call optional configured bottom-tab/tab-operating/manifest paths. It is a local route, not an Aoneroom endpoint, and does not fetch the kill-switch in dynamic mode. |
| MoviesPro `/api/catalog/*` | Local Express routes | Trending/discover/search/detail/recommendations/suggest/season-info/genres. Providers are optional TMDB or generic authorized upstream; input/response contracts are MoviesPro’s, not direct OnStream API contracts. |
| MoviesPro `/api/streams/resolve` | Local Express GET | The browser can call it for a live-provider item. The backend can invoke configured play-info/resource, then normalize/rank results; this is a partial adapter and has not succeeded against the live service. |
| MoviesPro `/api/subtitles` and `/api/subtitles/convert` | Local Express GET/POST | One configured upstream captions call plus local URL fetch/conversion. Captions endpoints are metadata lookups; subtitle bytes are separate. Current browser does not invoke them. |
| MoviesPro `/api/media/proxy`, `/api/downloads*` | Local Express media/download routes | Range-aware local proxy/download with host allowlists/auth policy. Not remote Aoneroom or resolver routes. |
| MoviesPro `/api/auth/*` | Local MoviesPro JWT utilities | Separate from original OnStream account/membership APIs and signing. |

Current checked-in frontend request map (`client/app.js`): startup calls `/api/bootstrap`, then `/api/providers`; home/discover/trending content remains local preview. When a live provider is ready, search calls `/api/catalog/search`, a live item can call `/api/catalog/detail/:id`, and Watch Now can call `/api/streams/resolve`. No browser call to suggest, season-info, recommendations, or subtitles was found. “Ready” means runtime config was loaded; it is not a live service health check. The latest local bootstrap loaded the Filmdoos routing document, but the signed catalog search still returned HTTP 403. Treat this as checked-in source status, not a claim about other deployments.

## 7. Feature-to-endpoint sequence map for documented OnStream UI concepts

OnStream sequences are derived from Android API callsites and operation purpose. Where its UI-to-method edge was not supplied, the trigger is explicitly qualified as likely/inferred. The MoviesPro status column reflects checked-in local wiring; it is not proof that the live service accepts the request.

| Feature | Evidence-backed sequence | Current MoviesPro status / gap |
|---|---|---|
| Startup/bootstrap | `GET /v2/client-config` on the selected base; resolver manifest/kill-switch and tab/session operations are separate calls with source-specific triggers. Local app also has bundled `appTab.json` fallback. | Browser calls local `/api/bootstrap`. Dynamic mode requests only client-config; the latest authorized bootstrap loaded the fresh-start Filmdoos routing document. MoviesPro does not use the native routing manager, embedded secret fallback, kill-switch, or resolver artifact execution. |
| Home/trending | `POST subject-api/trending/v2`; daily recommendation (`daily-movie-rec`) is a distinct feed operation when invoked. | Browser home/trending feeds remain local preview. The local trending route is not called by the current UI and runtime mode does not enable it. |
| Discover/category/filter | Fetch `filter-items` on tab cache miss → POST `subject-api/list` with selection/filter; ranking tabs may use GET `tab/ranking-list`; genre-top is separate. | UI chips are local; local discover route is generic and does not implement filter metadata, Android body contract, ranking list, or genre-top. |
| Search | Search discovery may load `search-rank/v2`; typing can call `search/suggest`; query results use POST `search/v2`; search seek operation is distinct and opaque. | Browser can call local search after config is loaded. The adapter maps the documented search path/body and filters `host` as the APK helper does, but does not implement rank/seek or the complete Android filter contract; two live searches returned HTTP 403. |
| Title detail | GET `subject-api/get?subjectId=…&se=0`; series may then GET `season-info?subjectId=…`; recommendations are POST `detail-rec` if used. | Browser can fetch detail for a live catalog item. The adapter maps `id` to `subjectId` and adds `se=0`; season-info/recommendations are not wired from the browser, and response schema parity is unverified. |
| Staff detail | `staff-info?staffId=…` and paged `staff-subject-list?staffId&start&end…`. | No staff API/UI implementation; local Android artist route is not a remote call. |
| ShortTV | `shorts/get-info` and `shorts/mini-list` for selected subject/episode window; `shorts/most-trending` for feed. | No ShortTV screen/route/request; local tab JSON is not a service call. |
| Playlist/community | `playlist/content` with page/category selectors; `post/get` for a post; `post/list/immersive/v2` for feed/paging. | No playlist/community pages or backend routes; local Android route names do not show caller linkage. |
| Playback | Subject/season/episode → play-info v1/v2 (the resolver profile has a v2 candidate fan-out) → resource fallback; conditional resource-position/sniff config for placeholder-like entries. | Browser can invoke local `/api/streams/resolve` for live-provider items. Runtime adapter currently uses play-info v1 and a partial resource request; no v2, resource-position, sniff config, or resolver engine. Live playback is unverified. |
| Captions | Stream/resource result → `get-stream-captions` or `get-ext-captions`; localized captions may use `caption-api/get-local-captions`; downstream URL fetch is distinct. | One configurable upstream captions path only; other two not independently addressable. Local conversion route is separate; no active player subtitle flow. |
| Resolver providers | Manifest fetch/validate → JS/WASM artifact load → local resolver operation → remote provider calls through bridge → normalized streams → player. Provider-specific local/server caches and retry logic vary. | Resolver manifests/scripts are documented but not wired/bundled for execution; no AndroidResolverBridge in MoviesPro. A separate authorized sandbox/legal review is required before any provider runner. |
| Account/membership/feedback | Local Android screens suggest possible functions, but no account/membership endpoint suffixes or screen-to-call edges are evidenced. Feedback submit has callsite but form callback unknown. | MoviesPro’s optional JWT is separate; no upstream membership or feedback routes. Do not derive operation contracts from navigation labels. |
| Downloads | MovieBox resolver may use resource range/paging for download; MoviesPro `/api/downloads*` is a local authorized-job API. | Local backend download surfaces exist, but browser/provider wiring is not evidence of OnStream resolver download parity. |

## 8. Incomplete candidates and unknowns

Candidate count for handoff: **17 distinct incomplete/uncertain remote-operation entries** under the count convention above. They are retained separately from confirmed contracts; some appear as candidate rows in the Aoneroom matrix, while others occur in provider sections. This count includes disabled H5 rows and documented-but-unbound legacy or endpoint-string rows. It does not count local bridges or generic unknown media URLs as callable API candidates.

| Candidate | Evidence and unknowns to preserve |
|---|---|
| Novelhub content list | Static path and documented POST; no invocation, request/response DTO, auth, or trigger. `interesting_strings.txt:38`, `API_INVENTORY.md:66`. |
| Feedback upload | Filmdoos gate string and 429 exclusion only; method/body/multipart/response/caller unknown. |
| Share shorturl | Generic path allowlist + string; no request builder, verb, parameters, DTO, auth, or trigger. |
| Account prefix `/api/v1/account/` | Prefix interceptor evidence only; no concrete path/method/body/response/host mapping; signature helper opaque. |
| Membership prefix `/api/v1/membership/` | 429 retry exclusion and local navigation/state only; no endpoint contract/signing. |
| HLS playlist validator reference | `manifest.googlevideo.com/api/manifest/hls_playlist/` is local URL validation; no remote call is established. Not counted as a real endpoint unless a future callsite proves one. |
| Analytics token issue | Endpoint string/documentation; no caller ties to injected analytics reporter; request/response/auth/trigger unknown. |
| Analytics events batch | Endpoint string/documentation; no payload, caller, auth, retry/cache, or trigger evidence. |
| MovieBox H5 detail | Static fallback branch, disabled flag; live host/auth/response not verified. |
| MovieBox H5 subject play | Static fallback branch, disabled flag; no runtime call or live contract. |
| MovieBox replacement play-info | Bridge operation explicit, but injected membership service/HTTP builder absent; host, verb, path, fields, auth unknown. |
| MovieBox replacement resource | Same missing membership implementation; bridge arguments do not establish HTTP params. |
| Movy Next.js data details | Script constructs GET, but family marks path a candidate and live service contract is unverified; preserve candidate label. |
| Picashow `/v1/api/video` | Legacy/report-described GET only; bundled resolver does not call it; host and contract absent. |
| Anikoto/MegaPlay dynamic access details | Provider endpoints are explicit in resolver, but live availability/status, response variants, cookies/redirect behavior remain unverified; do not infer current service guarantees. This candidate qualification applies to live semantics, not callsite existence. |
| NetMirror config entry selection | Static probe loop across 24 candidates; runtime selected host/token_hash response unobserved. Keep host results dynamic. |
| Cinecat scraper engine routes | In-page engine methods are explicit, but underlying HTTP routes/auth/schema are dynamic and unknown; do not promote method names to remote endpoints. |

**Additional preserved gaps:** no runtime JSON for most Aoneroom DTOs; incomplete `AB.Vp0`/`AB.W11` schemas; unknown direct UI caller chain for tab-operating/filter-items; no runtime host/failover order for most Aoneroom calls; no account/membership endpoint suffixes; no feedback form callback; no analytics callsite; incomplete replacement service implementation; unknown NetMirror signed URL/token issuance and actual media player sequence; unknown VidFast opaque protocol; unknown Bingr anime-ID mapping; no complete FlixCloud/MegaPlay live schemas; no complete ReelShort media paths; no direct Cinecat scraper HTTP routes; H5 branch disabled; and resolver source-version discrepancies (Dramika, NetMirror and 9anime inventories). No runtime traffic or live API call can close these gaps in this report.

## 9. Current onstream-ui route map and gap summary

Based on `docs/BACKEND_WIRING.md` and cited source references:

| Current local route/feature | Exists? | Remote relationship / gap |
|---|---:|---|
| `/api/bootstrap` | Yes; browser calls it | Runtime mode fetches the selected-base `/v2/client-config` routing document. Live fallback response was HTTP 200/613 bytes; raw document is kept server-side and status is redacted. |
| `/api/catalog/trending`, `/discover`, `/search` | Yes | Runtime adapter supports source-mapped search only among these operations. Two live API6 searches returned HTTP 403, including a source-matched request without the host query; mock tests verify mapping, not live catalog access. Home/trending/discover remain outside this runtime adapter. |
| `/api/catalog/detail/:id`, `/recommendations/:id`, `/suggest`, `/season-info/:id`, `/genres` | Yes | Runtime detail/suggest/season-info adapters exist; recommendations and discover/trending remain disabled in runtime mode. No filter-items/staff/ranking/ShortTV parity. Live success is unverified. |
| `/api/streams/resolve` | Yes | Backend maps source-observed play-info/resource/captions calls. No live stream response or playback has been verified. |
| `/api/subtitles`, `/api/subtitles/convert` | Yes, backend | One configurable remote caption path plus separate URL fetch/conversion. No distinct mapping for all three caption APIs; browser player path not active. |
| `/api/media/proxy`, `/api/downloads*` | Yes, backend | Generic local Range/allowlist surfaces; no provider host integration proven; production allowlists must be explicit. |
| `/api/auth/*` | Yes, local optional JWT | MoviesPro-native authentication only; not OnStream account/membership API. |
| Resolver bridge/provider APIs | No | 15 scripts and AndroidResolverBridge are intentionally not wired/bundled. Generic local routes are not equivalent. |
| Feedback, membership, analytics, playlist/community, ShortTV | No | No dedicated local route or current browser flow. |

Important gaps before claiming OnStream parity or live end-to-end verification: matching device-specific Android runtime fields in `X-Client-Info` (MoviesPro uses synthetic placeholders), resolving the observed 403 without speculative host/signature changes, exact response schemas, search filters, filter-items/ranking/search-rank/genre-top, staff and ShortTV, dedicated caption dispatch, play-info v2/session/resource-position/sniff logic, and live playback. Do not expose upstream secrets or config inputs to end users.

## 10. Proposed integration phases

1. **Contract freeze and ownership:** use this document as a canonical deduplicated registry. Assign an owner per API plane. Keep Aoneroom app APIs, resolver-control routes, third-party providers, media delivery, local routes, and candidates as separate record types.
2. **Authorized backend-only Aoneroom adapter:** implement only paths/credentials an operator is authorized to use. Add per-operation serializers and response validators from approved schemas; correct `id` to `subjectId`, POST methods/bodies, pagination and host-selector mapping. Keep configuration, keys, base URLs, and allowlists server-side; no user-entered API variables.
3. **Catalog feature parity:** add filter-items, ranking-list, search-rank, genre-top, staff info/filmography, ShortTV, playlist/community only after caller/DTO contracts are reviewed. Keep browser-facing `/api/*` stable and independent of upstream wire contracts.
4. **Playback/captions:** implement v2/resource fallback only with approved upstream and verified server contract; explicitly model session/bootstrap, 401 handling, bounded paging, caption metadata vs caption-byte retrieval, and range proxy allowlists. Add tests for local mock upstream; do not infer CDN permission from the source inventory.
5. **Resolver decision gate:** resolver scripts require separate legal/authorization/security review and a sandbox design; the current product intentionally does not execute them. If approved, pin script artifacts, validate manifest hashes/bridge compatibility, isolate origins/permissions, enforce timeouts and host restrictions, and audit provider-specific data handling. Do not port opaque/protected-source logic from inventory notes.
6. **Frontend wiring:** connect explicit UI actions to local routes only after backend contract tests. Remove misleading local-only affordances or make their unconfigured state clear; add integration tests for bootstrap, search, detail, episode selection, playback, subtitles and download.
7. **Unknowns first:** never implement candidate rows using guessed verbs, fields, or hosts. Seek approved runtime traces/contracts or upstream documentation, preserving secret redaction, before promotion to confirmed integration.

## 11. Future authorized-runtime validation checklist

- Obtain written authorization and an approved test account/environment; do not use personal/user credentials unless explicitly authorized for this integration.
- Record APK/build and resolver script versions; reconcile documented version mismatches (Dramika 1.0.1 vs 1.0.4; NetMirror 1.11.1 vs 2.1.3; 9anime bundled version vs UI inventory).
- Capture only necessary redacted metadata: timestamp, method, host/path template, query field names (not secret values), status, response content type/size, retry/failover outcome, and redacted field paths. Never retain raw tokens, keys, cookies, signed URLs, or private headers.
- Validate request serialization for Aoneroom client-config, bottom-tab, tab-operating, catalog, detail, season, staff, recommendations, playback, captions, and ShortTV; compare DTO field names and method/body placement to approved documentation.
- Verify per-endpoint host selection and failover order rather than assuming the global Aoneroom host list applies uniformly.
- For this owner-authorized integration, use local signing material only server-side; never commit, log, return, or expose values. Validate the source-derived signature with local test vectors, and redact optional authorization tokens.
- Test retry boundaries (429 exclusions, 401 signature-expired branch, timeout/network errors, playback-specific 401 refresh) without generating load or violating provider limits.
- Test manifest conditional GET (`If-None-Match`, 304), integrity/size validation, expiry, rollback prevention, and safe local fallback. Separately verify client-config cache behavior and kill-switch policy before any resolver execution.
- Validate caption metadata URLs separately from fetching caption bytes; constrain URL hosts and formats. Verify media/proxy Range, 206, redirect and If-None-Match behavior only on explicitly allowlisted authorized hosts.
- Confirm MoviesPro frontend actually calls the intended local endpoint and that no operator-only secrets/configuration are serialized to browser responses, logs, analytics, or error payloads.
- Maintain mock contract tests and sanitized fixtures; classify every observed-vs-inferred field and date the capture. Stop on unexpected auth, policy, rate-limit, or access-control responses rather than trying alternate protected-source paths.

## 12. Family-review failures

The provided family review failure list was empty: **none reported**. This does not mean all contracts are complete. The live config response and two failed signed searches do not close the gaps or candidates above; the source set still lacks successful runtime captures for catalog/playback and several callsites/DTO definitions.
