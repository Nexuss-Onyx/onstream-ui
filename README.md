# MoviesPro (Backend)

High-performance, provider-agnostic **movie backend** (catalog + search + stream resolution + subtitles + download proxy) designed from the OnStream client reverse-engineering study in `../onstream-rev/`.

> **Scope (this repo right now): backend API + wiring + end-to-end docs only.** UI is intentionally out of scope.

## What is implemented

- Clean REST API (OpenAPI: `openapi.json`) for:
  - health/config/provider inventory
  - discover / trending / search / detail / recommendations / genres
  - ranked stream resolution (multi-quality, HLS/DASH/MP4)
  - subtitle listing + SRT→VTT conversion
  - range-capable media proxy (fast seeking/parallel/resume)
  - download job creation + range-capable file transfer
- Provider-agnostic engine:
  - generic **authorized upstream** adapter (config-driven; pre-filled with OnStream-compatible Aoneroom `wefeed-mobile-bff` paths so it works **without TMDB**, like OnStream itself) — **no third-party secrets bundled**
  - optional `tmdb` metadata provider (official TMDB API; bring your own key)
  - `/api/bootstrap` mirrors OnStream's startup chain (tab layout + client-config/bottom-tab/tab-operating/manifest, secrets redacted)
- Performance/reliability: TTL cache + single-flight dedupe, base-URL failover, bounded retries/timeouts, deterministic stream ranking, host allowlists for proxy/download.
- MoviesPro-native auth (optional HS256 JWT) for protecting playback/proxy/download endpoints. **This is not OnStream client impersonation.**

## Not included (by design)

- No UI (you will design it).
- No bundled private OnStream/MovieBox/Aoneroom gateway secrets, tokens, or certificates.
- No third-party scraper/resolver code wired into the runtime (resolver system is documented; execution sandbox is a follow-up for authorized use only).

## Quick start

```bash
cd server
cp .env.example .env   # either set TMDB_API_KEY, or configure UPSTREAM_* (no TMDB needed)
npm install
npm run dev
# http://localhost:8787/api/health
```

## Verify

```bash
cd server
npm test   # smoke test: end-to-end wiring against a local mock upstream
```

## Key env (`server/.env.example`)

- `TMDB_API_KEY` – optional alternate catalog (real discover/search/detail/photos/recommendations); set `TMDB_ENABLED=false` to run OnStream-style with no TMDB.
- `AUTH_SECRET` – enables MoviesPro JWT auth (`POST /api/auth/token`).
- `UPSTREAM_*` – config-driven authorized upstream (base URLs, optional bearer/api-key/signing, path templates for play-info/resource/captions). See `docs/BACKEND_WIRING.md`.
- `PROXY_ALLOWED_HOSTS` / `DOWNLOAD_ALLOWED_HOSTS` – restrict proxy/download to hosts you are authorized to access (empty = no restriction; set explicitly in production).

## Docs (end-to-end)

- `docs/ONSTREAM_BOOTSTRAP_NO_TMDB.md` – **why OnStream needs no TMDB config** + exact cold-start/bootstrap chain (evidence-backed).
- `docs/ONSTREAM_CLIENT_STUDY.md` – how the real OnStream client works (from RE evidence).
- `docs/API_INVENTORY.md` – extracted OnStream client API/source inventory (evidence-backed).
- `docs/BACKEND_WIRING.md` – backend architecture, config, API contract, provider wiring, auth/stream/subtitle/download flows.
- `docs/EXTERNAL_AGENT_PROMPT.md` – handoff prompt for the external agent to finish the remaining work (UI/integration) on top of this backend.
- `openapi.json` – machine-readable API contract.

## Evidence source

OnStream RE artifacts/reports: `../onstream-rev/reports/` and `../onstream-rev/re_artifacts/` (package `com.community.newroom`, OnStream v1.3.0, SHA-256 `7606d3b3...adcba`).
