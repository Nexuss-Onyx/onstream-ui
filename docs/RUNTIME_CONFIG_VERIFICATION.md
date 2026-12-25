# MoviesPro runtime configuration and backend verification

## Bottom line

The native app does not fetch a credential DTO from `/v2/client-config`. Its injected routing provider selects a base, then the client appends `/v2/client-config`. On a fresh install, startup reads `last_winner` and falls back to `https://api.filmdoos.com`; a previously stored winner can select a different base. The fetched JSON is a routing document.

The live selected-fallback request returned **HTTP 200, 613 bytes** and included the routing keys `configVersion`, `fallbackApi`, `media_resolution`, `update_config_source`, and `update_config_v2`. The response does not contain the resolver signing/client-information fields expected by the old backend parser.

A separate, source-shaped signed search attempt to the selected fallback returned **HTTP 401**. It used the authorized local signing material and source-derived common headers but did not include the Android-generated `X-Client-Info`; the live BFF request therefore remains unverified. No alternate host or request variant was tried after the 401. No live catalog results or playback were verified.

## What the OnStream source establishes

1. **Selected base and config fetch.** `AB.me.V()` gets the base from an injected provider, the client appends `/v2/client-config`, and the response is capped at 65,536 bytes (`AB_me.java:1090–1105,1166–1175,3586–3619`). Startup loads the stored `last_winner` and uses `https://api.filmdoos.com` when none exists (`MovieBoxApplication.java:537–542`). The app persists a last-known-good routing document and injects a current snapshot (`MovieBoxApplication.java:495–503,625–656`). This is a selected-base path, not evidence of an automatic multi-host config failover loop.

2. **Live config shape.** The observed response is a routing document with `configVersion`, `fallbackApi`, `media_resolution`, `update_config_source`, and `update_config_v2`. The field names are recorded here; routing values are omitted. The `fallbackApi` value is not treated as a credential or an independently verified BFF base.

3. **Resolver credentials are separate.** The resolver fallback DTO is constructed locally in `AB_aM.java` case 10 and uses a local `api6.aoneroom.com` base plus embedded signing material. That local DTO must not be conflated with the fetched routing document. The native signing path calls the Base64 decoder in APK classes `AB.nl0` and `AB.bp` before using the bytes as the HMAC key. No decoded value is reproduced here.

4. **Signed BFF request headers.** The source computes `x-tr-signature` as a timestamp/version envelope containing HMAC-MD5 over uppercase method, newline, and signed path (`AB_me.java:1710–1725,1777–1781`). Common headers include `User-Agent: okhttp/4.12.0`, `X-Play-Mode`, `X-Family-Mode`, `X-Idle-Data`, `X-Client-Info`, and `X-Client-Status` (`AB_me.java:1751–1776`). Without bearer authorization, it derives `X-Client-Token` from the timestamp (`AB_me.java:1812–1828`).

5. **Client information is generated locally.** `X-Client-Info` is serialized from an Android runtime model, including app/build and device/runtime attributes (`AB_me.java:2009–2107`; factory class `AB.x01` in the supplied APK). It is not supplied by the live routing document. MoviesPro accepts this value only through server-side `ONSTREAM_CLIENT_INFORMATION_JSON`; it is never returned publicly. No Android device values are stored in the report.

6. **429 retry boundary.** The native handler retries a qualifying 429 once, excluding account/membership paths and feedback submit/upload (`AB_QQ1.java:81–94`). A 401 signature-expired branch is separate and is not treated as general retry permission. MoviesPro stops failover on 401/403/429 and does not try alternate hosts after an auth failure.

## What MoviesPro implements

- The runtime loader requests the selected config URL, defaulting to the native fresh-start fallback `https://api.filmdoos.com/v2/client-config`. `UPSTREAM_RUNTIME_CONFIG_URL` is a server-only override for an explicitly known selected winner.
- It validates the observed routing-document keys, caps the response at 65,536 bytes, rejects redirects, caches successful data in memory for five minutes, shares concurrent fetches, and uses a short failure cooldown. Public bootstrap responses include status and field names only, never the routing document body or signing values.
- The BFF adapter maps source-observed search, suggest, detail, season-info, play-info, resource, and captions calls. It uses the Base64-decoded server-only signing key, source-shaped common headers, and timestamp-derived client token. It requires valid server-side client-info JSON before making BFF requests; the runtime provider reports not ready when that is missing. Unsupported discover, trending, and recommendations remain disabled in runtime mode.
- The HTTP utility rejects redirects, does not fail over on 401/403/429, and supports exactly one opt-in 429 retry for the source-backed BFF calls. The disabled suggest/season-info route error paths now return the intended 503 instead of a missing-import failure.
- No UI files were changed and nothing was deployed.

## Verification record

| Layer | Result | What it proves |
|---|---|---|
| Source route audit | `last_winner` selected base; fresh-start fallback is `api.filmdoos.com`; client appends `/v2/client-config` | Static Android source behavior; no claim about a particular device's prior winner |
| Live config request (2026-12-25) | HTTP 200, 613-byte routing document | The selected fresh-start fallback served the observed config document in this run |
| Live signed search (2026-12-25) | HTTP 401 | No live catalog access verified; source-generated client-info header was not present; no alternate request was attempted |
| Local tests | `npm test`: 6 passed, 0 failed | Mocked routing document, redaction, signing/header construction, source-shaped operation mapping, response bounds, concurrency, redirect behavior, 429 retry, and existing backend regressions |
| Full live catalog/playback | Not verified | No live detail, play-info, resource, captions, or stream playback success was observed |

## Corrected claim

**MoviesPro now has a locally tested backend adapter for the observed routing-document shape and source-backed BFF request construction. The config endpoint returned HTTP 200, but a signed search returned HTTP 401, so live catalog and playback access are not verified end-to-end.** The runtime provider remains disabled until valid client-info JSON is configured server-side.

## Related source and implementation files

- Base selection and signature/header construction: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_me.java`
- Startup winner persistence and fallback: `../onstream-rev-review/re_artifacts/jadx/snippets/com_community_newroom_MovieBoxApplication.java`
- Separate local resolver fallback construction: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_aM.java`
- Client-info factory and signing helpers: classes `AB.x01`, `AB.nl0`, and `AB.bp` in the supplied APK
- Retry handler: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_QQ1.java`
- MoviesPro implementation/tests: `server/src/providers/runtime-config.js`, `server/src/providers/upstream.js`, `server/src/utils/http.js`, `server/test/runtime-config.test.js`, `server/test/http.test.js`
