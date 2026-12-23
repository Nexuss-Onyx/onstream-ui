# External Agent Handoff Prompt (MoviesPro)

Copy/paste the prompt below to the external agent. It is scoped to finish what the backend started. **Backend API + wiring + RE docs are already done in this repo.**

---

## Prompt

You are working in `/home/nexuss0781/Desktop/Nex/MoviesPro`. The backend API, provider wiring, and end-to-end OnStream-client RE documentation are already implemented. **Do not redesign the backend contract unless you document and justify it. UI is your main job.**

### Read first (source of truth)
1. `README.md`
2. `docs/BACKEND_WIRING.md` (API contract, config, flows)
3. `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md` (**important: OnStream needs no TMDB config; bootstrap chain**)
4. `docs/API_INVENTORY.md` (OnStream client API inventory, evidence-backed)
5. `docs/ONSTREAM_CLIENT_STUDY.md` (how OnStream works)
5. `openapi.json` (machine-readable contract)
6. `server/.env.example`
7. OnStream RE evidence (read-only context): `../onstream-rev/reports/FINAL_RE_REPORT.md`, `METADATA_PLATFORM_FINDINGS.md`, `STREAMING_AND_SUBTITLE_FINDINGS.md`, `RESOLVER_PROVIDERS.md`, `CRYPTO_LAYERS.md`

### What is already done
- Express backend (`server/src/`) with: `/api/health`, `/api/config`, `/api/providers`, `/api/catalog/{trending,discover,search,detail/:id,recommendations/:id,genres}`, `/api/streams/resolve`, `/api/subtitles`, `/api/subtitles/convert`, `/api/media/proxy` (Range), `/api/downloads(+/:id/:id/file)`, `/api/auth/token|verify`.
- Generic authorized-upstream adapter (config-driven, pre-filled with OnStream-compatible Aoneroom paths + POST methods + `ts|2|hmac-md5` signing + `host=moviebox.ph` selector; base-URL failover) so it can run **without TMDB**, plus `/api/bootstrap` (tabs + client-config/bottom-tab/tab-operating/manifest with secrets redacted). Optional TMDB provider is also available. No secrets bundled.
- Stream ranking (HLS>dash>mp4, quality target, health), subtitle normalization (SRT->VTT), Range-capable proxy/download, TTL cache + single-flight, host allowlists.
- Smoke test passes: `cd server && npm test` (mocked upstream, covers catalog/search/detail/recs/genres/streams/subtitles/proxy-range/download/auth).

### Your tasks
1. **Run & confirm backend**
   - `cd server && cp .env.example .env` (set `TMDB_API_KEY`; set `AUTH_SECRET` for protected routes).
   - `npm install && npm test && npm run dev`.
   - Confirm: `/api/health`, `/api/config`, `/api/catalog/trending?mediaType=movie`, `/api/catalog/search?query=...`, `/api/catalog/detail/<tmdbId>?mediaType=movie`.

2. **Build the MoviesPro UI** (your design) consuming ONLY the backend API (no direct third-party secrets in the browser):
   - Home/discover (trending + discover filters) with posters/backdrops.
   - Search (debounced).
   - Detail page: metadata, genres, runtime/rating, cast/videos/photos (from detail), recommendations/similar.
   - Player: resolve via `/api/streams/resolve` (select quality; prefer `best`); play HLS/DASH/MP4 via the `proxyUrl`; show subtitle tracks and load/convert via `/api/subtitles` + `/api/subtitles/convert`.
   - Download action: POST `/api/downloads` for a chosen stream, then use `downloadUrl` (Range/resumable).
   - Provider/health/config indicator (from `/api/providers` & `/api/config`).
   - Handle empty/error states (provider not configured -> clear message; 401 -> token flow).

3. **End-to-end wiring**
   - Use `/api/catalog/*` for all metadata/images (TMDB). Use `/api/streams/resolve` for playback; never hardcode media hosts in the UI.
   - If `AUTH_SECRET` is enabled, implement the token fetch (`POST /api/auth/token`) and attach Bearer to protected routes.
   - Support `mediaType=movie|tv`, and pass `season`/`episode` for TV when resolving streams/subtitles.

4. **Hard constraints (non-negotiable)**
   - Do NOT embed or leak any MovieBox/Aoneroom/OnStream gateway secret, private token, or signing key in code or UI.
   - Do NOT implement DRM circumvention or unauthorized scraping/bypass. The generic upstream adapter is for APIs the operator is legally authorized to use.
   - Keep host allowlists enforced for proxy/download.
   - Keep changes evidence-based; do not claim live OnStream endpoints work unless configured+verified.

5. **Acceptance (verify before finishing)**
   - `cd server && npm test` passes.
   - With a valid `TMDB_API_KEY`, discover/search/detail render real data.
   - Stream resolution returns ranked candidates when an authorized upstream is configured; UI handles the "not configured" case gracefully.
   - Proxy serves Range (206) for allowlisted media; subtitle convert returns WebVTT.
   - Document any config you added in `README.md` / `.env.example`.

### Deliverables
- UI code wired to the existing API.
- Any small backend fixes needed for wiring (with tests).
- Updated docs for run/build steps.

If something is ambiguous, prefer the contract in `openapi.json` + `docs/BACKEND_WIRING.md` and keep the solution provider-agnostic.
