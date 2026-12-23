import crypto from 'node:crypto';
import fs from 'node:fs';
import { config } from '../config.js';
import { providerNotConfigured, badRequest } from '../errors.js';
import { fetchJson, fetchJsonFailover } from '../utils/http.js';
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

const QUERY_VARS = new Set(['id', 'query', 'season', 'episode', 'page', 'resourceId', 'streamId', 'subjectId', 'streamId', 'keyword', 'limit', 'se', 'ep', 'tabId', 'rating', 'everyoneSearch', 'room']);

/**
 * Call an authorized upstream endpoint.
 * GET: extra vars go to query string. POST: extra vars are serialized as a JSON body
 * (matching OnStream's Aoneroom pattern: POST /subject-api/search/v2, list, trending/v2, detail-rec).
 */
async function call(template, vars = {}, method = 'GET', body = undefined) {
  const c = u();
  if (!c.enabled || c.baseUrls.length === 0) {
    throw providerNotConfigured(c.displayName, 'Set UPSTREAM_ENABLED=true and UPSTREAM_BASE_URLS in server/.env');
  }
  const path = pathFrom(template, vars);
  if (!path) throw badRequest('Upstream path for this operation is not configured');
  const qs = new URLSearchParams();
  if (c.hostParam && c.hostParam !== 'header' && c.hostValue) qs.set(c.hostParam, c.hostValue);
  const bodyObj = body && typeof body === 'object' ? { ...body } : {};
  for (const [k, v] of Object.entries(vars)) {
    if (v == null || v === '' || path.includes(`{${k}}`)) continue;
    if (method === 'POST' && QUERY_VARS.has(k) && k !== 'id') bodyObj[k] = v;
    else if (method === 'GET' && QUERY_VARS.has(k)) qs.set(k, String(v));
  }
  const fullPath = `${path.startsWith('/') ? path : `/${path}`}${qs.toString() ? `?${qs}` : ''}`;
  const opts = {
    method,
    headers: buildHeaders(method, fullPath.split('?')[0]),
    label: c.displayName,
  };
  if (method !== 'GET' && method !== 'HEAD') {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(bodyObj);
  }
  return fetchJsonFailover(c.baseUrls, () => fullPath, opts);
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

  /** OnStream bootstrap: /v2/client-config (plain HTTP, unsigned on the client). */
  async runtimeConfig() {
    const c = u();
    if (c.runtimeConfigUrl) return fetchJson(c.runtimeConfigUrl, { label: c.displayName });
    if (!c.catalogPaths.clientConfig || c.baseUrls.length === 0) return null;
    return fetchJsonFailover(c.baseUrls, () => c.catalogPaths.clientConfig, {
      method: 'GET',
      headers: { 'user-agent': c.userAgent },
      label: c.displayName,
    });
  },
  tabs() {
    try {
      return JSON.parse(fs.readFileSync(u().tabsFile, 'utf8'));
    } catch {
      return { bottomTabs: [] };
    }
  },
  async bootstrap() {
    const c = u();
    const out = {
      provider: c.id,
      baseUrls: c.baseUrls,
      hostValue: c.hostValue,
      userAgent: c.userAgent,
      signingAlgorithm: c.signingAlgorithm,
      signingHeader: c.signingHeader,
      signingFormat: c.signingFormat,
      hasCredentials: Boolean(c.bearerToken || c.apiKeyValue || c.signingSecret),
      tabs: this.tabs(),
      configuredPaths: this.configuredPaths(),
      methods: c.methods,
      runtimeConfig: null,
      bottomTab: null,
      tabOperating: null,
      manifest: null,
    };
    try {
      const rc = await this.runtimeConfig();
      if (rc) {
        // Never echo secrets/tokens to clients; report only non-sensitive fields.
        const d = rc?.data || rc;
        out.runtimeConfig = {
          baseUrl: d?.baseUrl || d?.base_url || null,
          userAgent: d?.userAgent || d?.user_agent || null,
          hasGatewaySecret: Boolean(d?.gatewaySecret || d?.gateway_secret),
          hasClientInformation: Boolean(d?.clientInformation || d?.client_information),
          hasAuthorizationToken: Boolean(d?.authorizationToken || d?.authorization_token),
        };
      }
    } catch { /* optional control-plane endpoint */ }
    for (const [key, template] of [['bottomTab', c.catalogPaths.bottomTab], ['tabOperating', c.catalogPaths.tabOperating], ['manifest', c.catalogPaths.manifest]]) {
      if (!template) continue;
      try {
        out[key] = await call(template, {}, 'GET');
      } catch { /* optional bootstrap endpoint */ }
    }
    return out;
  },

  async discover({ page = 1, tabId } = {}) {
    const data = await call(u().catalogPaths.discover, { page, tabId }, u().methods.discover);
    return normalizePage(unwrap(data).map((r) => ({ ...r, _extras: r })), this.id, page);
  },
  async trending({ page = 1, timeWindow } = {}) {
    const data = await call(u().catalogPaths.trending, { page, timeWindow }, u().methods.trending);
    return normalizePage(unwrap(data), this.id, page);
  },
  async search({ query, page = 1 }) {
    const data = await call(u().catalogPaths.search, { query, page }, u().methods.search);
    return normalizePage(unwrap(data), this.id, page);
  },
  async suggest({ keyword, limit = 10 }) {
    const data = await call(u().catalogPaths.suggest, { keyword, limit }, 'GET');
    return { suggestions: unwrap(data) };
  },
  async detail({ id, season, episode }) {
    const data = await call(u().catalogPaths.detail, { id, season, episode }, u().methods.detail);
    const raw = data?.data || data;
    return { ...normalizeTitle(raw, this.id), raw };
  },
  async seasonInfo({ id }) {
    const data = await call(u().catalogPaths.seasonInfo, { id }, 'GET');
    return data?.data || data;
  },
  async recommendations({ id, page = 1 }) {
    const data = await call(u().catalogPaths.recommendations, { id, page }, u().methods.recommendations);
    return normalizePage(unwrap(data), this.id, page);
  },
  async playInfo({ id, season, episode, streamId }) {
    const data = await call(u().catalogPaths.playInfo, { id, season, episode, streamId }, u().methods.playInfo);
    return data?.data || data;
  },
  async resource({ id, season, episode, resourceId, resolution, page = 1 }) {
    const data = await call(u().catalogPaths.resource, { id, season, episode, resourceId, resolution, page }, u().methods.resource);
    return data?.data || data;
  },
  async captions({ id, season, episode, streamId, resourceId }) {
    const data = await call(u().catalogPaths.captions, { id, season, episode, streamId, resourceId }, u().methods.captions);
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
