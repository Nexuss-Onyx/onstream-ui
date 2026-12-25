# MoviesPro runtime configuration and backend verification

## Bottom line

The native app fetches `/v2/client-config` from a selected routing base. On a fresh install, startup initializes `last_winner` to `https://api.filmdoos.com`; the response is a routing document, not a credential DTO. The observed request returned HTTP 200 with a 613-byte document containing `configVersion`, `fallbackApi`, `media_resolution`, `update_config_source`, and `update_config_v2`.

That config host is separate from the ordinary signed BFF base. The native API client constructor sets `https://api6.aoneroom.com` as its default, and request dispatch uses a request-specific base only when one is supplied. The search call supplies no base override. MoviesPro now fetches config from Filmdoos and targets API6 for production BFF calls.

Two live API6 search attempts returned HTTP 403. The first included `host=moviebox.ph`; source inspection then confirmed that the APK’s search request disables host inclusion and the helper removes that query parameter. A second request omitted `host` and still returned HTTP 403. No other host or signature variant was tried. The 403 does not identify the rejected requirement; detail and playback were not attempted.

## What the OnStream source establishes

1. **Selected config base.** `AB.me.V()` gets a base from an injected provider and appends `/v2/client-config`; startup uses the persisted `last_winner` or `https://api.filmdoos.com` when absent (`AB_me.java:1090–1105,3586–3619`; `MovieBoxApplication.java:537–542`). This is not evidence of automatic multi-host config failover.

2. **Config response shape.** The observed document contains routing keys only. The `fallbackApi` field is not treated as a credential or as a verified BFF base.

3. **Separate BFF base and search flags.** `AB.me` initializes its ordinary BFF default to `https://api6.aoneroom.com`; dispatch uses request `base` override `p49.f` or that default (`AB_me.java:108–116,1522–1560`). The search call passes a null base override and a false host-inclusion flag (`AB_t01.java:2796–2799`; request DTO defaults from the APK). The helper removes `host` when that flag is false (`AB_me.java:1574–1594`). The search request’s query-signing flag is off, so its HMAC uses the path without a query; the helper can canonicalize query values for other flagged requests (`AB_me.java:1611–1725`).

4. **Resolver credentials are separate.** The local resolver fallback DTO in `AB_aM.java` case 10 is distinct from `/v2/client-config`. Embedded APK signing material is not used by MoviesPro and is not reproduced here.

5. **Signed BFF headers.** The source computes `x-tr-signature` as a timestamp/version envelope containing HMAC-MD5 over uppercase method, newline, and signed path (`AB_me.java:1710–1725,1777–1781`). `AB.bp.b` Base64-encodes the digest bytes. Common headers include `User-Agent: okhttp/4.12.0`, play/family/idle modes, client-info, and client-status. Without bearer authorization, `X-Client-Token` is derived from the timestamp with MD5 hex (`AB_me.java:1751–1776,1812–1828`).

6. **Client information is constructed locally.** `X-Client-Info` comes from the Android `AB.y01` model and helper, not from `/v2/client-config`. Startup applies package `com.community.newroom`, version `os.3.0.15.5000.03`, and code `50050003` (`MovieBoxApplication.java:547–550`). The factory reads OS release, brand/model, locale, network, timezone, SIM operator, and local identifiers (`AB.x01`). For normal requests it uses install channel `ps` and a per-request device UUID (`AB_me.java:2047–2081`).

   MoviesPro constructs the same DTO schema without reading an owner device. Its profile uses generated identifiers and placeholders rather than Android runtime/local values; `/v2/client-config` does not supply those values. The source factory escapes client-info characters outside printable ASCII as `\uXXXX` (`AB_me.java:2082–2099`); MoviesPro now mirrors that encoding. The current `install_store=gp` remains a synthetic backend value, not a confirmed native value from the available field-mapping excerpt. `ONSTREAM_CLIENT_INFORMATION_JSON` remains a server-only optional override.

7. **Filtered-search DTO.** The APK builds top-level `page`, `perPage=10`, and `keyword`, then optional `tabId`, `sortBy`, and `order`; filters are nested under `filters` (`AB_t01.java:2753–2792`). That object uses integer `yearMin`/`yearMax`, list-valued singular keys `genre`/`country`, and `hasResourceOnly: true` only when enabled. MoviesPro now emits that shape from its plural route inputs. This correction applies to filtered searches; it does not explain the earlier unfiltered HTTP 403.

8. **Retry boundary.** The native handler retries a qualifying 429 once, with exclusions; it has a separate 401 signature-expired branch (`AB_QQ1.java:81–94`). MoviesPro does not fail over on 401/403/429.

## What MoviesPro implements

- Runtime config fetch defaults to `https://api.filmdoos.com/v2/client-config`, validates the observed routing-document keys, caps responses at 65,536 bytes, rejects redirects, caches successful data in memory for five minutes, and redacts document values from public bootstrap output.
- Production BFF requests default to the APK-proven `https://api6.aoneroom.com` base; tests use a loopback mock. Runtime search omits the host query filtered by the native helper and now serializes filtered criteria under the APK's nested `filters` object with integer year bounds, list-valued singular keys, and a true-only boolean. It uses the server-side signing material, Base64 HMAC output, common client headers, timestamp-derived client token, and synthetic client-info with APK-style Unicode escaping.
- Supported runtime mappings include search, suggest, detail, season-info, play-info, resource, and captions. Unsupported discover, trending, and recommendations remain disabled. The adapter is partial and does not reproduce the complete Android client-info runtime values or every request flow.
- The HTTP utility rejects redirects, does not fail over on 401/403/429, and supports one bounded 429 retry where enabled. No UI files were changed and nothing was deployed.

## Verification record

| Layer | Result | What it proves |
|---|---|---|
| Source route audit | Fresh-start config base `api.filmdoos.com`; ordinary BFF default `api6.aoneroom.com`; search has no base override and no outgoing host query | Static APK behavior; not a claim about a device’s persisted winner |
| Live config fetch | HTTP 200, 613-byte routing document; bootstrap also loaded the selected `api.filmdoos.com` config | The config endpoint and document shape were available in this run |
| Live signed search | Two API6 requests returned HTTP 403; the second omitted `host` per the APK helper | No catalog results; the status does not reveal the rejected requirement |
| Local tests | `npm test`: 10 passed, 0 failed | DTO/profile behavior, Unicode escaping, nested filtered-search mapping, signing/header construction, distinct config/BFF base selection, redaction, bounds, concurrency, redirects, retry behavior, and backend regressions |
| Live detail/playback | Not tested because search remained denied | No live detail, play-info, resource, captions, or playback success was observed |

## Corrected claim

**MoviesPro matches the inspected config/BFF base split and search host-filter behavior, and now matches the APK’s filtered-search DTO nesting. The prior unfiltered signed API6 searches still returned HTTP 403; the filter correction does not explain those results.** The 403 reason remains unresolved, live catalog/detail/playback access is unverified, and synthetic client-info values still differ from the Android runtime profile.

## Related source and implementation files

- Native base selection, dispatcher, signer, headers, and client-info helper: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_me.java`
- Search request body and call flags: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_t01.java:2726–2799`
- Startup winner and OnStream app constants: `../onstream-rev-review/re_artifacts/jadx/snippets/com_community_newroom_MovieBoxApplication.java`
- Client-info DTO/factory classes: `AB.w01`, `AB.x01`, and `AB.y01` in the supplied APK
- Separate local resolver fallback construction: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_aM.java`
- Retry handler: `../onstream-rev-review/re_artifacts/jadx/snippets/AB_QQ1.java`
- MoviesPro implementation/tests: `../server/src/providers/runtime-config.js`, `../server/src/providers/client-info.js`, `../server/src/providers/upstream.js`, `../server/test/client-info.test.js`, `../server/test/runtime-config.test.js`
