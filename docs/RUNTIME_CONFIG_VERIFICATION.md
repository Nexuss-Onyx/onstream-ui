# MoviesPro runtime configuration: source audit and verification status

## Bottom line

The source evidence supports **`GET /v2/client-config`** as OnStream's runtime-configuration path. It does not support a different endpoint. The Android client appends that path to a base selected through its routing service; `https://api6.aoneroom.com` is the built-in primary base. The source does **not** establish that the config request itself fans out across the separate fallback-host list.

MoviesPro implements a server-side request to the same path and keeps returned values out of browser responses. Direct probes of `/v2/client-config` on `api6.aoneroom.com` and four separately documented Aoneroom hosts each returned **HTTP 404**; this does not mean the native client tried those hosts as a failover sequence. No config payload was obtained, and no live search, detail, play-info, or resource request could be verified. The previous claim of a verified live end-to-end backend is incorrect: local tests cover mock upstreams, not the private service.

## What the OnStream source establishes

The following is static evidence from the supplied decompiled source and reports, not a live capture:

1. **The request path is built from a selected base.** In `../onstream-rev-review/re_artifacts/jadx/snippets/AB_me.java:1090-1105`, the client awaits `V()`, appends `/v2/client-config`, and builds a JSON request. `V()` delegates to an injected routing service and normalizes the returned base (`AB_me.java:3586-3619`). The primary base is initialized as `https://api6.aoneroom.com` (`AB_me.java:110-115`). The application persists a last-known-good client-routing document and injects a `currentRoutingSnapshot` provider (`com_community_newroom_MovieBoxApplication.java:495-503, 625-656`). Static snippets do not prove which dynamic route was active for a particular run.

2. **The fallback list is not proof of config-request failover.** `AB_He.java:11-15` declares `api4sg`, `api5`, `api4`, and `api3` Aoneroom bases. The bundled MovieBox resolver has an explicit multi-host candidate flow for its `play-info/v2` resolver path (`../onstream-rev-review/re_artifacts/decoded/assets/resolvers/moviebox.js:1335-1399`). That is endpoint-specific behavior; the client-config callsite does not show the same loop. Do not describe the four hosts as confirmed `/v2/client-config` failover.

3. **The config response fields are known, but values are sensitive.** The DTO serializer lists `base_url`, `gateway_secret`, `client_information`, `user_agent`, and optional `authorization_token` (`AB_xF1.java:14-20`). The returned `base_url` and runtime values are passed into the MovieBox resolver runtime (`AB_am2.java:194-207`; resolver usage is in `moviebox.js`). No values are reproduced here.

4. **The config request is separate from signed catalog requests.** The config callsite builds the request without using the signed BFF request builder. Static evidence documents `x-tr-signature` and common client headers on the `/wefeed-mobile-bff/*` request path (`AB_me.java:1666-1682, 1710-1781`; `reports/API_INVENTORY.md:26-35`). It does not establish that missing BFF headers explain a 404 from `/v2/client-config`; the repository does not reveal the server's 404 policy.

5. **Invocation timing is not a live guarantee.** The application wires the runtime-config callback, and the resolver manager invokes it during resolver assembly (`AB_am2.java:194-207`). The available static excerpts do not establish a guaranteed request on every cold launch, exact refresh cadence, or runtime host selection.

6. **The native app has an embedded fallback that MoviesPro does not.** Static reports identify a built-in fallback configuration in the native app, with sensitive values redacted (`reports/ONSTREAM_BOOTSTRAP_NO_TMDB.md:12-14`). MoviesPro intentionally does not copy or use APK-embedded secrets; it cannot claim the same fallback behavior.

## What MoviesPro currently implements

- `server/src/providers/runtime-config.js` defaults to `https://api6.aoneroom.com/v2/client-config`, restricts endpoint and returned-base hosts, caps the response at 64 KiB, caches successful config in server memory for five minutes, and keeps credential values out of public status responses. With the default runtime profile it attempts only the configured/default config URL; it does not reproduce OnStream's routing-document machinery or native embedded fallback.
- `server/src/providers/upstream.js` maps documented dynamic operations to search, suggest, detail, season-info, play-info v1, resource, and captions paths. The adapter is partial: it does not implement the full Android client header set, play-info v2 resolver behavior, every resource fallback, or all source-observed response shapes. Static source evidence is not a substitute for an approved server contract.
- `client/app.js` calls local `/api/bootstrap`; when config is available it enables live-request paths for search, detail, and playback on items returned by the configured provider. Home feeds remain local preview content. A config-loaded status is not an upstream health check and does not prove those requests will succeed.

## Verification record

| Layer | Result | What it proves |
|---|---|---|
| Source endpoint audit | `/v2/client-config` confirmed as the documented path; no alternate config path identified | Static construction and DTO evidence only |
| Prior authorized direct host probes (2026-12-25) | HTTP 404 for `/v2/client-config` on `api6.aoneroom.com`, `api4sg.aoneroom.com`, `api5.aoneroom.com`, `api4.aoneroom.com`, and `api3.aoneroom.com` | No config payload was obtained from those five URLs in that run; this does not prove native retry order, all dynamic routing candidates, or future availability |
| Local MoviesPro bootstrap | Local `/api/bootstrap` returned 200 with runtime config unavailable; public response contained no credential properties | Local app route and redaction behavior, not upstream success |
| Live catalog/playback calls | Not performed because no runtime config was available | Search, detail, play-info, resource, captions, and stream playback remain unverified live |
| Automated tests | Tests use loopback/mock upstreams; `server/test/aoneroom.test.js` also exercises an operator-configured mock profile | Local request mapping and backend logic only, not end-to-end service availability |

The current task did not retry private upstream requests. A new authorized live check would be needed after an approved config endpoint or access path is supplied.

## Corrected claim

Use this description: **“MoviesPro has a locally tested, partial server-side adapter for the documented runtime-config and catalog/playback request contracts. Direct probes of `/v2/client-config` on the built-in primary and four separately documented Aoneroom hosts returned 404. Live backend end-to-end behavior has not been verified.”**

Do not say that MoviesPro has the exact same OnStream bootstrap, that the live backend is verified end-to-end, that client-config uses all fallback hosts, or that local mock-test success demonstrates live catalog or playback functionality.

## Related source files

- OnStream callsite and base selection: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_me.java`
- OnStream host declarations: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_He.java`
- OnStream runtime DTO fields: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_xF1.java`
- Native routing/bootstrap context: `../onstream-rev-review/re_artifacts/jadx/snippets/com_community_newroom_MovieBoxApplication.java`, `AB_am2.java`
- Static endpoint inventory and evidence limits: `../onstream-rev-review/reports/API_INVENTORY.md`, `RUNTIME_CAPTURE_GUIDE.md`
- MoviesPro runtime implementation: `server/src/providers/runtime-config.js`, `server/src/providers/upstream.js`, `client/app.js`
