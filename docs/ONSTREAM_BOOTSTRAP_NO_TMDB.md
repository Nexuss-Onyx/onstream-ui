# OnStream runtime configuration and MoviesPro: evidence vs implementation

This document separates what the supplied OnStream source shows from what MoviesPro implements. Static APK evidence establishes request construction, not current server acceptance or complete response schemas. See [`RUNTIME_CONFIG_VERIFICATION.md`](RUNTIME_CONFIG_VERIFICATION.md) for current live results and test boundaries.

## What the OnStream source shows

### Separate config and BFF bases

- The app fetches `GET /v2/client-config` by appending that path to the selected routing base. On a fresh install, startup initializes `last_winner` to `https://api.filmdoos.com`; a persisted winner may select another base (`MovieBoxApplication.java:537–542`, `AB_me.java:1090–1105,3586–3619`). The request callsite does not establish automatic iteration over the separately listed Aoneroom hosts.
- Ordinary signed BFF calls use a different default: `AB.me` initializes `A` to `https://api6.aoneroom.com`, and dispatch chooses a request-specific base only when one is supplied (`AB_me.java:108–116,1522–1560`). The search call passes no base override, so it uses API6.
- The observed `/v2/client-config` response is a routing document with keys `configVersion`, `fallbackApi`, `media_resolution`, `update_config_source`, and `update_config_v2`. It does not supply the BFF signing material or client information. The local resolver fallback DTO in `AB_aM.java` case 10 is separate; MoviesPro does not reuse embedded APK signing values.

### Signed BFF request behavior

- The BFF helper builds `x-tr-signature` from the timestamp/version envelope and HMAC-MD5 of uppercase method, newline, and signed path; `AB.bp.b` encodes the HMAC bytes as Base64 (`AB_me.java:1710–1725,1777–1781`). The helper can canonicalize query parameters into the signed path when request flags enable it.
- The search call constructs a DTO containing `host=moviebox.ph`, but its host-inclusion flag is false; the helper removes `host` before dispatch. Its query-signing flag is off, so the search signature covers the path without a query (`AB_t01.java:2726–2799`; `AB_me.java:1574–1594,1611–1725`). The request body contains `keyword`, `page`, and `perPage=10`, with optional filters.
- Common headers include `User-Agent: okhttp/4.12.0`, play/family/idle modes, client-info, and client-status. Without bearer authorization, the app derives `X-Client-Token` from the timestamp using MD5 (`AB_me.java:1751–1776,1812–1828`).

### Client information is local

`X-Client-Info` is serialized from an Android model; it is not fetched from `/v2/client-config`. Startup applies package `com.community.newroom`, version `os.3.0.15.5000.03`, and code `50050003` (`MovieBoxApplication.java:547–550`). The factory reads device/runtime values such as OS release, brand/model, locale, network, timezone, SIM operator, and local identifiers (`AB.x01`). Ordinary requests select install channel `ps` and generate a per-request `device_id` (`AB_me.java:2047–2081`).

## What MoviesPro implements

- Runtime mode fetches `https://api.filmdoos.com/v2/client-config` by default. The server validates the observed routing-document shape, keeps values in memory, and returns redacted status only.
- Production BFF calls use the source-backed API6 default separately from the config URL. The runtime search adapter sends the documented POST body, omits the filtered `host` query, and signs the path with Base64 HMAC output. Tests use loopback mocks.
- MoviesPro creates the APK-shaped client-info DTO without reading an owner device. It uses the static app constants, generated backend IDs, and explicit placeholders for unavailable Android runtime values; these placeholders are not actual device data. An optional profile override remains server-only.
- The adapter is partial: it maps supported search, suggest, detail, season-info, play-info v1, resource, and caption operations, but does not reproduce the full Android runtime profile, all request variants, or the resolver’s playback flow. Home/discover/trending remain local preview content.

## Runtime and test status

- `GET /v2/client-config` on the fresh-start Filmdoos base returned **HTTP 200, 613 bytes**; the local bootstrap also reported that routing document available.
- Two live signed search requests to the API6 BFF base returned **HTTP 403**. The first included the host query; after source verification, the second omitted it and still returned 403. The response did not identify the rejected requirement. No other host or signature variant was tried.
- Detail, play-info, resource, captions, and playback were not attempted because search remained denied. The local test suite passes **9/9**; tests use mocks and do not prove live API availability.

## Corrected summary

The source confirms that config retrieval and ordinary BFF requests use separate bases: fresh-start config uses Filmdoos, while the search request uses API6 with no outgoing `host` query. MoviesPro now matches those source details and passes its local tests. The config fetch is live, but the source-matched signed search still returns HTTP 403, so catalog, detail, and playback access are **not verified end-to-end**. The 403 cause remains unknown, and the synthetic client-info still differs from Android runtime values. No UI files were changed and nothing was deployed.
