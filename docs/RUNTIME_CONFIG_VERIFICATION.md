# MoviesPro runtime configuration and backend verification

## Bottom line

The native app does not fetch a credential DTO from `/v2/client-config`. Its injected routing provider selects a base, then the client appends `/v2/client-config`. On a fresh install, startup reads `last_winner` and falls back to `https://api.filmdoos.com`; an already-stored winner can select another base. The fetched JSON is a routing document.

The selected-fallback config request returned **HTTP 200, 613 bytes** with `configVersion`, `fallbackApi`, `media_resolution`, `update_config_source`, and `update_config_v2`. It did not supply BFF signing material or client information.

A corrected source-shaped live search used the APK’s OnStream package/version/build constants, a synthetic backend-only client profile, the native Base64 HMAC output encoding, the documented search body, and the selected fresh-start fallback. It returned **HTTP 401**. That response establishes no live catalog access and does not identify which upstream requirement was rejected. No alternate host or request variant was tried after the 401; detail and playback were not attempted.

## What the OnStream source establishes

1. **Selected base and config fetch.** `AB.me.V()` gets the base from an injected provider, the client appends `/v2/client-config`, and the response is capped at 65,536 bytes (`AB_me.java:1090–1105,1166–1175,3586–3619`). Startup loads the stored `last_winner` and uses `https://api.filmdoos.com` when none exists (`MovieBoxApplication.java:537–542`). The app persists a last-known-good routing document and injects a current snapshot (`MovieBoxApplication.java:495–503,625–656`). This is a selected-base path, not evidence of automatic multi-host config failover.

2. **Live config shape.** The observed response is a routing document with `configVersion`, `fallbackApi`, `media_resolution`, `update_config_source`, and `update_config_v2`. Routing values are omitted here. `fallbackApi` is not treated as a credential or as an independently verified BFF base.

3. **Resolver credentials are separate.** The resolver fallback DTO is constructed locally in `AB_aM.java` case 10 and uses a local `api6.aoneroom.com` base plus embedded signing material. That DTO must not be conflated with the fetched routing document. Native signing material is Base64-decoded before use as the HMAC key; no decoded value is reproduced here.

4. **Signed BFF headers.** The source computes `x-tr-signature` as a timestamp/version envelope containing HMAC-MD5 over uppercase method, newline, and signed path (`AB_me.java:1710–1725,1777–1781`). `AB.bp.b` Base64-encodes the HMAC bytes. Common headers include `User-Agent: okhttp/4.12.0`, `X-Play-Mode`, `X-Family-Mode`, `X-Idle-Data`, `X-Client-Info`, and `X-Client-Status` (`AB_me.java:1751–1776`). Without bearer authorization, `X-Client-Token` is derived from the timestamp using an MD5 hex digest (`AB_me.java:1812–1828`).

5. **Client information is constructed locally.** `X-Client-Info` serializes the `AB.y01` model through `AB.w01` and the request helper `AB.me.m`; it is not returned by `/v2/client-config`. The OnStream application applies package `com.community.newroom`, version `os.3.0.15.5000.03`, and code `50050003` (`MovieBoxApplication.java:547–550`). The factory reads Android OS release, brand/model, locale, network, time zone, and SIM operator locally; it uses local advertising-ID/Android-ID preferences and a persisted fallback UUID (`AB.x01`). For the ordinary search request path, `AB.me.m` selects install channel `ps` and generates a request `device_id` UUID (`AB_me.java:2047–2081`).

   MoviesPro now constructs the same 24-field DTO schema without reading an owner device. The default search JSON serializes 16 fields: the 15 required DTO fields plus non-null `install_ch=ps`; the eight optional child/build/mode fields are omitted while unset. It uses the three OnStream app constants, `install_store=gp`, a new backend-generated UUID for per-request synthetic `device_id`, and a separate process-local synthetic UUID under `gaid`. Unavailable runtime values use explicit synthetic placeholders (`os_version`, brand/model=`unknown`; language=`und`; network=`NETWORK_UNKNOWN`; region and SIM code empty; timezone=`UTC`). They are not actual Android, SIM, network, or owner-device data. `ONSTREAM_CLIENT_INFORMATION_JSON` remains an optional, validated server-only override; an app user does not need to provide it.

6. **429 retry boundary.** The native handler retries a qualifying 429 once, excluding account/membership paths and feedback submit/upload (`AB_QQ1.java:81–94`). A 401 signature-expired branch is separate and is not general retry permission. MoviesPro does not fail over on 401/403/429.

## What MoviesPro implements

- The runtime loader requests the selected config URL, defaulting to the native fresh-start fallback `https://api.filmdoos.com/v2/client-config`. `UPSTREAM_RUNTIME_CONFIG_URL` is a server-only override for a known selected winner.
- It validates the observed routing-document keys, caps the response at 65,536 bytes, rejects redirects, caches successful data in memory for five minutes, shares concurrent fetches, and uses a short failure cooldown. Public bootstrap responses include status and field names only, never the routing document body or signing values.
- The BFF adapter maps source-observed search, suggest, detail, season-info, play-info, resource, and captions calls. It builds the APK-shaped client-info profile by default; the JSON environment value is an optional server-only override. It uses the server-only Base64-decoded signing key, Base64 HMAC output, source-shaped common headers, and timestamp-derived client token. Runtime calls require the signing key; a supplied invalid profile override blocks the call. Unsupported discover, trending, and recommendations remain disabled in runtime mode.
- The HTTP utility rejects redirects, does not fail over on 401/403/429, and supports one opt-in 429 retry for source-backed BFF calls. Local tests cover profile key order and required values, generated-ID behavior, override validation, signing/header construction, routing-document handling, response bounds, concurrency, and retry behavior.
- No UI files were changed and nothing was deployed.

## Verification record

| Layer | Result | What it proves |
|---|---|---|
| Source route audit | `last_winner` selected base; fresh-start fallback is `api.filmdoos.com`; client appends `/v2/client-config` | Static Android source behavior; no claim about a particular device's prior winner |
| Live config request (2026-12-25) | HTTP 200, 613-byte routing document | The selected fresh-start fallback served the observed config document in this run |
| Corrected live signed search (2026-12-25) | HTTP 401 | Request included synthetic APK-shaped client-info and Base64 HMAC output; live catalog access remains unverified; no alternate host or request variant was tried |
| Local tests | `npm test`: 9 passed, 0 failed | Client-info DTO and generated IDs, server-only override validation, HMAC/header and request mapping, redaction, response bounds, concurrency, redirect behavior, 429 retry, and existing backend regressions |
| Live detail/playback | Not tested after search 401 | No live detail, play-info, resource, captions, or stream playback success was observed |

## Corrected claim

**MoviesPro has a locally tested backend adapter for the observed routing-document shape and source-derived BFF request construction, including automatic synthetic client-info. The config endpoint returned HTTP 200, but the corrected signed search returned HTTP 401; live catalog and playback access are not verified end-to-end.** The runtime provider can construct the request without app-user variables, but this live auth failure remains the concrete upstream blocker.

## Related source and implementation files

- Native base selection, signer, headers, and client-info helper: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_me.java`
- Search request body and host selector: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_t01.java:2726–2799`
- Startup winner persistence and OnStream app constants: `../onstream-rev-review/re_artifacts/jadx/snippets/com_community_newroom_MovieBoxApplication.java`
- Client-info DTO/factory classes: `AB.w01`, `AB.x01`, and `AB.y01` in the supplied APK
- Separate local resolver fallback construction: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_aM.java`
- Retry handler: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_QQ1.java`
- MoviesPro implementation/tests: `../server/src/providers/runtime-config.js`, `../server/src/providers/client-info.js`, `../server/src/providers/upstream.js`, `../server/src/utils/http.js`, `../server/test/client-info.test.js`, `../server/test/runtime-config.test.js`
