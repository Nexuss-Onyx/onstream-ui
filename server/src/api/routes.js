import express from 'express';
import { config, publicConfig } from '../config.js';
import { createCache } from '../utils/cache.js';
import { createRateLimiter } from '../utils/rate-limit.js';
import { badRequest, providerNotConfigured } from '../errors.js';
import { authMiddleware, verifyToken } from '../auth/jwt.js';
import {
  completeGoogleCallback,
  createGoogleAuthorizationUrl,
  exchangeGoogleHandoff,
  googleAuthReady,
  googleCallbackRedirect,
} from '../auth/google.js';
import { decodeClientInformationHeader } from '../providers/client-info.js';
import { catalogProviders, getProvider, providerInventory, upstreamProvider } from '../providers/index.js';
import { resolveStreams, resolveSubtitles, healthSnapshot } from '../engine/streams.js';
import { fetchSubtitle } from '../engine/subtitles.js';
import { createJob, getJob, listJobs, pipeMedia, setJobStatus, validateHttpMethod } from '../engine/downloads.js';

const cache = createCache({ ttlSeconds: config.cacheTtlSeconds, max: config.cacheMaxEntries });
const router = express.Router();
const hosted = Boolean(process.env.VERCEL) || config.env === 'production';
const googleStartLimiter = createRateLimiter({ limit: 8, windowMs: 60_000 });
const proxyLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });
const testModeApiLimiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
// TEMPORARY: flip to false after the no-login Android end-to-end test is verified.
const TEMPORARY_TEST_MODE_AUTH_BYPASS = true;

const cached = (key, fn) => cache.getOrSet(key, config.cacheTtlSeconds * 1000, fn).then((r) => r.value);
const pickProvider = (id) => (id ? getProvider(id) : catalogProviders()[0])
  || (config.upstream.runtimeConfigEnabled ? upstreamProvider : null);
const positiveInt = (v, fallback, max = 500) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
};

function noStore(req, res, next) {
  res.setHeader('cache-control', 'private, no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('pragma', 'no-cache');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-content-type-options', 'nosniff');
  next();
}

function isTemporaryTestModeRequest(req) {
  return TEMPORARY_TEST_MODE_AUTH_BYPASS
    && req.query.onstream_test_mode === '1'
    && !req.headers.authorization;
}

function userFacingAuth(requiredScopes) {
  const requireAuth = authMiddleware(requiredScopes);
  return (req, res, next) => {
    if (!isTemporaryTestModeRequest(req)) return requireAuth(req, res, next);
    return noStore(req, res, () => testModeApiLimiter(req, res, next));
  };
}

function userFacingProxyRateLimit(req, res, next) {
  return isTemporaryTestModeRequest(req) ? next() : proxyLimiter(req, res, next);
}

function requireClientProfile(req, res, next) {
  const resolved = decodeClientInformationHeader(req.headers['x-onstream-client-profile']);
  if (!resolved) return next(badRequest('A valid Android runtime profile is required for this request'));
  req.clientProfile = { ...resolved.profile, android_sdk: resolved.androidSdk };
  req.clientProfileHash = resolved.profileHash;
  next();
}

function profileCacheKey(req) {
  return req.clientProfileHash || 'missing-profile';
}

router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'onstream', uptimeSeconds: Math.round(process.uptime()), cache: cache.stats() });
});

router.get('/config', (req, res) => res.json(publicConfig()));

// --- Google OAuth entry, callback, and verifier-bound app handoff ---
router.post('/auth/google/start', googleStartLimiter, noStore, requireClientProfile, (req, res, next) => {
  try {
    res.json(createGoogleAuthorizationUrl(req.body || {}));
  } catch (error) { next(error); }
});

router.get('/auth/google/callback', noStore, async (req, res) => {
  if (typeof req.query.error === 'string') {
    return res.redirect(302, googleCallbackRedirect({ error: 'cancelled' }));
  }
  try {
    const result = await completeGoogleCallback({ code: req.query.code, state: req.query.state });
    if (result.error === 'not_authorized') {
      return res.redirect(302, googleCallbackRedirect({ error: 'not_authorized' }));
    }
    return res.redirect(302, googleCallbackRedirect({ handoff: result.handoff }));
  } catch {
    return res.status(400).type('text/plain').send('Google sign-in could not be completed. Return to OnStream and try again.');
  }
});

router.post('/auth/google/exchange', noStore, requireClientProfile, (req, res, next) => {
  try {
    res.json(exchangeGoogleHandoff(req.body || {}));
  } catch (error) { next(error); }
});

router.get('/auth/verify', noStore, authMiddleware(), requireClientProfile, (req, res) => {
  const claims = req.auth || verifyToken(req.headers.authorization);
  res.json({
    valid: true,
    claims: {
      sub: claims.sub,
      email: claims.email,
      email_verified: claims.email_verified,
      scopes: claims.scopes,
      exp: claims.exp,
    },
  });
});

// --- Provider inventory & health; no catalog items or signing material ---
router.get('/providers', (req, res) => res.json({
  providers: providerInventory(),
  health: healthSnapshot(),
  proxyAllowedHosts: config.proxyAllowedHosts,
  downloadAllowedHosts: config.downloadAllowedHosts,
}));

// Fetch the routing document on the server and report only safe readiness booleans.
router.get('/bootstrap', async (req, res, next) => {
  try {
    res.setHeader('cache-control', 'no-store');
    const upstream = await upstreamProvider.bootstrap({ force: req.query.refresh === '1' });
    const googleConfigured = googleAuthReady();
    res.json({
      ...upstream,
      ready: Boolean(upstream.ready && (googleConfigured || isTemporaryTestModeRequest(req))),
      auth: { googleConfigured },
    });
  } catch (e) { next(e); }
});

// --- Catalog: test-marker access is temporary; every request still needs a validated Android profile ---
router.get('/catalog/trending', userFacingAuth('catalog:read'), requireClientProfile, async (req, res, next) => {
  try {
    const { mediaType = 'all', timeWindow = 'week', provider } = req.query;
    const p = pickProvider(provider);
    if (!p || !p.trending) throw badRequest('No configured provider supports trending');
    const page = positiveInt(req.query.page, 1);
    const data = await cached(`trending:${profileCacheKey(req)}:${p.id}:${mediaType}:${timeWindow}:${page}`,
      () => p.trending({ mediaType, timeWindow, page, clientProfile: req.clientProfile }));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/discover', userFacingAuth('catalog:read'), requireClientProfile, async (req, res, next) => {
  try {
    const { mediaType = 'movie', provider, sortBy, genreId, year, withRating } = req.query;
    const p = pickProvider(provider);
    if (!p || !p.discover) throw badRequest('No configured provider supports discover');
    const page = positiveInt(req.query.page, 1);
    const data = await cached(`discover:${profileCacheKey(req)}:${p.id}:${mediaType}:${sortBy}:${genreId}:${year}:${withRating}:${page}`,
      () => p.discover({ mediaType, sortBy, genreId, year, withRating, page, clientProfile: req.clientProfile }));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/search', userFacingAuth('catalog:read'), requireClientProfile, async (req, res, next) => {
  try {
    const { query, mediaType = 'multi', provider } = req.query;
    if (!query || !String(query).trim()) throw badRequest('query is required');
    const p = pickProvider(provider);
    if (!p || !p.search) throw badRequest('No configured provider supports search');
    const page = positiveInt(req.query.page, 1);
    const searchOptions = {
      query: String(query).trim(), mediaType, page,
      tabId: req.query.tabId,
      sortBy: req.query.sortBy,
      order: req.query.order,
      yearMin: req.query.yearMin,
      yearMax: req.query.yearMax,
      genres: req.query.genres,
      countries: req.query.countries,
      hasResourceOnly: req.query.hasResourceOnly,
      clientProfile: req.clientProfile,
    };
    const data = await cached(`search:${profileCacheKey(req)}:${p.id}:${mediaType}:${String(query).toLowerCase()}:${page}:${JSON.stringify({ ...searchOptions, clientProfile: undefined })}`,
      () => p.search(searchOptions));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/detail/:id', userFacingAuth('catalog:read'), requireClientProfile, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { mediaType = 'movie', provider } = req.query;
    const p = pickProvider(provider);
    if (!p || !p.detail) throw badRequest('No configured provider supports detail');
    const data = await cached(`detail:${profileCacheKey(req)}:${p.id}:${mediaType}:${id}`,
      () => p.detail({ id, mediaType, clientProfile: req.clientProfile }));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/recommendations/:id', userFacingAuth('catalog:read'), requireClientProfile, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { mediaType = 'movie', provider } = req.query;
    const p = pickProvider(provider);
    if (!p || !p.recommendations) throw badRequest('No configured provider supports recommendations');
    const page = positiveInt(req.query.page, 1);
    const data = await cached(`recs:${profileCacheKey(req)}:${p.id}:${mediaType}:${id}:${page}`,
      () => p.recommendations({ id, mediaType, page, clientProfile: req.clientProfile }));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/suggest', userFacingAuth('catalog:read'), requireClientProfile, async (req, res, next) => {
  try {
    const { keyword, limit = 10 } = req.query;
    if (!keyword) throw badRequest('keyword is required');
    if (!config.upstream.runtimeConfigEnabled && (!upstreamProvider.ready() || !config.upstream.catalogPaths.suggest)) {
      throw providerNotConfigured('suggest', 'No runtime-config or operator-configured suggestion path is available');
    }
    res.json(await cached(`suggest:${profileCacheKey(req)}:${keyword}:${limit}`,
      () => upstreamProvider.suggest({ keyword, limit, clientProfile: req.clientProfile })));
  } catch (e) { next(e); }
});

router.get('/catalog/season-info/:id', userFacingAuth('catalog:read'), requireClientProfile, async (req, res, next) => {
  try {
    if (!config.upstream.runtimeConfigEnabled && (!upstreamProvider.ready() || !config.upstream.catalogPaths.seasonInfo)) {
      throw providerNotConfigured('season-info', 'No runtime-config or operator-configured season-info path is available');
    }
    res.json(await cached(`season:${profileCacheKey(req)}:${req.params.id}`,
      () => upstreamProvider.seasonInfo({ id: req.params.id, clientProfile: req.clientProfile })));
  } catch (e) { next(e); }
});

router.get('/catalog/genres', userFacingAuth('catalog:read'), requireClientProfile, async (req, res, next) => {
  try {
    const { mediaType = 'movie', provider = 'tmdb' } = req.query;
    const p = getProvider(provider) || getProvider('tmdb');
    if (!p || !p.genres) throw badRequest('TMDB provider required for genres');
    res.json(await cached(`genres:${profileCacheKey(req)}:${mediaType}`,
      () => p.genres({ mediaType, clientProfile: req.clientProfile })));
  } catch (e) { next(e); }
});

// --- Playback resolution: available only through the temporary marked test build or signed access ---
router.get('/streams/resolve', userFacingAuth('playback:resolve'), requireClientProfile, async (req, res, next) => {
  try {
    const { id, provider, season, episode, quality, purpose } = req.query;
    const data = await cached(`streams:${profileCacheKey(req)}:${id}:${provider}:${season}:${episode}:${quality}:${purpose}`,
      () => resolveStreams({ id, provider, season, episode, quality, purpose, clientProfile: req.clientProfile }));
    if (data.proxyUrl) {
      data.streams = data.streams.map((s) => ({ ...s, proxyUrl: data.proxyUrl(s) }));
      data.best = { ...data.best, proxyUrl: data.proxyUrl(data.best) };
      delete data.proxyUrl;
    }
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/subtitles', userFacingAuth('playback:read'), requireClientProfile, async (req, res, next) => {
  try {
    const { id, streamId, resourceId, season, episode, provider } = req.query;
    res.json(await cached(`subs:${profileCacheKey(req)}:${id}:${streamId}:${resourceId}:${season}:${episode}`,
      () => resolveSubtitles({ id, streamId, resourceId, season, episode, provider, clientProfile: req.clientProfile })));
  } catch (e) { next(e); }
});

router.post('/subtitles/convert', async (req, res, next) => {
  try {
    if (hosted) throw providerNotConfigured('subtitle conversion', 'This raw-URL fetch endpoint is disabled on the hosted deployment');
    const { url, headers } = req.body || {};
    if (!url) throw badRequest('url is required');
    res.type('text/vtt').send((await fetchSubtitle(url, headers || {})).body);
  } catch (e) { next(e); }
});

// --- Range-capable media proxy / download ---
router.all('/media/proxy', userFacingProxyRateLimit, userFacingAuth('media:proxy'), requireClientProfile, async (req, res, next) => {
  try {
    validateHttpMethod(req.method);
    if (!config.proxyEnabled) throw badRequest('Proxy is disabled');
    const { url, headers } = req.method === 'GET' ? req.query : req.body;
    if (!url) throw badRequest('url is required');
    let extra = {};
    if (headers) {
      try { extra = typeof headers === 'string' ? JSON.parse(headers) : headers; }
      catch { throw badRequest('headers must be a JSON object'); }
    }
    await pipeMedia(req, res, String(url), extra);
  } catch (e) { next(e); }
});

// --- Download job API (authorized sources only) ---
router.post('/downloads', authMiddleware('downloads:manage'), requireClientProfile, (req, res, next) => {
  try {
    if (hosted) throw providerNotConfigured('downloads', 'Download job state is instance-local and is disabled on the hosted deployment');
    const { url, filename, headers } = req.body || {};
    if (!url) throw badRequest('url is required');
    const job = createJob({ url: String(url), filename, headers: headers || {} });
    setJobStatus(job.id, 'ready', {
      downloadUrl: `/api/downloads/${job.id}/file`,
      note: 'Use the downloadUrl with HTTP Range requests for fast parallel/resumable transfer.',
    });
    res.status(201).json(getJob(job.id));
  } catch (e) { next(e); }
});
router.get('/downloads', authMiddleware('downloads:manage'), requireClientProfile, (req, res) => {
  if (hosted) return res.status(503).json({ error: { code: 'PROVIDER_NOT_CONFIGURED', message: 'Download job state is instance-local and is disabled on the hosted deployment' } });
  res.json({ jobs: listJobs() });
});
router.get('/downloads/:id', authMiddleware('downloads:manage'), requireClientProfile, (req, res, next) => {
  try {
    if (hosted) throw providerNotConfigured('downloads', 'Download job state is instance-local and is disabled on the hosted deployment');
    res.json(getJob(req.params.id));
  } catch (e) { next(e); }
});
router.all('/downloads/:id/file', authMiddleware('downloads:manage'), requireClientProfile, async (req, res, next) => {
  try {
    if (hosted) throw providerNotConfigured('downloads', 'Download job state is instance-local and is disabled on the hosted deployment');
    validateHttpMethod(req.method);
    const job = getJob(req.params.id);
    setJobStatus(job.id, 'streaming');
    res.setHeader('content-disposition', `attachment; filename="${job.filename.replace(/["\r\n]/g, '_')}"`);
    await pipeMedia(req, res, job.url, job.headers);
  } catch (e) { next(e); }
});

export default router;
