import express from 'express';
import crypto from 'node:crypto';
import { config, publicConfig } from '../config.js';
import { createCache } from '../utils/cache.js';
import { createRateLimiter } from '../utils/rate-limit.js';
import { badRequest, providerNotConfigured } from '../errors.js';
import { authMiddleware, issueToken, verifyToken } from '../auth/jwt.js';
import { catalogProviders, getProvider, providerInventory, upstreamProvider } from '../providers/index.js';
import { resolveStreams, resolveSubtitles, healthSnapshot } from '../engine/streams.js';
import { fetchSubtitle } from '../engine/subtitles.js';
import { createJob, getJob, listJobs, pipeMedia, setJobStatus, validateHttpMethod } from '../engine/downloads.js';

const cache = createCache({ ttlSeconds: config.cacheTtlSeconds, max: config.cacheMaxEntries });
const router = express.Router();
const hosted = Boolean(process.env.VERCEL) || config.env === 'production';
const tokenLimiter = createRateLimiter({ limit: 8, windowMs: 60_000 });
const proxyLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

const cached = (key, fn) => cache.getOrSet(key, config.cacheTtlSeconds * 1000, fn).then((r) => r.value);
const pickProvider = (id) => (id ? getProvider(id) : catalogProviders()[0])
  || (config.upstream.runtimeConfigEnabled ? upstreamProvider : null);
const positiveInt = (v, fallback, max = 500) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
};

router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'onstream', uptimeSeconds: Math.round(process.uptime()), cache: cache.stats() });
});

router.get('/config', (req, res) => res.json(publicConfig()));

// --- Short-lived OnStream client tokens; upstream signing stays server-side ---
router.post('/auth/token', tokenLimiter, (req, res) => {
  if (!config.authSecret) throw badRequest('AUTH_SECRET is not configured; auth is disabled');
  const scopes = ['playback:resolve', 'playback:read', 'media:proxy'];
  if (!hosted) scopes.push('downloads:manage');
  res.json({
    access_token: issueToken({ sub: `anonymous-${crypto.randomUUID()}`, scopes }, 900),
    token_type: 'Bearer',
    expires_in: 900,
  });
});
router.get('/auth/verify', authMiddleware(), (req, res) => res.json({ valid: true, claims: req.auth || verifyToken(req.headers.authorization) }));

// --- Provider inventory & health ---
router.get('/providers', (req, res) => res.json({
  providers: providerInventory(),
  health: healthSnapshot(),
  proxyAllowedHosts: config.proxyAllowedHosts,
  downloadAllowedHosts: config.downloadAllowedHosts,
}));

// Fetch the documented unsigned runtime config on the server; never return its credentials.
router.get('/bootstrap', async (req, res, next) => {
  try {
    res.setHeader('cache-control', 'no-store');
    res.json(await upstreamProvider.bootstrap({ force: req.query.refresh === '1' }));
  } catch (e) { next(e); }
});

// --- Catalog: discover & trending ---
router.get('/catalog/trending', async (req, res, next) => {
  try {
    const { mediaType = 'all', timeWindow = 'week', provider } = req.query;
    const p = pickProvider(provider);
    if (!p || !p.trending) throw badRequest('No configured provider supports trending');
    const page = positiveInt(req.query.page, 1);
    const data = await cached(`trending:${p.id}:${mediaType}:${timeWindow}:${page}`,
      () => p.trending({ mediaType, timeWindow, page }));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/discover', async (req, res, next) => {
  try {
    const { mediaType = 'movie', provider, sortBy, genreId, year, withRating } = req.query;
    const p = pickProvider(provider);
    if (!p || !p.discover) throw badRequest('No configured provider supports discover');
    const page = positiveInt(req.query.page, 1);
    const data = await cached(`discover:${p.id}:${mediaType}:${sortBy}:${genreId}:${year}:${withRating}:${page}`,
      () => p.discover({ mediaType, sortBy, genreId, year, withRating, page }));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/search', async (req, res, next) => {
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
    };
    const data = await cached(`search:${p.id}:${mediaType}:${String(query).toLowerCase()}:${page}:${JSON.stringify(searchOptions)}`,
      () => p.search(searchOptions));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/detail/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { mediaType = 'movie', provider } = req.query;
    const p = pickProvider(provider);
    if (!p || !p.detail) throw badRequest('No configured provider supports detail');
    const data = await cached(`detail:${p.id}:${mediaType}:${id}`, () => p.detail({ id, mediaType }));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/recommendations/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { mediaType = 'movie', provider } = req.query;
    const p = pickProvider(provider);
    if (!p || !p.recommendations) throw badRequest('No configured provider supports recommendations');
    const page = positiveInt(req.query.page, 1);
    const data = await cached(`recs:${p.id}:${mediaType}:${id}:${page}`, () => p.recommendations({ id, mediaType, page }));
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/catalog/suggest', async (req, res, next) => {
  try {
    const { keyword, limit = 10 } = req.query;
    if (!keyword) throw badRequest('keyword is required');
    if (!config.upstream.runtimeConfigEnabled && (!upstreamProvider.ready() || !config.upstream.catalogPaths.suggest)) {
      throw providerNotConfigured('suggest', 'No runtime-config or operator-configured suggestion path is available');
    }
    res.json(await cached(`suggest:${keyword}:${limit}`, () => upstreamProvider.suggest({ keyword, limit })));
  } catch (e) { next(e); }
});

router.get('/catalog/season-info/:id', async (req, res, next) => {
  try {
    if (!config.upstream.runtimeConfigEnabled && (!upstreamProvider.ready() || !config.upstream.catalogPaths.seasonInfo)) {
      throw providerNotConfigured('season-info', 'No runtime-config or operator-configured season-info path is available');
    }
    res.json(await cached(`season:${req.params.id}`, () => upstreamProvider.seasonInfo({ id: req.params.id })));
  } catch (e) { next(e); }
});

router.get('/catalog/genres', async (req, res, next) => {
  try {
    const { mediaType = 'movie', provider = 'tmdb' } = req.query;
    const p = getProvider(provider) || getProvider('tmdb');
    if (!p || !p.genres) throw badRequest('TMDB provider required for genres');
    res.json(await cached(`genres:${mediaType}`, () => p.genres({ mediaType })));
  } catch (e) { next(e); }
});

// --- Playback resolution ---
router.get('/streams/resolve', authMiddleware('playback:resolve'), async (req, res, next) => {
  try {
    const { id, provider, season, episode, quality, purpose } = req.query;
    const data = await cached(`streams:${id}:${provider}:${season}:${episode}:${quality}:${purpose}`,
      () => resolveStreams({ id, provider, season, episode, quality, purpose }));
    if (data.proxyUrl) {
      data.streams = data.streams.map((s) => ({ ...s, proxyUrl: data.proxyUrl(s) }));
      data.best = { ...data.best, proxyUrl: data.proxyUrl(data.best) };
      delete data.proxyUrl;
    }
    res.json(data);
  } catch (e) { next(e); }
});

router.get('/subtitles', authMiddleware('playback:read'), async (req, res, next) => {
  try {
    const { id, streamId, resourceId, season, episode, provider } = req.query;
    res.json(await cached(`subs:${id}:${streamId}:${resourceId}:${season}:${episode}`,
      () => resolveSubtitles({ id, streamId, resourceId, season, episode, provider })));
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
router.all('/media/proxy', proxyLimiter, authMiddleware('media:proxy'), async (req, res, next) => {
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
router.post('/downloads', authMiddleware('downloads:manage'), (req, res, next) => {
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
router.get('/downloads', authMiddleware('downloads:manage'), (req, res) => {
  if (hosted) return res.status(503).json({ error: { code: 'PROVIDER_NOT_CONFIGURED', message: 'Download job state is instance-local and is disabled on the hosted deployment' } });
  res.json({ jobs: listJobs() });
});
router.get('/downloads/:id', authMiddleware('downloads:manage'), (req, res, next) => {
  try {
    if (hosted) throw providerNotConfigured('downloads', 'Download job state is instance-local and is disabled on the hosted deployment');
    res.json(getJob(req.params.id));
  } catch (e) { next(e); }
});
router.all('/downloads/:id/file', authMiddleware('downloads:manage'), async (req, res, next) => {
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
