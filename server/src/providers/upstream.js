import crypto from 'node:crypto';
import { config } from '../config.js';
import { providerNotConfigured, badRequest } from '../errors.js';
import { fetchJsonFailover } from '../utils/http.js';
import { normalizePage, normalizeTitle, normalizeStream, normalizeSubtitle } from '../engine/normalize.js';

const u = () => config.upstream;

/**
 * Generic authorized-upstream adapter.
 *
 * Wire any catalog/playback API you have rights to use via UPSTREAM_* env vars.
 * No third-party client credentials, certificates, or scraper logic are bundled.
 */
function buildHeaders(method, path, query = {}) {
  const c = u();
  const headers = { 'user-agent': c.userAgent };
  if (c.bearerToken) headers.authorization = `Bearer ${c.bearerToken}`;
  if (c.apiKeyHeader && c.apiKeyValue) headers[c.apiKeyHeader] = c.apiKeyValue;
  if (c.hostValue) {
    if (c.hostParam === 'header') headers['x-host'] = c.hostValue;
    else if (c.hostParam) query[c.hostParam] = c.hostValue;
  }
  if (c.signingAlgorithm !== 'none' && c.signingSecret) {
    const ts = String(Date.now());
    const alg = c.signingAlgorithm.toLowerCase() === 'hmac-md5' ? 'md5' : 'sha256';
    const msg = `${method.toUpperCase()}\n${path}`;
    const hex = crypto.createHmac(alg, c.signingSecret).update(msg).digest('hex');
    headers[c.signingHeader] = c.signingFormat === 'ts|2|hmac' ? `${ts}|2|${hex}` : `${ts}|${hex}`;
  }
  return headers;
}

function pathFrom(template, vars) {
  if (!template) return null;
  return template.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(String(vars[k] ?? '')));
}

async function call(template, vars = {}, method = 'GET', body = undefined) {
  const c = u();
  if (!c.enabled || c.baseUrls.length === 0) {
    throw providerNotConfigured(c.displayName, 'Set UPSTREAM_ENABLED=true and UPSTREAM_BASE_URLS in server/.env');
  }
  const path = pathFrom(template, vars);
  if (!path) throw badRequest(`Upstream path for this operation is not configured`);
  const qs = new URLSearchParams();
  if (c.hostParam && c.hostParam !== 'header' && c.hostValue) qs.set(c.hostParam, c.hostValue);
  for (const [k, v] of Object.entries(vars)) {
    if (!['id', 'query', 'season', 'episode', 'page', 'resourceId', 'streamId'].includes(k) || path.includes(`{${k}}`)) continue;
    if (v != null && v !== '') qs.set(k, String(v));
  }
  const fullPath = `${path.startsWith('/') ? path : `/${path}`}${qs.toString() ? `?${qs}` : ''}`;
  return fetchJsonFailover(
    c.baseUrls,
    () => fullPath,
    {
      method,
      headers: buildHeaders(method, fullPath.split('?')[0]),
      body: body ? JSON.stringify(body) : undefined,
      label: c.displayName,
    },
  );
}

const ARRAY_KEYS = ['results', 'items', 'captions', 'subtitles', 'ext_captions', 'list', 'videos', 'sources', 'streams'];
const unwrap = (data) => {
  if (Array.isArray(data)) return data;
  const obj = data?.data && !Array.isArray(data.data) ? data.data : data;
  for (const k of ARRAY_KEYS) if (Array.isArray(obj?.[k])) return obj[k];
  return [];
};

export const upstreamProvider = {
  get id() { return u().id; },
  get displayName() { return u().displayName; },
  role: 'metadata+playback',
  capabilities: ['discover', 'search', 'detail', 'recommendations', 'playInfo', 'resource', 'captions'],

  ready() {
    return u().enabled && u().baseUrls.length > 0;
  },
  configuredPaths() {
    return Object.fromEntries(Object.entries(u().catalogPaths).map(([k, v]) => [k, Boolean(v)]));
  },

  async discover({ page = 1 } = {}) {
    const data = await call(u().catalogPaths.discover, { page });
    return normalizePage(unwrap(data).map((r) => ({ ...r, _extras: r })), this.id, page);
  },
  async search({ query, page = 1 }) {
    const data = await call(u().catalogPaths.search, { query, page });
    return normalizePage(unwrap(data), this.id, page);
  },
  async detail({ id, season, episode }) {
    const data = await call(u().catalogPaths.detail, { id, season, episode });
    const raw = data?.data || data;
    return { ...normalizeTitle(raw, this.id), raw };
  },
  async recommendations({ id, page = 1 }) {
    const data = await call(u().catalogPaths.recommendations, { id, page });
    return normalizePage(unwrap(data), this.id, page);
  },
  async playInfo({ id, season, episode, streamId }) {
    const data = await call(u().catalogPaths.playInfo, { id, season, episode, streamId });
    return data?.data || data;
  },
  async resource({ id, season, episode, resourceId, resolution, page = 1 }) {
    const data = await call(u().catalogPaths.resource, { id, season, episode, resourceId, resolution, page });
    return data?.data || data;
  },
  async captions({ id, season, episode, streamId, resourceId }) {
    const data = await call(u().catalogPaths.captions, { id, season, episode, streamId, resourceId });
    const items = unwrap(data);
    return items.map(normalizeSubtitle).filter(Boolean);
  },
};

/** Extract stream descriptors from a conventional upstream play-info/resource payload. */
export function streamsFromUpstream(payload, providerId) {
  const list = Array.isArray(payload?.streams)
    ? payload.streams
    : Array.isArray(payload?.data?.streams)
      ? payload.data.streams
      : Array.isArray(payload?.sources)
        ? payload.sources
        : [];
  const url = payload?.video_url || payload?.stream_url || payload?.url;
  const items = list.length ? list : url ? [{ url }] : [];
  return items.map((s) => normalizeStream(s, providerId)).filter((s) => s.url);
}
