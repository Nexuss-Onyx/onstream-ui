# OnStream runtime configuration and MoviesPro: evidence vs implementation

This document separates what the supplied OnStream source evidence shows from what MoviesPro currently implements. The OnStream findings are static reverse-engineering evidence, not a live service contract. See [`RUNTIME_CONFIG_VERIFICATION.md`](RUNTIME_CONFIG_VERIFICATION.md) for the local implementation and the last authorized runtime result.

## What the OnStream source shows

### Runtime configuration request

The client constructs **`GET /v2/client-config`** by appending the path to a normalized base returned by its routing service. The built-in primary base is `https://api6.aoneroom.com`; a separate static list declares `api4sg`, `api5`, `api4`, and `api3` Aoneroom bases. The config-request callsite itself does not show a loop across those fallback hosts, so do not claim that the config endpoint is retried across all of them.

The app persists a last-known-good routing document and supplies a current-routing snapshot to the client. Static excerpts establish that routing can influence the selected base, but they do not establish which base was selected for a particular run or the exact refresh cadence.

The response DTO contains `base_url`, `gateway_secret`, `client_information`, `user_agent`, and optional `authorization_token`. Values are sensitive and are not repeated here. The native app also has a built-in fallback configuration; MoviesPro intentionally does not extract or reuse APK-embedded credentials.

**Source locations:** `../onstream-rev-review/re_artifacts/jadx/snippets/AB_me.java:1090-1105, 3586-3619`; `AB_He.java:11-15`; `AB_xF1.java:14-20`; `com_community_newroom_MovieBoxApplication.java:495-503, 625-656`; `AB_am2.java:194-207`.

### Downstream requests

The static evidence documents Aoneroom `/wefeed-mobile-bff/*` operations for catalog/search/detail and playback. The signed BFF request path constructs `x-tr-signature` and common client headers, while the client-config request is built separately and is documented as unsigned. The source establishes request construction and DTO parsing, not current server acceptance or complete response schemas.

The bundled MovieBox resolver explicitly fans out configured candidate hosts for its `play-info/v2` path. That behavior is limited to that resolver operation and must not be generalized to `/v2/client-config` or every catalog request.

A static review found no app-side TMDB catalog API call in the inspected native-client code; this is a source finding, not proof about every possible deployment or external resolver. Third-party resolver assets are outside MoviesPro's runtime implementation.

## What MoviesPro implements

- Runtime mode requests only the documented `/v2/client-config` endpoint from its server process. By default that is `https://api6.aoneroom.com/v2/client-config`; an optional override is restricted to the documented Aoneroom hosts and the same config path.
- Returned config values stay in server memory. Public bootstrap/provider responses expose readiness metadata, not credentials.
- MoviesPro does not consume OnStream's persisted routing document and does not use the native embedded fallback. Its default runtime-config fetch has one candidate URL; the returned `base_url` is used for later supported API requests.
- The browser home/discover feeds remain local preview content. After config is loaded, search/detail/playback requests can be attempted for live-provider items, but a loaded config is not a health check.
- The adapter is partial: it does not reproduce all native client headers and routing behavior; playback v2 and full resource fallback semantics are not implemented as the native resolver does. Response mapping remains subject to live schema verification.

## Runtime and test status

During the previous explicitly authorized local run on 2026-12-25, `GET /v2/client-config` returned **HTTP 404** from `api6.aoneroom.com` and the four documented Aoneroom fallback hosts. The local `/api/bootstrap` route returned HTTP 200 with runtime config marked unavailable and no config values exposed. No live search, detail, play-info, resource, captions, or stream playback request was completed.

MoviesPro's automated tests use loopback/mock upstreams. They demonstrate local request handling and redaction, not successful access to Aoneroom. The current task did not retry private upstream requests.

## Corrected summary

The source-backed endpoint remains **`/v2/client-config`**, appended to the native client's selected base; no different endpoint is established. MoviesPro has a locally tested partial adapter, but its latest authorized runtime-config attempt returned 404 and live backend end-to-end behavior is **not verified**. Do not describe it as having the exact same OnStream bootstrap or as a proven live movie service.
